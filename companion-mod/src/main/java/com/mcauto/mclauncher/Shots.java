package com.mcauto.mclauncher;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.DeathScreen;

import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;

/**
 * Notes for McLauncher's screenshot gallery: which screenshots were taken with F3 open (coordinates on screen)
 * or on the death screen (coordinates in the text), so McLauncher can warn before posting them in #builds.
 * Written to config/mclauncher-shots.json: [{"name":"2026-12-05_20.11.03.png","f3":true,"death":false}, ...].
 */
public final class Shots {
	private static final int KEEP = 300;
	private static volatile boolean f3;
	private static volatile boolean death;

	private Shots() {}

	/** Called on the render thread when F2 is pressed, before the file is named. */
	public static void taking(Minecraft mc) {
		f3 = mc.gui.hud.getDebugOverlay().showDebugScreen();
		death = mc.gui.screen() instanceof DeathScreen;
	}

	/** Called with the file the screenshot goes to. */
	public static synchronized void named(File file) {
		if (!f3 && !death) return;
		Path out = FabricLoader.getInstance().getConfigDir().resolve("mclauncher-shots.json");
		try {
			JsonArray list = new JsonArray();
			if (Files.exists(out)) {
				JsonElement e = JsonParser.parseString(Files.readString(out));
				if (e.isJsonArray()) list = e.getAsJsonArray();
			}
			JsonObject o = new JsonObject();
			o.addProperty("name", file.getName());
			o.addProperty("f3", f3);
			o.addProperty("death", death);
			list.add(o);
			while (list.size() > KEEP) list.remove(0);
			Path tmp = out.resolveSibling("mclauncher-shots.json.tmp");
			Files.writeString(tmp, list.toString());
			Files.move(tmp, out, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
		} catch (Exception e) {
			Companion.LOG.warn("Could not note screenshot {}", file.getName(), e);
		}
	}
}
