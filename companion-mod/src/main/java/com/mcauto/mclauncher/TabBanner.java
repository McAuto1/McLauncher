package com.mcauto.mclauncher;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import net.minecraft.client.gui.GuiGraphicsExtractor;

/**
 * A McLauncher profile card banner, redrawn in Minecraft pixels for one tab list row (about 8 px tall):
 * the card's two colors as a left-to-right gradient, darkened so names stay readable, and its pattern
 * in the accent color.
 */
public final class TabBanner {
	private TabBanner() {}

	public static void draw(GuiGraphicsExtractor g, int x0, int y0, int x1, int y1, JsonObject card) {
		int w = x1 - x0, h = y1 - y0;
		if (w <= 0 || h < 4) return;
		JsonArray colors = card.has("colors") ? card.getAsJsonArray("colors") : new JsonArray();
		int c0 = rgb(colors.size() > 0 ? colors.get(0).getAsString() : "#1c3160");
		int c1 = rgb(colors.size() > 1 ? colors.get(1).getAsString() : "#2a4478");
		int accent = rgb(card.has("accent") ? card.get("accent").getAsString() : "#9fd3ff");
		String pattern = card.has("pattern") ? card.get("pattern").getAsString() : "";

		for (int x = x0; x < x1; x += 2) {
			int c = shade(mix(c0, c1, (float) (x - x0) / w), 0.72f);
			g.fill(x, y0, Math.min(x + 2, x1), y1, 0xD8000000 | c);
		}
		g.fill(x0, y0, x1, y0 + 1, 0x22FFFFFF);

		int a = accent & 0xFFFFFF;
		switch (pattern) {
			case "snow" -> {
				for (int x = x0 + 2; x < x1; x += 5) {
					int k = hash(x - x0);
					if (k % 3 != 0) g.fill(x, y0 + 1 + k % (h - 2), x + 1, y0 + 2 + k % (h - 2), alpha(a, 0x90 + (k % 4) * 0x18));
				}
			}
			case "pines" -> {
				for (int x = x0 + 3; x + 5 < x1; x += 11) {
					int c = alpha(a, 0x58);
					g.fill(x + 2, y0 + 1, x + 3, y0 + 2, c);
					g.fill(x + 1, y0 + 2, x + 4, y0 + 4, c);
					g.fill(x, y0 + 4, x + 5, y0 + 6, c);
					g.fill(x + 2, y0 + 6, x + 3, y1, alpha(0x4a2f1a, 0x90));
				}
			}
			case "embers" -> {
				for (int x = x0 + 1; x < x1; x += 4) {
					int k = hash(x - x0);
					if (k % 2 == 0) {
						int y = y1 - 2 - (k % (h - 1));
						g.fill(x, y, x + 1, y + 1, alpha(a, 0x70 + (k % 5) * 0x18));
					}
				}
			}
			case "stripes" -> {
				for (int x = x0 - h; x < x1; x += 9) {
					for (int k = 0; k < h; k++) {
						int sx = x + k;
						if (sx + 3 <= x0 || sx >= x1) continue;
						g.fill(Math.max(sx, x0), y1 - 1 - k, Math.min(sx + 3, x1), y1 - k, alpha(a, 0x48));
					}
				}
			}
			case "aurora" -> {
				for (int x = x0; x < x1; x++) {
					int y = y0 + h / 2 - 1 + Math.round((float) Math.sin((x - x0) * 0.12) * (h / 3f));
					g.fill(x, y, x + 1, y + 2, alpha(a, 0x50));
				}
			}
			case "sparkle" -> {
				for (int x = x0 + 5; x + 2 < x1; x += 14) {
					int y = y0 + 2 + hash(x - x0) % Math.max(1, h - 4);
					g.fill(x, y, x + 1, y + 1, alpha(a, 0xF0));
					g.fill(x - 1, y, x, y + 1, alpha(a, 0x70));
					g.fill(x + 1, y, x + 2, y + 1, alpha(a, 0x70));
					g.fill(x, y - 1, x + 1, y, alpha(a, 0x70));
					g.fill(x, y + 1, x + 1, y + 2, alpha(a, 0x70));
				}
			}
			case "petals" -> {
				for (int x = x0 + 2; x + 2 < x1; x += 6) {
					int k = hash(x - x0);
					int y = y0 + 1 + k % Math.max(1, h - 3);
					if (k % 4 == 0) { // a little blossom
						g.fill(x, y, x + 1, y + 1, alpha(0xfff3a8, 0xC0));
						g.fill(x - 1, y, x, y + 1, alpha(a, 0x90));
						g.fill(x + 1, y, x + 2, y + 1, alpha(a, 0x90));
						g.fill(x, y - 1, x + 1, y, alpha(a, 0x90));
						g.fill(x, y + 1, x + 1, y + 2, alpha(a, 0x90));
					} else if (k % 3 == 0) {
						g.fill(x, y, x + 2, y + 1, alpha(a, 0x70));
					}
				}
			}
			case "cash" -> {
				for (int x = x0 + 4; x + 6 < x1; x += 17) {
					int y = y0 + 1 + hash(x - x0) % Math.max(1, h - 4);
					g.fill(x, y, x + 6, y + 3, alpha(a, 0x40));
					g.fill(x + 2, y + 1, x + 4, y + 2, alpha(a, 0x80));
				}
			}
			default -> { }
		}
	}

	private static int hash(int n) {
		n = (n ^ 61) ^ (n >>> 16);
		n *= 9;
		n ^= n >>> 4;
		n *= 0x27d4eb2d;
		n ^= n >>> 15;
		return n & 0x7fffffff;
	}

	private static int alpha(int rgb, int a) { return (Math.min(255, a) << 24) | (rgb & 0xFFFFFF); }

	private static int rgb(String hex) {
		try {
			return Integer.parseInt(hex.replace("#", ""), 16) & 0xFFFFFF;
		} catch (NumberFormatException e) {
			return 0x2a4478;
		}
	}

	private static int mix(int a, int b, float t) {
		int r = Math.round(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t);
		int g = Math.round(((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t);
		int bl = Math.round((a & 255) * (1 - t) + (b & 255) * t);
		return (r << 16) | (g << 8) | bl;
	}

	private static int shade(int c, float k) {
		return (Math.round(((c >> 16) & 255) * k) << 16) | (Math.round(((c >> 8) & 255) * k) << 8) | Math.round((c & 255) * k);
	}
}
