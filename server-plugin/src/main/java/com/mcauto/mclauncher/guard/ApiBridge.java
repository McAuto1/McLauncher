package com.mcauto.mclauncher.guard;

import io.netty.bootstrap.Bootstrap;
import io.netty.buffer.ByteBuf;
import io.netty.buffer.CompositeByteBuf;
import io.netty.channel.Channel;
import io.netty.channel.ChannelFuture;
import io.netty.channel.ChannelHandlerContext;
import io.netty.channel.ChannelInboundHandlerAdapter;
import io.netty.channel.ChannelOption;
import io.netty.util.ReferenceCountUtil;

import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.logging.Logger;

/**
 * Lets McLauncher's web API share the Minecraft port, so the host doesn't need to give an extra port.
 *
 * Every new connection to the Minecraft port gets a small "sniffer" in front. A Minecraft client never starts
 * with "GET " or "POST", a web request always does. Web requests get piped to the API, which listens on
 * 127.0.0.1 only. Everything else carries on to Minecraft untouched.
 */
final class ApiBridge {
	/** Local port of each pipe to the API -> the player's real IP, so rate limits still work per player. */
	static final Map<Integer, String> REAL_IP = new ConcurrentHashMap<>();

	private static final String HOLDER = "io.papermc.paper.network.ChannelInitializeListenerHolder";
	private static final String LISTENER = "io.papermc.paper.network.ChannelInitializeListener";
	private static final String NAME = "mclauncher_api";
	private static final byte[][] METHODS = toBytes("GET ", "POST", "HEAD", "OPTI", "PUT ", "DELE", "PATC");

	private final Logger log;
	private final int apiPort;
	private Object key;

	ApiBridge(Logger log, int apiPort) {
		this.log = log;
		this.apiPort = apiPort;
	}

	private static byte[][] toBytes(String... s) {
		byte[][] out = new byte[s.length][];
		for (int i = 0; i < s.length; i++) out[i] = s[i].getBytes(StandardCharsets.US_ASCII);
		return out;
	}

	/** True when the first 4 bytes look like the start of a web request. */
	static boolean isHttp(ByteBuf b) {
		if (b.readableBytes() < 4) return false;
		int at = b.readerIndex();
		outer:
		for (byte[] m : METHODS) {
			for (int i = 0; i < 4; i++) if (b.getByte(at + i) != m[i]) continue outer;
			return true;
		}
		return false;
	}

	/** Hooks into Paper's connection setup. False if this Paper build doesn't have the hook. */
	boolean install() {
		try {
			Class<?> holder = Class.forName(HOLDER);
			Class<?> listener = Class.forName(LISTENER);
			Object proxy = Proxy.newProxyInstance(getClass().getClassLoader(), new Class<?>[] { listener }, (p, m, args) -> {
				switch (m.getName()) {
					case "afterInitChannel" -> {
						Channel ch = (Channel) args[0];
						if (ch.pipeline().get(NAME) == null) ch.pipeline().addFirst(NAME, sniffer());
						return null;
					}
					case "hashCode" -> { return System.identityHashCode(p); }
					case "equals" -> { return p == args[0]; }
					case "toString" -> { return "McLauncher API bridge"; }
					default -> { return null; }
				}
			});
			key = net.kyori.adventure.key.Key.key("mclauncher", "api");
			Method add = holder.getMethod("addListener", net.kyori.adventure.key.Key.class, listener);
			add.invoke(null, key, proxy);
			return true;
		} catch (ReflectiveOperationException | LinkageError e) {
			log.warning("Couldn't share the Minecraft port with the McLauncher API: " + e);
			return false;
		}
	}

	void uninstall() {
		if (key == null) return;
		try {
			Class.forName(HOLDER).getMethod("removeListener", net.kyori.adventure.key.Key.class).invoke(null, key);
		} catch (ReflectiveOperationException | LinkageError ignored) {
		}
		key = null;
	}

	ChannelInboundHandlerAdapter sniffer() {
		return new Sniffer();
	}

	/** Waits for the first 4 bytes, then decides: Minecraft (step aside) or web request (pipe to the API). */
	private final class Sniffer extends ChannelInboundHandlerAdapter {
		private CompositeByteBuf seen;

		@Override
		public void channelRead(ChannelHandlerContext ctx, Object msg) {
			if (!(msg instanceof ByteBuf in)) {
				ctx.fireChannelRead(msg);
				return;
			}
			if (seen == null) seen = ctx.alloc().compositeBuffer();
			seen.addComponent(true, in);
			if (seen.readableBytes() < 4) return;
			ByteBuf first = seen;
			seen = null;
			if (isHttp(first)) {
				Pipe pipe = new Pipe(ctx.channel());
				ctx.pipeline().replace(this, NAME, pipe);
				pipe.start(first);
			} else {
				ctx.pipeline().remove(this);
				ctx.fireChannelRead(first);
			}
		}

		@Override
		public void handlerRemoved(ChannelHandlerContext ctx) {
			if (seen != null) {
				seen.release();
				seen = null;
			}
		}
	}

	/**
	 * Pipes bytes between the player's connection and the API. It sits first in the pipeline and writes from
	 * its own place, so Minecraft's packet handlers never see this traffic.
	 */
	private final class Pipe extends ChannelInboundHandlerAdapter {
		private final Channel in;
		private final List<Object> pending = new ArrayList<>();
		private ChannelHandlerContext ctx;
		private Channel out;
		private int outPort = -1;

		Pipe(Channel in) { this.in = in; }

		@Override
		public void handlerAdded(ChannelHandlerContext ctx) { this.ctx = ctx; }

		@SuppressWarnings("unchecked")
		void start(ByteBuf first) {
			pending.add(first);
			Bootstrap b = new Bootstrap()
				.group(in.eventLoop())
				.channel((Class<? extends Channel>) in.getClass())
				.option(ChannelOption.TCP_NODELAY, true)
				.handler(new ChannelInboundHandlerAdapter() {
					@Override
					public void channelRead(ChannelHandlerContext c, Object msg) {
						ctx.writeAndFlush(msg);
					}

					@Override
					public void channelInactive(ChannelHandlerContext c) {
						if (outPort > 0) REAL_IP.remove(outPort);
						in.close();
					}

					@Override
					public void exceptionCaught(ChannelHandlerContext c, Throwable t) {
						c.close();
					}
				});
			ChannelFuture f;
			try {
				f = b.connect("127.0.0.1", apiPort);
			} catch (RuntimeException e) {
				fail();
				return;
			}
			f.addListener(done -> {
				if (!done.isSuccess()) {
					fail();
					return;
				}
				out = f.channel();
				outPort = ((InetSocketAddress) out.localAddress()).getPort();
				REAL_IP.put(outPort, ((InetSocketAddress) in.remoteAddress()).getAddress().getHostAddress());
				for (Object m : pending) out.write(m);
				pending.clear();
				out.flush();
			});
		}

		private void fail() {
			pending.forEach(ReferenceCountUtil::release);
			pending.clear();
			in.close();
		}

		@Override
		public void channelRead(ChannelHandlerContext ctx, Object msg) {
			if (out == null) pending.add(msg);
			else out.writeAndFlush(msg);
		}

		@Override
		public void channelInactive(ChannelHandlerContext ctx) {
			if (out != null) out.close();
			pending.forEach(ReferenceCountUtil::release);
			pending.clear();
			ctx.fireChannelInactive(); // lets Minecraft forget the connection as usual
		}

		@Override
		public void exceptionCaught(ChannelHandlerContext ctx, Throwable t) {
			ctx.close();
		}
	}
}
