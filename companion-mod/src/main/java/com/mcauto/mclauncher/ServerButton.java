package com.mcauto.mclauncher;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.fabricmc.fabric.api.client.screen.v1.ScreenEvents;
import net.fabricmc.fabric.api.client.screen.v1.Screens;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.Tooltip;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.MutableComponent;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

/**
 * A "La Gran Serie" button at the top of the title screen. It joins the server straight away:
 * the address comes from McLauncher (config/mclauncher-server.json, rewritten on every Play),
 * never shows on screen and never lands in the server list.
 */
public final class ServerButton {
	private static final int LANTERN = 0xFFD98F;

	private ServerButton() {}

	record Target(String name, String address) {}

	static Target target() {
		Path file = FabricLoader.getInstance().getConfigDir().resolve("mclauncher-server.json");
		try {
			JsonObject o = JsonParser.parseString(Files.readString(file)).getAsJsonObject();
			String address = o.get("address").getAsString();
			String name = o.has("name") ? o.get("name").getAsString() : "La Gran Serie";
			return ServerAddress.isValidAddress(address) ? new Target(name, address) : null;
		} catch (Exception e) {
			return null;
		}
	}

	static void register() {
		ScreenEvents.AFTER_INIT.register((mc, screen, width, height) -> {
			if (!(screen instanceof TitleScreen)) return;
			Button b = addButton(mc, screen, width, height);
			if (b != null) ScreenEvents.afterTick(screen).register(s -> b.setMessage(label()));
		});
	}

	/** "La Gran Serie (3)", or "(null)" in red while the server is off. */
	static Component label() {
		Target t = target();
		MutableComponent name = Component.literal(t != null ? t.name() : "La Gran Serie").withColor(LANTERN);
		if (t == null) return name;
		int n = OnlineCount.get(t.address());
		if (n == -2) return name;
		return name.append(n < 0
			? Component.literal(" (null)").withColor(0xFF5555)
			: Component.literal(" (" + n + ")").withColor(n > 0 ? 0x7CE36B : 0xBFBFBF));
	}

	private static Button addButton(Minecraft mc, Screen screen, int width, int height) {
		List<AbstractWidget> widgets = Screens.getWidgets(screen);
		int left = width / 2 - 100;
		// The main column: Singleplayer, Multiplayer, Realms (200 wide, centered). Find its top.
		int top = Integer.MAX_VALUE;
		for (AbstractWidget w : widgets) if (w.getX() == left && w.getWidth() == Button.BIG_WIDTH) top = Math.min(top, w.getY());
		if (top == Integer.MAX_VALUE) return null;
		// Make room: everything from that row down moves one row, if that still clears the copyright line.
		// In a short window there is no room below, so the button goes just above the column instead.
		int step = Button.DEFAULT_HEIGHT + 4;
		int bottom = 0;
		for (AbstractWidget w : widgets) if (w.getY() >= top) bottom = Math.max(bottom, w.getY() + w.getHeight());
		if (bottom + step <= height - 12) {
			for (AbstractWidget w : widgets) if (w.getY() >= top) w.setY(w.getY() + step);
		} else {
			top -= step;
		}

		Target t = target();
		Button b = Button.builder(label(), btn -> join(mc, screen))
			.bounds(left, top, Button.BIG_WIDTH, Button.DEFAULT_HEIGHT)
			.build();
		if (t == null) {
			b.active = false;
			b.setTooltip(Tooltip.create(Component.literal("Start Minecraft from McLauncher to join La Gran Serie.")));
		}
		widgets.add(b);
		return b;
	}

	private static void join(Minecraft mc, Screen parent) {
		Target t = target();
		if (t == null) return;
		ServerData data = new ServerData(t.name(), t.address(), ServerData.Type.OTHER);
		ConnectScreen.startConnecting(parent, mc, ServerAddress.parseString(t.address()), data, false, null);
	}
}
