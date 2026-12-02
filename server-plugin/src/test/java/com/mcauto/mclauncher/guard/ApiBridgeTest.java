package com.mcauto.mclauncher.guard;

import com.sun.net.httpserver.HttpServer;
import io.netty.bootstrap.ServerBootstrap;
import io.netty.buffer.ByteBuf;
import io.netty.buffer.Unpooled;
import io.netty.channel.Channel;
import io.netty.channel.ChannelHandlerContext;
import io.netty.channel.ChannelInboundHandlerAdapter;
import io.netty.channel.ChannelInitializer;
import io.netty.channel.nio.NioEventLoopGroup;
import io.netty.channel.socket.nio.NioServerSocketChannel;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.logging.Logger;

import static org.junit.jupiter.api.Assertions.*;

/** A fake "Minecraft port": web requests must reach the API, game bytes must reach Minecraft unchanged. */
class ApiBridgeTest {
	private HttpServer api;
	private NioEventLoopGroup group;
	private Channel server;
	private int port;

	@BeforeEach
	void setUp() throws Exception {
		api = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 8);
		api.createContext("/api/", ex -> {
			InetSocketAddress from = ex.getRemoteAddress();
			String real = ApiBridge.REAL_IP.getOrDefault(from.getPort(), "unknown");
			byte[] body = (ex.getRequestMethod() + " " + ex.getRequestURI().getPath() + " from " + real + " "
				+ new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)).getBytes(StandardCharsets.UTF_8);
			ex.sendResponseHeaders(200, body.length);
			try (OutputStream o = ex.getResponseBody()) { o.write(body); }
		});
		api.start();
		ApiBridge bridge = new ApiBridge(Logger.getLogger("test"), api.getAddress().getPort());

		group = new NioEventLoopGroup(2);
		server = new ServerBootstrap().group(group).channel(NioServerSocketChannel.class)
			.childHandler(new ChannelInitializer<Channel>() {
				@Override
				protected void initChannel(Channel ch) {
					// Stand-in for Minecraft's handlers: answers "MC:" + whatever it got.
					ch.pipeline().addLast("minecraft", new ChannelInboundHandlerAdapter() {
						@Override
						public void channelRead(ChannelHandlerContext ctx, Object msg) {
							ByteBuf b = (ByteBuf) msg;
							ctx.writeAndFlush(Unpooled.wrappedBuffer(Unpooled.copiedBuffer("MC:", StandardCharsets.US_ASCII), b));
						}
					});
					ch.pipeline().addFirst("mclauncher_api", bridge.sniffer());
				}
			})
			.bind("127.0.0.1", 0).sync().channel();
		port = ((InetSocketAddress) server.localAddress()).getPort();
	}

	@AfterEach
	void tearDown() throws Exception {
		server.close().sync();
		group.shutdownGracefully().sync();
		api.stop(0);
	}

	@Test
	void webRequestsReachTheApi() throws Exception {
		HttpClient http = HttpClient.newHttpClient();
		HttpResponse<String> get = http.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/ping")).build(),
			HttpResponse.BodyHandlers.ofString());
		assertEquals(200, get.statusCode());
		assertEquals("GET /api/ping from 127.0.0.1 ", get.body());

		HttpResponse<String> post = http.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/open"))
				.POST(HttpRequest.BodyPublishers.ofString("{\"door\":\"2026-12-02\"}")).build(),
			HttpResponse.BodyHandlers.ofString());
		assertEquals(200, post.statusCode());
		assertEquals("POST /api/open from 127.0.0.1 {\"door\":\"2026-12-02\"}", post.body());
	}

	@Test
	void minecraftBytesPassThrough() throws Exception {
		// A Minecraft handshake starts with its length, then packet id 0.
		byte[] handshake = { 0x10, 0x00, (byte) 0xF7, 0x05, 0x09, 'l', 'o', 'c', 'a', 'l', 'h', 'o', 's', 't', 0x63, (byte) 0xDD, 0x02 };
		try (Socket s = new Socket("127.0.0.1", port)) {
			s.setSoTimeout(3000);
			s.getOutputStream().write(handshake);
			InputStream in = s.getInputStream();
			byte[] got = in.readNBytes(3 + handshake.length);
			assertEquals("MC:", new String(got, 0, 3, StandardCharsets.US_ASCII));
			for (int i = 0; i < handshake.length; i++) assertEquals(handshake[i], got[3 + i]);
		}
	}

	@Test
	void slowFirstBytesStillWork() throws Exception {
		try (Socket s = new Socket("127.0.0.1", port)) {
			s.setTcpNoDelay(true);
			s.setSoTimeout(3000);
			OutputStream o = s.getOutputStream();
			for (byte b : "GET /api/ping HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n".getBytes(StandardCharsets.US_ASCII)) {
				o.write(b);
				o.flush();
			}
			String reply = new String(s.getInputStream().readAllBytes(), StandardCharsets.US_ASCII);
			assertTrue(reply.startsWith("HTTP/1.1 200"), reply);
			assertTrue(reply.endsWith("GET /api/ping from 127.0.0.1 "), reply);
		}
	}

	@Test
	void detectsOnlyWebMethods() {
		assertTrue(ApiBridge.isHttp(Unpooled.copiedBuffer("GET /", StandardCharsets.US_ASCII)));
		assertTrue(ApiBridge.isHttp(Unpooled.copiedBuffer("POST /", StandardCharsets.US_ASCII)));
		assertFalse(ApiBridge.isHttp(Unpooled.wrappedBuffer(new byte[] { 0x10, 0x00, 0x47, 0x45 })));
		assertFalse(ApiBridge.isHttp(Unpooled.wrappedBuffer(new byte[] { (byte) 0xFE, 0x01, (byte) 0xFA, 0x00 })));
		assertFalse(ApiBridge.isHttp(Unpooled.copiedBuffer("GE", StandardCharsets.US_ASCII)));
	}
}
