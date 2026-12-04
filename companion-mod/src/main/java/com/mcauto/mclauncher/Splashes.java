package com.mcauto.mclauncher;

import com.google.gson.JsonElement;
import com.google.gson.JsonParser;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.gui.ActiveTextCollector;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.TextAlignment;
import net.minecraft.client.gui.components.SplashRenderer;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.Style;
import net.minecraft.util.Mth;
import net.minecraft.util.Util;
import org.joml.Matrix3x2f;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ThreadLocalRandom;

/**
 * La Gran Serie's own title screen phrases instead of Minecraft's. McLauncher writes the list from
 * modpack/content.json ("splashes") on every Play; the built-in list is only the fallback.
 * Clicking the phrase swaps it for another one. A phrase can have several lines ("\n").
 */
public final class Splashes {
	private static final List<String> BUILT_IN = List.of(
		"Un Fortin",
		"Dewsilirincis",
		"Un tal dia Arech caminaba\nCon espada larga y panza cuadrada...",
		"Click = mando 20-30€",
		"Unai: estoy bro.",
		"Voy a quemar el monitor",
		"I DO EVERYTHING !!!",
		"EROLO IS BACK",
		"E bom bom ba",
		"Si os caes no moris",
		"Enzo, apágale la wifi");
	private static final Style STYLE = Style.EMPTY.withColor(0xFFFF00);
	private static String current = "";

	private Splashes() {}

	static List<String> all() {
		Path file = FabricLoader.getInstance().getConfigDir().resolve("mclauncher-splashes.json");
		try {
			List<String> out = new ArrayList<>();
			for (JsonElement e : JsonParser.parseString(Files.readString(file)).getAsJsonArray()) {
				String s = e.getAsString().strip();
				if (!s.isEmpty() && s.length() <= 200) out.add(s);
			}
			if (!out.isEmpty()) return out;
		} catch (Exception ignored) {
			// No list from McLauncher yet: use the built-in one.
		}
		return BUILT_IN;
	}

	/** A random phrase, never the one showing now (when there is more than one). */
	public static SplashRenderer next() {
		List<String> list = all();
		String pick = list.get(ThreadLocalRandom.current().nextInt(list.size()));
		for (int i = 0; i < 8 && list.size() > 1 && pick.equals(current); i++) {
			pick = list.get(ThreadLocalRandom.current().nextInt(list.size()));
		}
		current = pick;
		return new Multi(pick);
	}

	/** True when (x, y) is on the phrase: undoes the same turn and scale the phrase is drawn with. */
	public static boolean hit(SplashRenderer splash, Font font, int screenWidth, double x, double y) {
		if (!(splash instanceof Multi m)) return false;
		double dx = x - (screenWidth / 2.0 + 123), dy = y - 69;
		double a = 0.34906584; // the phrase is turned -20°, so turn the click +20° back
		double rx = dx * Math.cos(a) - dy * Math.sin(a);
		double ry = dx * Math.sin(a) + dy * Math.cos(a);
		float scale = 1.8f * 100f / (m.width(font) + 32);
		rx /= scale;
		ry /= scale;
		int half = m.width(font) / 2 + 6;
		int top = -8 - (m.lines.size() - 1) * 5 - 4;
		int bottom = top + m.lines.size() * 10 + 8;
		return Math.abs(rx) <= half && ry >= top && ry <= bottom;
	}

	/** Draws like Minecraft's splash (yellow, turned, pulsing), but line by line. */
	static final class Multi extends SplashRenderer {
		final List<Component> lines = new ArrayList<>();

		Multi(String text) {
			super(Component.literal(text).withStyle(STYLE));
			for (String line : text.split("\n")) lines.add(Component.literal(line).withStyle(STYLE));
		}

		int width(Font font) {
			int w = 0;
			for (Component c : lines) w = Math.max(w, font.width(c));
			return w;
		}

		@Override
		public void extractRenderState(GuiGraphicsExtractor g, int screenWidth, Font font, float opacity) {
			int w = width(font);
			ActiveTextCollector text = g.textRenderer();
			float pulse = 1.8f - Mth.abs(Mth.sin((float) (Util.getMillis() % 1000L) / 1000f * Mth.TWO_PI) * 0.1f);
			float scale = pulse * 100f / (w + 32);
			Matrix3x2f pose = new Matrix3x2f(text.defaultParameters().pose())
				.translate(screenWidth / 2f + 123f, 69f)
				.rotate(-0.34906584f)
				.scale(scale);
			ActiveTextCollector.Parameters params = text.defaultParameters().withOpacity(opacity).withPose(pose);
			int top = -8 - (lines.size() - 1) * 5;
			for (int i = 0; i < lines.size(); i++) {
				Component line = lines.get(i);
				text.accept(TextAlignment.LEFT, -font.width(line) / 2, top + i * 10, params, line);
			}
		}
	}
}
