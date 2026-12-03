package com.mcauto.mclauncher.guard;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.minimessage.MiniMessage;
import net.kyori.adventure.text.minimessage.tag.resolver.Placeholder;
import org.bukkit.Color;
import org.bukkit.GameMode;
import org.bukkit.Location;
import org.bukkit.Particle;
import org.bukkit.command.Command;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.plugin.messaging.PluginMessageListener;
import org.jetbrains.annotations.NotNull;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.MonthDay;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

public final class McLauncherGuard extends JavaPlugin implements Listener, PluginMessageListener {
	public static final String CHANNEL = "mclauncher:ticket";
	public static final String COSMETICS = "mclauncher:cosmetics";

	private final Set<UUID> verified = ConcurrentHashMap.newKeySet();
	private final Map<UUID, Location> lastPos = new HashMap<>();
	private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(8)).followRedirects(HttpClient.Redirect.NORMAL).build();

	private TicketVerifier verifier;
	private volatile Set<String> jarHashes = Set.of();
	/** Jar hashes of the modpack before the last update, so players who started the game just before it still get in. */
	private volatile Set<String> previousJarHashes = Set.of();
	private volatile Catalog catalog;
	private volatile Cases cases;
	private Store store;
	private ApiServer api;
	private ApiBridge bridge;
	private ChatBridge chat;
	private long tick;

	@Override
	public void onEnable() {
		saveDefaultConfig();
		try {
			store = new Store(getDataFolder().toPath().resolve("players"));
		} catch (IOException e) {
			throw new IllegalStateException("Can't create the player data folder", e);
		}
		loadAll();
		getServer().getMessenger().registerIncomingPluginChannel(this, CHANNEL, this);
		getServer().getMessenger().registerOutgoingPluginChannel(this, COSMETICS);
		getServer().getPluginManager().registerEvents(this, this);
		getServer().getScheduler().runTaskTimer(this, this::trails, 20L, 2L);
		// Pick up a new modpack manifest or item catalog from GitHub without a restart (same pace as McLauncher).
		long tenMinutes = 20L * 60 * 10;
		getServer().getScheduler().runTaskTimerAsynchronously(this, this::fetchRemote, tenMinutes, tenMinutes);
		if ("change-me-to-a-long-random-string".equals(getConfig().getString("ticket-secret"))) {
			getLogger().warning("ticket-secret is still the default. Set your own long random secret in config.yml.");
		}
		startApi();
		startChat();
	}

	/** Links the game chat with McLauncher's #general (Supabase). Off until chat-bridge.secret is set. */
	private void startChat() {
		if (chat != null) chat.stop();
		chat = null;
		String secret = getConfig().getString("chat-bridge.secret", "");
		if (!getConfig().getBoolean("chat-bridge.enabled", true) || secret.isBlank()) return;
		chat = new ChatBridge(this, http, getConfig().getString("chat-bridge.url", ""), getConfig().getString("chat-bridge.key", ""), secret);
		chat.start();
	}

	@Override
	public void onDisable() {
		if (chat != null) chat.stop();
		if (bridge != null) bridge.uninstall();
		bridge = null;
		if (api != null) api.stop();
	}

	// ------------------------------------------------------------------ config and remote files

	private void loadAll() {
		reloadConfig();
		verifier = new TicketVerifier(
			getConfig().getString("ticket-secret", ""),
			getConfig().getLong("max-ticket-age-hours", 12) * 3600,
			getConfig().getString("modpack-version", ""),
			new HashSet<>(getConfig().getStringList("allowed-mods")),
			() -> {
				Set<String> all = new HashSet<>(jarHashes);
				all.addAll(previousJarHashes);
				return all;
			});
		setCatalog(readCatalogFallback());
		getServer().getScheduler().runTaskAsynchronously(this, this::fetchRemote);
	}

	private String readCatalogFallback() {
		Path cached = getDataFolder().toPath().resolve("catalog-cache.json");
		try {
			if (Files.exists(cached)) return Files.readString(cached);
			try (InputStream in = getResource("catalog.json")) {
				return new String(in.readAllBytes(), StandardCharsets.UTF_8);
			}
		} catch (IOException e) {
			throw new IllegalStateException("No cosmetics catalog", e);
		}
	}

	private void setCatalog(String json) {
		Catalog c = new Catalog(json);
		catalog = c;
		MonthDay start;
		try {
			start = MonthDay.parse("--" + getConfig().getString("advent-start", "12-14"));
		} catch (RuntimeException e) {
			getLogger().warning("advent-start must look like 12-14. Using December 14.");
			start = MonthDay.of(12, 14);
		}
		cases = new Cases(c, getConfig().getInt("season-year", 2026), start, getConfig().getInt("advent-days", 28));
	}

	private String get(String url) throws IOException, InterruptedException {
		HttpResponse<String> r = http.send(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(15)).GET().build(), HttpResponse.BodyHandlers.ofString());
		if (r.statusCode() != 200) throw new IOException("HTTP " + r.statusCode() + " for " + url);
		return r.body();
	}

	/** Pulls the modpack manifest (for jar hashes) and the cosmetics catalog from GitHub. */
	private void fetchRemote() {
		String manifestUrl = getConfig().getString("manifest-url", "");
		if (!manifestUrl.isBlank()) {
			try {
				Set<String> fresh = Set.copyOf(TicketVerifier.jarHashes(get(manifestUrl)));
				if (!fresh.equals(jarHashes)) {
					if (!jarHashes.isEmpty()) previousJarHashes = jarHashes;
					jarHashes = fresh;
				}
				getLogger().info("Modpack manifest loaded: " + jarHashes.size() + " allowed mod and pack files.");
			} catch (Exception e) {
				getLogger().warning("Couldn't load the modpack manifest (" + e.getMessage() + "). Mod files are only checked by id until it loads.");
			}
		}
		String base = getConfig().getString("cosmetics-url", "");
		if (!base.isBlank()) {
			try {
				String json = get(base + "catalog.json");
				setCatalog(json);
				Files.writeString(getDataFolder().toPath().resolve("catalog-cache.json"), json);
				getLogger().info("Cosmetics catalog loaded: " + catalog.items.size() + " items.");
			} catch (Exception e) {
				getLogger().warning("Couldn't load the cosmetics catalog (" + e.getMessage() + "). Using the saved copy.");
			}
		}
	}

	private void startApi() {
		if (!getConfig().getBoolean("api.enabled", true)) return;
		String tz = getConfig().getString("timezone", "");
		ZoneId zone = tz == null || tz.isBlank() ? ZoneId.systemDefault() : ZoneId.of(tz);
		api = new ApiServer(getLogger(), store, () -> catalog, () -> cases, () -> getConfig().getString("ticket-secret", ""),
			Set.copyOf(getConfig().getStringList("admins")), zone, new ApiServer.Hooks() {
				@Override public void equippedChanged(String uuid) {
					getServer().getScheduler().runTask(McLauncherGuard.this, () -> refresh(uuid));
				}
				@Override public boolean isOnline(String uuid) {
					for (UUID u : verified) if (Store.clean(u.toString()).equals(uuid)) return true;
					return false;
				}
				@Override public void paused(String uuid, String reason) {
					getServer().getScheduler().runTask(McLauncherGuard.this, () -> {
						for (Player p : getServer().getOnlinePlayers()) if (Store.clean(p.getUniqueId().toString()).equals(uuid)) kick(p, "paused", reason);
					});
				}
			});
		boolean shared = getConfig().getBoolean("api.share-minecraft-port", true);
		try {
			if (shared) {
				// Listen on localhost only; the bridge pipes web requests from the Minecraft port to it.
				api.start("127.0.0.1", 0);
				bridge = new ApiBridge(getLogger(), api.port());
				if (bridge.install()) {
					getLogger().info("McLauncher API shares the Minecraft port " + getServer().getPort() + ".");
					return;
				}
				bridge = null;
				api.stop();
				getLogger().warning("Falling back to the API's own port (api.port).");
			}
			api.start(getConfig().getString("api.host", "0.0.0.0"), getConfig().getInt("api.port", 25566));
		} catch (IOException e) {
			getLogger().severe("McLauncher API couldn't start: " + e.getMessage()
				+ ". Players can't sign in to McLauncher until this works.");
		}
	}

	// ------------------------------------------------------------------ join check

	private void kick(Player p, String key, String detail) {
		String raw = getConfig().getString("kick-messages." + key, "<red>Join with McLauncher.</red>");
		p.kick(MiniMessage.miniMessage().deserialize(raw, Placeholder.unparsed("mods", detail)));
	}

	@EventHandler
	public void onJoin(PlayerJoinEvent e) {
		Player p = e.getPlayer();
		if (p.hasPermission("mclauncher.bypass")) {
			verified.add(p.getUniqueId());
			afterVerified(p);
			return;
		}
		long ticks = getConfig().getLong("kick-after-seconds", 6) * 20L;
		p.getScheduler().runDelayed(this, task -> {
			if (p.isOnline() && !verified.contains(p.getUniqueId())) {
				getLogger().info(p.getName() + " joined without McLauncher.");
				kick(p, "no-launcher", "");
			}
		}, null, ticks);
	}

	@EventHandler
	public void onQuit(PlayerQuitEvent e) {
		verified.remove(e.getPlayer().getUniqueId());
		lastPos.remove(e.getPlayer().getUniqueId());
		Store.PlayerData d = store.find(e.getPlayer().getUniqueId().toString());
		if (d != null) {
			d.lastSeen = Instant.now().getEpochSecond();
			store.save(d);
		}
	}

	@Override
	public void onPluginMessageReceived(@NotNull String channel, @NotNull Player player, byte @NotNull [] message) {
		if (!CHANNEL.equals(channel)) return;
		TicketVerifier.Result r;
		try {
			r = verifier.verify(TicketVerifier.readMcString(message), player.getUniqueId().toString(), Instant.now().getEpochSecond());
		} catch (RuntimeException ex) {
			r = new TicketVerifier.Result(TicketVerifier.Status.BAD_TICKET, java.util.List.of());
		}
		final TicketVerifier.Result result = r;
		player.getScheduler().run(this, task -> {
			String detail = String.join(", ", result.bad());
			Store.PlayerData d = data(player);
			if (d.paused != null) {
				kick(player, "paused", d.paused);
				return;
			}
			// The ticket was valid, so McLauncher started this game, yet it loaded other mods, packs or tools: tampering.
			boolean tamper = switch (result.status()) { case BAD_MODS, BAD_PACKS, BAD_CLIENT -> true; default -> false; };
			if (tamper && getConfig().getBoolean("pause-on-tamper", true)) {
				String why = "joined with " + switch (result.status()) {
					case BAD_MODS -> "mods that aren't in the modpack: ";
					case BAD_PACKS -> "resource packs from files: ";
					default -> "extra Java tools: ";
				} + detail;
				if (store.pause(d, why, Instant.now().getEpochSecond())) getLogger().warning(player.getName() + " paused, " + why);
				kick(player, "paused", why);
				return;
			}
			switch (result.status()) {
				case OK -> {
					if (verified.add(player.getUniqueId())) afterVerified(player);
				}
				case NO_TICKET -> kick(player, "no-launcher", "");
				case BAD_TICKET -> kick(player, "bad-ticket", "");
				case BAD_MODS -> kick(player, "bad-mods", detail);
				case BAD_PACKS -> kick(player, "bad-packs", detail);
				case BAD_CLIENT -> kick(player, "bad-client", detail);
			}
			if (result.status() != TicketVerifier.Status.OK) getLogger().info(player.getName() + " refused: " + result.status() + " " + detail);
		}, null);
	}

	// ------------------------------------------------------------------ cosmetics

	private Store.PlayerData data(Player p) {
		return store.get(p.getUniqueId().toString(), p.getName());
	}

	private void afterVerified(Player p) {
		Store.PlayerData d = data(p);
		d.lastSeen = Instant.now().getEpochSecond();
		store.save(d);
		applyName(p, d);
		// The new player learns what everyone wears; everyone else learns what the new player wears.
		JsonObject all = new JsonObject();
		for (Player o : getServer().getOnlinePlayers()) if (verified.contains(o.getUniqueId())) all.add(Store.clean(o.getUniqueId().toString()), ApiServer.equippedOf(data(o)));
		send(p, all, true);
		JsonObject one = new JsonObject();
		one.add(d.uuid, ApiServer.equippedOf(d));
		for (Player o : getServer().getOnlinePlayers()) if (o != p && verified.contains(o.getUniqueId())) send(o, one, false);
	}

	/** Someone changed their equipped items in McLauncher. */
	private void refresh(String uuid) {
		Store.PlayerData d = store.find(uuid);
		if (d == null) return;
		for (Player p : getServer().getOnlinePlayers()) if (Store.clean(p.getUniqueId().toString()).equals(uuid)) applyName(p, d);
		JsonObject one = new JsonObject();
		one.add(d.uuid, ApiServer.equippedOf(d));
		for (Player o : getServer().getOnlinePlayers()) if (verified.contains(o.getUniqueId())) send(o, one, false);
	}

	private void send(Player to, JsonObject players, boolean full) {
		JsonObject msg = new JsonObject();
		msg.addProperty("base", getConfig().getString("cosmetics-url", ""));
		msg.addProperty("full", full);
		msg.add("players", players);
		to.sendPluginMessage(this, COSMETICS, TicketVerifier.writeMcString(msg.toString()));
	}

	/** Chat and tab list names in the equipped name color. The name above the head is drawn by the companion mod. */
	private void applyName(Player p, Store.PlayerData d) {
		Catalog.Item it = catalog.item(d.equipped.get("name"));
		if (it == null || !it.raw().has("colors")) {
			p.displayName(null);
			p.playerListName(null);
			return;
		}
		JsonArray colors = it.raw().getAsJsonArray("colors");
		StringBuilder tag = new StringBuilder();
		if (colors.size() == 1) tag.append("<color:").append(colors.get(0).getAsString()).append(">");
		else {
			tag.append("<gradient");
			for (JsonElement c : colors) tag.append(':').append(c.getAsString());
			tag.append(">");
		}
		Component name = MiniMessage.miniMessage().deserialize(tag + "<name>", Placeholder.unparsed("name", p.getName()));
		p.displayName(name);
		p.playerListName(name);
	}

	/** Particles behind moving players who equipped a trail. Everyone nearby sees them. */
	private void trails() {
		tick++;
		for (Player p : getServer().getOnlinePlayers()) {
			if (!verified.contains(p.getUniqueId()) || p.getGameMode() == GameMode.SPECTATOR || p.isInvisible()) continue;
			Store.PlayerData d = store.find(p.getUniqueId().toString());
			Catalog.Item it = d == null ? null : catalog.item(d.equipped.get("trail"));
			if (it == null) continue;
			Location now = p.getLocation();
			Location before = lastPos.put(p.getUniqueId(), now.clone());
			if (before == null || before.getWorld() != now.getWorld() || before.distanceSquared(now) < 0.0025) continue;
			Particle particle;
			try {
				particle = Particle.valueOf(it.raw().get("particle").getAsString());
			} catch (RuntimeException e) {
				continue;
			}
			JsonArray colors = it.raw().has("colors") ? it.raw().getAsJsonArray("colors") : new JsonArray();
			Location at = now.clone().add(0, 0.15, 0);
			if (particle == Particle.DUST && !colors.isEmpty()) {
				String hex = colors.get((int) (tick % colors.size())).getAsString().substring(1);
				p.getWorld().spawnParticle(particle, at, 3, 0.18, 0.05, 0.18, 0, new Particle.DustOptions(Color.fromRGB(Integer.parseInt(hex, 16)), 1.1f));
			} else if (particle == Particle.NOTE) {
				if (tick % 3 == 0) p.getWorld().spawnParticle(particle, at.add(0, 0.4, 0), 1, 0.2, 0.1, 0.2, 0);
			} else {
				p.getWorld().spawnParticle(particle, at, 2, 0.18, 0.05, 0.18, 0.01);
			}
		}
	}

	// ------------------------------------------------------------------ commands

	@Override
	public boolean onCommand(@NotNull CommandSender sender, @NotNull Command command, @NotNull String label, String @NotNull [] args) {
		if (args.length == 1 && args[0].equalsIgnoreCase("reload")) {
			loadAll();
			startChat();
			sender.sendMessage("McLauncherGuard reloaded. Manifest and catalog are loading in the background.");
			return true;
		}
		if (args.length == 1 && args[0].equalsIgnoreCase("paused")) {
			int n = 0;
			for (Store.PlayerData d : store.all()) {
				if (d.paused == null) continue;
				sender.sendMessage(d.name + ": " + d.paused);
				n++;
			}
			if (n == 0) sender.sendMessage("Nobody is paused.");
			return true;
		}
		if (args.length == 2 && args[0].equalsIgnoreCase("unpause")) {
			Store.PlayerData d = store.findByName(args[1]);
			if (d == null) {
				sender.sendMessage("No McLauncher player called " + args[1] + ".");
				return true;
			}
			store.unpause(d);
			sender.sendMessage(d.name + " can play again.");
			getLogger().info(sender.getName() + " unpaused " + d.name);
			return true;
		}
		if (args.length == 1 && args[0].equalsIgnoreCase("status")) {
			sender.sendMessage("Mod files known: " + jarHashes.size() + ", catalog items: " + catalog.items.size());
			for (Player p : getServer().getOnlinePlayers()) {
				sender.sendMessage(p.getName() + ": " + (verified.contains(p.getUniqueId()) ? "McLauncher" : p.hasPermission("mclauncher.bypass") ? "bypass" : "waiting"));
			}
			return true;
		}
		return false;
	}
}
