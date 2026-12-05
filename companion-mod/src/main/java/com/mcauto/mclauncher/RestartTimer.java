package com.mcauto.mclauncher;

import com.google.gson.JsonObject;
import com.mcauto.mclauncher.mixin.BossHealthOverlayAccessor;
import net.fabricmc.fabric.api.client.rendering.v1.hud.HudElementRegistry;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;

/**
 * Top of the screen, under any boss bars: "Server restart in 5 min", then seconds for the last minute.
 * The plugin sends {"restart": epoch millis or 0, "now": its clock}, so a wrong PC clock doesn't matter.
 */
public final class RestartTimer {
	private static volatile long at;
	/** Server clock minus this PC's clock. */
	private static volatile long skew;

	private RestartTimer() {}

	static void register() {
		HudElementRegistry.addLast(Identifier.fromNamespaceAndPath("mclauncher", "restart"), (g, delta) -> draw(g));
	}

	static void clear() { at = 0; }

	static void receive(JsonObject o) {
		if (o.has("now")) skew = o.get("now").getAsLong() - System.currentTimeMillis();
		at = o.get("restart").getAsLong();
	}

	/** "5 min" or "42 s", null when no restart is coming. */
	static Component left() {
		if (at == 0) return null;
		long ms = at - (System.currentTimeMillis() + skew);
		if (ms <= 0) return Component.translatable("mclauncher.restart.now");
		long s = (ms + 999) / 1000;
		return s > 60
			? Component.translatable("mclauncher.restart.minutes", (s + 59) / 60)
			: Component.translatable("mclauncher.restart.seconds", s);
	}

	private static void draw(GuiGraphicsExtractor g) {
		Minecraft mc = Minecraft.getInstance();
		Component left = left();
		if (left == null || mc.player == null || mc.gui.hud.isHidden()) return;
		long ms = at - (System.currentTimeMillis() + skew);
		int bars = ((BossHealthOverlayAccessor) mc.gui.hud.getBossOverlay()).mclauncher$events().size();
		int y = bars == 0 ? 4 : 12 + bars * 19 - 2;
		Component line = Component.translatable("mclauncher.restart.line", left);
		int w = mc.font.width(line);
		int x = g.guiWidth() / 2;
		g.fill(x - w / 2 - 4, y - 2, x + w / 2 + 4, y + 10, 0x80000000);
		boolean last = ms <= 60_000;
		// The last minute blinks gently between red and gold.
		int color = last && (System.currentTimeMillis() / 500) % 2 == 0 ? 0xFFFF6B5B : 0xFFFFD98F;
		g.centeredText(mc.font, line, x, y, color);
	}
}
