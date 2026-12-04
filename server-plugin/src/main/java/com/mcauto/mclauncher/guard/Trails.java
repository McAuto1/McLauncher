package com.mcauto.mclauncher.guard;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import org.bukkit.Color;
import org.bukkit.Location;
import org.bukkit.Particle;
import org.bukkit.World;
import org.bukkit.entity.Player;

/**
 * Draws one trail step behind a moving player. Runs every 2 ticks. Everyone nearby sees it.
 * The catalog item says which particle, its colors and how it moves ("style"):
 * drift (falls or floats around the feet), puff (flames with a wisp of smoke), helix (two colored strands
 * spiralling up), notes (music notes in changing colors), rise (pulled up or drawn in), spark (glints with a
 * firework flash now and then).
 */
final class Trails {
	private Trails() {}

	static void step(Player p, Location now, JsonObject item, long tick) {
		Particle particle;
		try {
			particle = Particle.valueOf(item.get("particle").getAsString());
		} catch (RuntimeException e) {
			return;
		}
		JsonArray colors = item.has("colors") ? item.getAsJsonArray("colors") : new JsonArray();
		String style = item.has("style") ? item.get("style").getAsString() : "drift";
		World w = p.getWorld();
		double yaw = Math.toRadians(now.getYaw());
		Location back = now.clone().add(Math.sin(yaw) * 0.35, 0, -Math.cos(yaw) * 0.35); // a step behind
		try {
			switch (style) {
				case "helix" -> {
					double a = tick * 0.55;
					double y = 0.15 + (tick % 12) * 0.12;
					for (int s = 0; s < 2; s++) {
						double t = a + s * Math.PI;
						Location at = back.clone().add(Math.cos(t) * 0.42, y, Math.sin(t) * 0.42);
						spawnColored(w, particle, at, color(colors, s), 0, 0);
					}
				}
				case "notes" -> {
					if (tick % 3 != 0) return;
					// For notes, offsetX with count 0 picks the color (0..1 around the note wheel).
					w.spawnParticle(Particle.NOTE, back.clone().add(0, 0.7, 0), 0, (tick % 24) / 24.0, 0, 0, 1);
				}
				case "puff" -> {
					w.spawnParticle(particle, back.clone().add(0, 0.1, 0), 2, 0.15, 0.03, 0.15, 0.006);
					if (tick % 8 == 0) w.spawnParticle(Particle.SMOKE, back.clone().add(0, 0.3, 0), 1, 0.1, 0.05, 0.1, 0.01);
				}
				case "rise" -> {
					if (particle == Particle.ENCHANT) {
						// Enchant glyphs fly in from the offset toward the spot behind the player.
						w.spawnParticle(particle, back.clone().add(0, 0.8, 0), 4, 0, 0, 0, 1.2);
					} else {
						w.spawnParticle(particle, back.clone().add(0, 0.1, 0), 3, 0.22, 0.05, 0.22, 0.02);
					}
				}
				case "spark" -> {
					w.spawnParticle(particle, back.clone().add(0, 0.35, 0), 1, 0.15, 0.1, 0.15, 0.015);
					if (tick % 10 == 0) w.spawnParticle(Particle.FIREWORK, back.clone().add(0, 0.5, 0), 2, 0.1, 0.1, 0.1, 0.04);
				}
				default -> { // drift
					double up = particle == Particle.CHERRY_LEAVES ? 1.5 : 0.25;
					int n = particle == Particle.HAPPY_VILLAGER ? 1 : 2;
					spawnColored(w, particle, back.clone().add(0, up, 0), color(colors, (int) tick), n, 0.25);
				}
			}
		} catch (IllegalArgumentException e) {
			// A particle that needs data this code doesn't give it: skip quietly.
		}
	}

	/** DUST gets the color; any other particle just spawns. */
	private static void spawnColored(World w, Particle particle, Location at, Color c, int count, double spread) {
		if (particle == Particle.DUST) {
			w.spawnParticle(particle, at, Math.max(1, count), spread, spread * 0.3, spread, 0, new Particle.DustOptions(c, 1.0f));
		} else if (particle.getDataType() == Void.class) {
			w.spawnParticle(particle, at, Math.max(1, count), spread, spread * 0.3, spread, 0);
		}
	}

	private static Color color(JsonArray colors, int i) {
		if (colors.isEmpty()) return Color.WHITE;
		String hex = colors.get(Math.floorMod(i, colors.size())).getAsString().replace("#", "");
		try {
			return Color.fromRGB(Integer.parseInt(hex, 16));
		} catch (NumberFormatException e) {
			return Color.WHITE;
		}
	}
}
