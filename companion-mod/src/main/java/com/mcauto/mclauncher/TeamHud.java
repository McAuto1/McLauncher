package com.mcauto.mclauncher;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import net.fabricmc.fabric.api.client.rendering.v1.hud.HudElementRegistry;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;

import java.util.ArrayList;
import java.util.List;

/**
 * Top left: your team and each teammate's health and whether they're online. No positions, on purpose.
 * The Paper plugin sends {"team":{name,color,members:[{name,online,health,max,dead}]}} when it changes, or {"team":null}.
 */
public final class TeamHud {
	record Mate(String name, boolean online, double health, double max, boolean dead) {}

	private static volatile String name;
	private static volatile int color = 0xFFFFFF;
	private static volatile List<Mate> mates = List.of();

	private TeamHud() {}

	static void register() {
		HudElementRegistry.addLast(Identifier.fromNamespaceAndPath("mclauncher", "team"), (g, delta) -> draw(g));
	}

	static void clear() {
		name = null;
		mates = List.of();
	}

	static void receive(JsonElement team) {
		if (team == null || !team.isJsonObject()) {
			clear();
			return;
		}
		JsonObject o = team.getAsJsonObject();
		List<Mate> list = new ArrayList<>();
		for (JsonElement e : o.getAsJsonArray("members")) {
			JsonObject m = e.getAsJsonObject();
			boolean on = m.has("online") && m.get("online").getAsBoolean();
			list.add(new Mate(m.get("name").getAsString(), on,
				on && m.has("health") ? m.get("health").getAsDouble() : 0,
				on && m.has("max") ? m.get("max").getAsDouble() : 20,
				on && m.has("dead") && m.get("dead").getAsBoolean()));
		}
		color = o.has("color") ? o.get("color").getAsInt() : 0xFFFFFF;
		mates = list;
		name = o.get("name").getAsString();
	}

	private static void draw(GuiGraphicsExtractor g) {
		Minecraft mc = Minecraft.getInstance();
		String team = name;
		if (team == null || mc.player == null || mc.gui.hud.isHidden() || mc.gui.hud.getDebugOverlay().showDebugScreen()) return;
		Font font = mc.font;
		List<Mate> list = mates;
		int width = font.width(team);
		for (Mate m : list) width = Math.max(width, 10 + font.width(m.name()) + 6 + font.width(health(m)));
		int x = 4, y = 4, h = 11 + list.size() * 10;
		g.fill(x - 2, y - 2, x + width + 3, y + h, 0x60000000);
		g.text(font, Component.literal(team), x, y, 0xFF000000 | color, true);
		y += 11;
		for (Mate m : list) {
			int dot = m.dead() ? 0xFFE04848 : m.online() ? 0xFF5BD35B : 0xFF7A7A7A;
			g.fill(x + 1, y + 2, x + 5, y + 6, dot);
			g.text(font, m.name(), x + 10, y, m.online() ? 0xFFFFFFFF : 0xFF9A9A9A, true);
			String hp = health(m);
			g.text(font, hp, x + width - font.width(hp), y, hpColor(m), true);
			y += 10;
		}
	}

	private static String health(Mate m) {
		if (!m.online()) return Component.translatable("mclauncher.team.offline").getString();
		if (m.dead()) return Component.translatable("mclauncher.team.dead").getString();
		return "❤ " + (int) Math.ceil(m.health());
	}

	private static int hpColor(Mate m) {
		if (!m.online()) return 0xFF7A7A7A;
		if (m.dead()) return 0xFFE04848;
		double f = m.max() <= 0 ? 0 : m.health() / m.max();
		return f > 0.66 ? 0xFF7CE36B : f > 0.33 ? 0xFFF2D24B : 0xFFFF5555;
	}
}
