package com.mcauto.mclauncher.guard;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import io.papermc.paper.event.player.AsyncChatEvent;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.format.NamedTextColor;
import net.kyori.adventure.text.format.TextColor;
import net.kyori.adventure.text.serializer.plain.PlainTextComponentSerializer;
import org.bukkit.Bukkit;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.HandlerList;
import org.bukkit.event.Listener;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.entity.Player;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.scheduler.BukkitTask;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

/**
 * Links the game chat with #general in McLauncher's chat (Supabase).
 * Game chat goes up; what players write in McLauncher shows in game as "[McLauncher] Name: text".
 * Uses two database functions that only work with the bridge secret, so the plugin never needs an admin key.
 */
final class ChatBridge implements Listener {
	private static final TextColor LANTERN = TextColor.color(0xFFC45C);

	private final JavaPlugin plugin;
	private final HttpClient http;
	private final String url;
	private final String key;
	private final String secret;
	private BukkitTask poll;
	private BukkitTask online;
	/** Newest McLauncher message already shown in game. -1 until the first poll (then old messages are skipped). */
	private volatile long after = -1;
	private volatile boolean polling;
	private volatile boolean warned;

	ChatBridge(JavaPlugin plugin, HttpClient http, String url, String key, String secret) {
		this.plugin = plugin;
		this.http = http;
		this.url = url.endsWith("/") ? url.substring(0, url.length() - 1) : url;
		this.key = key;
		this.secret = secret;
	}

	void start() {
		Bukkit.getPluginManager().registerEvents(this, plugin);
		poll = Bukkit.getScheduler().runTaskTimerAsynchronously(plugin, this::poll, 40L, 40L);
		// Who's on the server, every 30 s: McLauncher shows them as "Playing La Gran Serie" to everyone.
		online = Bukkit.getScheduler().runTaskTimer(plugin, this::reportOnline, 60L, 600L);
		plugin.getLogger().info("Game chat is linked with McLauncher's #general.");
	}

	void stop() {
		HandlerList.unregisterAll(this);
		if (poll != null) poll.cancel();
		if (online != null) online.cancel();
	}

	private JsonElement rpc(String fn, JsonObject body) throws Exception {
		HttpRequest req = HttpRequest.newBuilder(URI.create(url + "/rest/v1/rpc/" + fn))
			.timeout(Duration.ofSeconds(8))
			.header("apikey", key)
			.header("Content-Type", "application/json")
			.POST(HttpRequest.BodyPublishers.ofString(body.toString()))
			.build();
		HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
		if (res.statusCode() / 100 != 2) throw new IllegalStateException("HTTP " + res.statusCode() + " " + res.body());
		return JsonParser.parseString(res.body());
	}

	private void poll() {
		if (polling) return;
		polling = true;
		try {
			JsonObject body = new JsonObject();
			body.addProperty("secret", secret);
			body.addProperty("after_id", after);
			JsonArray rows = rpc("bridge_poll", body).getAsJsonArray();
			if (after < 0) {
				after = rows.isEmpty() ? 0 : rows.get(0).getAsJsonObject().get("id").getAsLong();
				return;
			}
			for (JsonElement e : rows) {
				JsonObject m = e.getAsJsonObject();
				after = Math.max(after, m.get("id").getAsLong());
				Component line = Component.text("[McLauncher] ", LANTERN)
					.append(Component.text(m.get("author_name").getAsString(), NamedTextColor.WHITE))
					.append(Component.text(": " + m.get("body").getAsString(), NamedTextColor.GRAY));
				Bukkit.getScheduler().runTask(plugin, () -> Bukkit.broadcast(line));
			}
			warned = false;
		} catch (Exception e) {
			if (!warned) plugin.getLogger().warning("McLauncher chat bridge: " + e.getMessage());
			warned = true;
		} finally {
			polling = false;
		}
	}

	/** Main thread: reads the player list, then sends it off the main thread. */
	private void reportOnline() {
		JsonArray uuids = new JsonArray();
		for (Player p : Bukkit.getOnlinePlayers()) uuids.add(p.getUniqueId().toString());
		if (uuids.isEmpty()) return;
		JsonObject body = new JsonObject();
		body.addProperty("secret", secret);
		body.add("uuids", uuids);
		Bukkit.getScheduler().runTaskAsynchronously(plugin, () -> {
			try {
				rpc("bridge_online", body);
			} catch (Exception e) {
				if (!warned) plugin.getLogger().warning("McLauncher online list: " + e.getMessage());
				warned = true;
			}
		});
	}

	@EventHandler(priority = EventPriority.MONITOR)
	public void onJoin(PlayerJoinEvent event) {
		// Show them right away instead of waiting for the next 30 s report.
		Bukkit.getScheduler().runTaskLater(plugin, this::reportOnline, 20L);
	}

	@EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
	public void onChat(AsyncChatEvent event) {
		String text = PlainTextComponentSerializer.plainText().serialize(event.message()).trim();
		if (text.isEmpty()) return;
		JsonObject body = new JsonObject();
		body.addProperty("secret", secret);
		body.addProperty("mc_uuid", event.getPlayer().getUniqueId().toString());
		body.addProperty("name", event.getPlayer().getName());
		body.addProperty("body", text.length() > 500 ? text.substring(0, 500) : text);
		Bukkit.getScheduler().runTaskAsynchronously(plugin, () -> {
			try {
				rpc("bridge_post", body);
			} catch (Exception e) {
				plugin.getLogger().warning("McLauncher chat bridge: " + e.getMessage());
			}
		});
	}
}
