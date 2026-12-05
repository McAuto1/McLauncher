package com.mcauto.mclauncher.guard;

import com.google.gson.JsonObject;
import org.bukkit.entity.Player;
import org.bukkit.plugin.java.JavaPlugin;

/**
 * "mclauncher:info": JSON messages for the companion mod (team HUD, restart countdown, stats sharing).
 * Games without a new enough companion mod never registered the channel, and Paper skips them.
 */
final class Info {
	static final String CHANNEL = "mclauncher:info";
	/** Client to server: stats sharing requests. */
	static final String SHARE = "mclauncher:share";

	private Info() {}

	static void send(JavaPlugin plugin, Player to, JsonObject msg) {
		if (!to.getListeningPluginChannels().contains(CHANNEL)) return;
		to.sendPluginMessage(plugin, CHANNEL, TicketVerifier.writeMcString(msg.toString()));
	}

	static JsonObject of(String key, com.google.gson.JsonElement value) {
		JsonObject o = new JsonObject();
		o.add(key, value);
		return o;
	}
}
