package com.mcauto.mclauncher;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.mojang.blaze3d.platform.InputConstants;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.keymapping.v1.KeyMappingHelper;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.toasts.Toast;
import net.minecraft.client.gui.components.toasts.ToastManager;
import net.minecraft.client.renderer.RenderPipelines;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.sounds.SoundEvent;
import net.minecraft.sounds.SoundEvents;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

/**
 * McLauncher DMs inside the game. While the game runs, McLauncher listens on 127.0.0.1 (port and a one-time token in
 * config/mclauncher-link.json). This polls it for new DMs, shows a toast and a chat line, and the reply key (Y)
 * opens a box to answer. McLauncher does the sending, with the player's own McLauncher account.
 */
public final class Link {
	record Dm(String from, String name, String body) {}

	private static final Identifier TOAST = Identifier.withDefaultNamespace("toast/system");
	private static final HttpClient HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
	private static final ScheduledExecutorService POLL = Executors.newSingleThreadScheduledExecutor(r -> {
		Thread t = new Thread(r, "McLauncher link");
		t.setDaemon(true);
		return t;
	});
	static KeyMapping replyKey;
	private static long after = -1;
	/** Newest first, a few people: who the reply box can answer. */
	static final List<Dm> recent = new ArrayList<>();

	private Link() {}

	static void register() {
		KeyMapping.Category cat = KeyMapping.Category.register(Identifier.fromNamespaceAndPath("mclauncher", "main"));
		replyKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.mclauncher.reply", InputConstants.Type.KEYBOARD, InputConstants.KEY_Y, cat));
		ClientTickEvents.END_CLIENT_TICK.register(mc -> {
			while (replyKey.consumeClick()) {
				if (mc.gui.screen() == null && mc.player != null) mc.gui.setScreen(new ReplyScreen());
			}
		});
		POLL.scheduleWithFixedDelay(Link::poll, 3, 2, TimeUnit.SECONDS);
	}

	private record Conn(int port, String token) {}

	private static Conn conn() {
		Path f = FabricLoader.getInstance().getConfigDir().resolve("mclauncher-link.json");
		try {
			if (!Files.exists(f)) return null;
			JsonObject o = JsonParser.parseString(Files.readString(f)).getAsJsonObject();
			return new Conn(o.get("port").getAsInt(), o.get("token").getAsString());
		} catch (Exception e) {
			return null;
		}
	}

	private static void poll() {
		Conn c = conn();
		if (c == null) return;
		try {
			HttpResponse<String> res = HTTP.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + c.port() + "/poll?after=" + after))
				.header("X-MCL-Token", c.token()).timeout(Duration.ofSeconds(3)).GET().build(), HttpResponse.BodyHandlers.ofString());
			if (res.statusCode() != 200) return;
			JsonObject o = JsonParser.parseString(res.body()).getAsJsonObject();
			boolean first = after < 0;
			after = o.get("last").getAsLong();
			// The first answer only says where we are: DMs from before the game started stay in McLauncher.
			if (first) return;
			List<Dm> got = new ArrayList<>();
			for (JsonElement e : o.getAsJsonArray("items")) {
				JsonObject m = e.getAsJsonObject();
				got.add(new Dm(m.get("from").getAsString(), m.get("name").getAsString(), m.get("body").getAsString()));
			}
			if (!got.isEmpty()) Minecraft.getInstance().execute(() -> got.forEach(Link::show));
		} catch (Exception ignored) {
			// McLauncher closed or busy: try again next time.
		}
	}

	private static void show(Dm dm) {
		Minecraft mc = Minecraft.getInstance();
		recent.removeIf(d -> d.from().equals(dm.from()));
		recent.addFirst(dm);
		while (recent.size() > 5) recent.removeLast();
		if (mc.player == null) return;
		mc.gui.hud.getChat().addClientSystemMessage(Component.translatable("mclauncher.dm.chat", dm.name(), dm.body()).withColor(0xD9B3FF));
		mc.gui.toastManager().addToast(new DmToast(dm));
	}

	/** Sends a DM through McLauncher. The answer ("ok" or why not) comes back on the game thread. */
	static void send(String to, String body, Consumer<String> done) {
		Conn c = conn();
		if (c == null) {
			done.accept("McLauncher isn't running.");
			return;
		}
		JsonObject req = new JsonObject();
		req.addProperty("to", to);
		req.addProperty("body", body);
		HTTP.sendAsync(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + c.port() + "/send"))
				.header("X-MCL-Token", c.token()).header("Content-Type", "application/json").timeout(Duration.ofSeconds(10))
				.POST(HttpRequest.BodyPublishers.ofString(req.toString())).build(), HttpResponse.BodyHandlers.ofString())
			.handle((res, err) -> {
				String out;
				if (err != null || res == null) out = "McLauncher didn't answer.";
				else {
					try {
						JsonObject o = JsonParser.parseString(res.body()).getAsJsonObject();
						out = o.has("ok") && o.get("ok").getAsBoolean() ? "ok" : o.has("error") ? o.get("error").getAsString() : "Not sent.";
					} catch (Exception e) {
						out = "Not sent.";
					}
				}
				String result = out;
				Minecraft.getInstance().execute(() -> done.accept(result));
				return null;
			});
	}

	/** "Bob" + first line of the message, and which key answers. About 6 seconds. */
	static final class DmToast implements Toast {
		private final Dm dm;
		private Visibility visibility = Visibility.SHOW;

		DmToast(Dm dm) { this.dm = dm; }

		@Override public Visibility getWantedVisibility() { return visibility; }

		@Override public void update(ToastManager manager, long visibleFor) {
			visibility = visibleFor < 6000 * manager.getNotificationDisplayTimeMultiplier() ? Visibility.SHOW : Visibility.HIDE;
		}

		@Override public SoundEvent getSoundEvent() { return SoundEvents.EXPERIENCE_ORB_PICKUP; }

		@Override public int width() { return 200; }

		@Override public void extractRenderState(GuiGraphicsExtractor g, Font font, long visibleFor) {
			g.blitSprite(RenderPipelines.GUI_TEXTURED, TOAST, 0, 0, width(), height());
			Component title = Component.translatable("mclauncher.dm.toast", dm.name(), replyKey.getTranslatedKeyMessage());
			g.text(font, title, 8, 7, 0xFFD9B3FF, false);
			g.text(font, font.plainSubstrByWidth(dm.body().replace('\n', ' '), width() - 16), 8, 18, 0xFFFFFFFF, false);
		}
	}
}
