package com.mcauto.mclauncher.guard;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.minimessage.MiniMessage;
import net.kyori.adventure.text.minimessage.tag.resolver.Placeholder;
import org.bukkit.GameMode;
import org.bukkit.Location;
import org.bukkit.command.Command;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerKickEvent;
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
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

public final class McLauncherGuard extends JavaPlugin implements Listener, PluginMessageListener {
	public static final String CHANNEL = "mclauncher:ticket";
	public static final String COSMETICS = "mclauncher:cosmetics";

	private final Set<UUID> verified = ConcurrentHashMap.newKeySet();
	/** Players banned on the admin website (clean uuids), from McLauncher's API. */
	private final Set<String> banned = ConcurrentHashMap.newKeySet();
	/** Players this plugin is kicking right now: nobody sees them leave. */
	private final Set<UUID> kicking = ConcurrentHashMap.newKeySet();
	private final Map<UUID, Location> lastPos = new HashMap<>();
	private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(8)).followRedirects(HttpClient.Redirect.NORMAL).build();

	private TicketVerifier verifier;
	private volatile Set<String> jarHashes = Set.of();
	private volatile boolean manifestFetched;
	private final java.util.Map<UUID, net.kyori.adventure.text.Component> joinMessages = new ConcurrentHashMap<>();
	/** Jar hashes of the modpack before the last update, so players who started the game just before it still get in. */
	private volatile Set<String> previousJarHashes = Set.of();
	private volatile Catalog catalog;
	private volatile Cases cases;
	private Store store;
	private ApiServer api;
	private ApiBridge bridge;
	private ChatBridge chat;
	private AuditLog audit;
	private Supa supa;
	private Teams teams;
	private Shares shares;
	private Restart restart;
	/** Mod ids allowed on the client: config allowed-mods plus the manifest's modIds. */
	private final Set<String> allowedModIds = ConcurrentHashMap.newKeySet();
	private final Gate gate = new Gate(this);
	private long tick;
	private TabPlaytime playtime;
	private volatile boolean syncing;
	private volatile boolean syncWarned;
	static final String DEFAULT_COSMETICS_API = "https://clyucqcuhfajuomuefoh.supabase.co/functions/v1/mcl-api";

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
		getServer().getMessenger().registerOutgoingPluginChannel(this, Info.CHANNEL);
		getServer().getMessenger().registerIncomingPluginChannel(this, Info.SHARE, this);
		getServer().getPluginManager().registerEvents(this, this);
		gate.createLimbo();
		getServer().getPluginManager().registerEvents(gate, this);
		getServer().getScheduler().runTaskTimer(this, this::trails, 20L, 2L);
		// Pick up a new modpack manifest or item catalog from GitHub without a restart (same pace as McLauncher).
		long tenMinutes = 20L * 60 * 10, twoMinutes = 20L * 60 * 2;
		getServer().getScheduler().runTaskTimerAsynchronously(this, this::fetchCatalog, tenMinutes, tenMinutes);
		// The mod list more often, so a mod update pushed to GitHub counts within a couple of minutes.
		getServer().getScheduler().runTaskTimerAsynchronously(this, this::fetchManifest, twoMinutes, twoMinutes);
		if ("change-me-to-a-long-random-string".equals(getConfig().getString("ticket-secret"))) {
			getLogger().warning("ticket-secret is still the default. Set your own long random secret in config.yml.");
		}
		startApi();
		startChat();
		// Admin log: every change to the server goes to McLauncher's #public-logs / #private-logs.
		audit = new AuditLog(this, http, getConfig().getString("chat-bridge.url", ""), getConfig().getString("chat-bridge.key", ""),
			getConfig().getBoolean("chat-bridge.enabled", true) ? getConfig().getString("chat-bridge.secret", "") : "",
			getConfig().getBoolean("audit.in-game", true));
		audit.start();
		// What players wear lives in McLauncher's API (Supabase): check it every 20 s while someone is on.
		getServer().getScheduler().runTaskTimerAsynchronously(this, this::syncEquipped, 100L, 400L);
		startPlaytime();
		startSocial();
		restart.clearRemote();
	}

	/** Teams (tab colors, /tc, team HUD), stats sharing and the restart countdown. */
	private void startSocial() {
		if (teams != null) teams.stop();
		if (shares != null) shares.stop();
		boolean link = getConfig().getBoolean("chat-bridge.enabled", true);
		supa = new Supa(http, getConfig().getString("chat-bridge.url", ""), getConfig().getString("chat-bridge.key", ""),
			link ? getConfig().getString("chat-bridge.secret", "") : "");
		teams = new Teams(this, supa, p -> verified.contains(p.getUniqueId()), this::rename);
		teams.start();
		shares = new Shares(this, store, p -> verified.contains(p.getUniqueId()), teams::teamIdOf);
		shares.start();
		if (restart == null) restart = new Restart(this, () -> supa, p -> verified.contains(p.getUniqueId()));
	}

	private void rename(Player p) {
		Store.PlayerData d = store.find(p.getUniqueId().toString());
		if (d != null) applyName(p, d);
		else applyName(p, data(p));
	}

	private void startPlaytime() {
		if (playtime != null) playtime.stop();
		playtime = new TabPlaytime(this);
		if (getConfig().getBoolean("tab-playtime", true)) playtime.start();
		else playtime.remove();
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
		if (audit != null) audit.stop();
		if (chat != null) chat.stop();
		if (teams != null) teams.stop();
		if (shares != null) shares.stop();
		if (playtime != null) playtime.stop();
		if (bridge != null) bridge.uninstall();
		bridge = null;
		if (api != null) api.stop();
	}

	// ------------------------------------------------------------------ config and remote files

	private void loadAll() {
		reloadConfig();
		allowedModIds.clear();
		allowedModIds.addAll(getConfig().getStringList("allowed-mods"));
		verifier = new TicketVerifier(
			getConfig().getString("ticket-secret", ""),
			getConfig().getLong("max-ticket-age-hours", 12) * 3600,
			getConfig().getString("modpack-version", ""),
			allowedModIds,
			() -> {
				Set<String> all = new HashSet<>(jarHashes);
				all.addAll(previousJarHashes);
				return all;
			}).requireNoAttach(getConfig().getBoolean("require-no-attach", true));
		setCatalog(readCatalogFallback());
		// The last manifest that loaded, so mod files are checked from the first join even if GitHub is slow or down.
		if (jarHashes.isEmpty()) {
			try {
				Path cached = getDataFolder().toPath().resolve("manifest-cache.json");
				if (Files.exists(cached)) {
					String json = Files.readString(cached);
					jarHashes = Set.copyOf(TicketVerifier.jarHashes(json));
					allowedModIds.addAll(TicketVerifier.modIds(json));
				}
			} catch (Exception e) {
				getLogger().warning("Couldn't read the saved modpack manifest: " + e.getMessage());
			}
		}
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

	/**
	 * A file from this repo on GitHub, as fresh as possible: raw.githubusercontent.com serves old copies for
	 * 5 minutes after a push, GitHub's API only 1 minute. Falls back to the raw address (rate limit, outage).
	 */
	private String getFresh(String url) throws IOException, InterruptedException {
		java.util.regex.Matcher m = java.util.regex.Pattern.compile("^https://raw\\.githubusercontent\\.com/([^/]+)/([^/]+)/([^/]+)/(.+)$").matcher(url);
		if (m.matches()) {
			try {
				String api = "https://api.github.com/repos/" + m.group(1) + "/" + m.group(2) + "/contents/" + m.group(4) + "?ref=" + m.group(3);
				HttpResponse<String> r = http.send(HttpRequest.newBuilder(URI.create(api)).timeout(Duration.ofSeconds(10))
					.header("Accept", "application/vnd.github.raw+json").header("User-Agent", "McLauncherGuard").GET().build(),
					HttpResponse.BodyHandlers.ofString());
				if (r.statusCode() == 200) return r.body();
			} catch (IOException e) { /* use raw */ }
		}
		return get(url);
	}

	/** Pulls the modpack manifest (for jar hashes) and the cosmetics catalog from GitHub. */
	private void fetchRemote() {
		fetchManifest();
		fetchCatalog();
	}

	private void fetchManifest() {
		String manifestUrl = getConfig().getString("manifest-url", "");
		if (manifestUrl.isBlank()) return;
		try {
			String json = getFresh(manifestUrl);
			Set<String> fresh = Set.copyOf(TicketVerifier.jarHashes(json));
			if (!getConfig().getStringList("allowed-mods").isEmpty()) allowedModIds.addAll(TicketVerifier.modIds(json));
			try {
				Files.writeString(getDataFolder().toPath().resolve("manifest-cache.json"), json);
			} catch (IOException ignored) { /* next fetch tries again */ }
			boolean first = !manifestFetched;
			manifestFetched = true;
			if (fresh.equals(jarHashes)) return;
			// The last list stays allowed too, so players who haven't pressed Play since the update aren't kicked.
			if (!jarHashes.isEmpty()) previousJarHashes = jarHashes;
			if (!first && audit != null) {
				int added = 0, removed = 0;
				for (String h : fresh) if (!jarHashes.contains(h)) added++;
				for (String h : jarHashes) if (!fresh.contains(h)) removed++;
				audit.post("The modpack was updated: " + added + " file(s) added or changed, " + removed + " removed or replaced.",
					"Modpack manifest changed on GitHub: " + added + " new file hash(es), " + removed + " gone. Players get it when they press Play.");
			}
			jarHashes = fresh;
			getLogger().info("Modpack manifest loaded: " + jarHashes.size() + " allowed mod and pack files.");
		} catch (Exception e) {
			getLogger().warning("Couldn't load the modpack manifest (" + e.getMessage() + "). Mod files are only checked by id until it loads.");
		}
	}

	private void fetchCatalog() {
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
		if (!getConfig().getBoolean("api.enabled", false)) return;
		String tz = getConfig().getString("timezone", "");
		ZoneId zone = tz == null || tz.isBlank() ? ZoneId.systemDefault() : ZoneId.of(tz);
		api = new ApiServer(getLogger(), store, () -> catalog, () -> cases, () -> getConfig().getString("ticket-secret", ""),
			Set.copyOf(getConfig().getStringList("admins")), zone, new ApiServer.Hooks() {
				@Override public void equippedChanged(String uuid) {
					getServer().getScheduler().runTask(McLauncherGuard.this, () -> refresh(uuid));
				}
				@Override public void adminAction(String publicText, String privateText) {
					if (audit != null) audit.post(publicText, privateText);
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

	/**
	 * Error codes shown instead of the reason (hide-kick-reasons, on by default), so someone trying to get in
	 * without McLauncher learns nothing. The server log still says what happened, with the same code.
	 */
	static final Map<String, String> KICK_CODES = Map.of(
		"no-launcher", "x18000021", // no ticket in time
		"bad-ticket", "x18000022",  // ticket fake, too old or for someone else
		"bad-mods", "x18000023",    // mods not in the modpack
		"bad-packs", "x18000024",   // resource packs from files
		"bad-client", "x18000025",  // extra Java tools (agents)
		"paused", "x18000026",      // account paused
		"wrong-client", "x18000027" // not a Fabric game at all (vanilla, Lunar, Badlion...)
	);

	/** Why a join was refused, in words (admins only: a cheater shouldn't learn more than the error code). */
	private static final Map<String, String> KICK_WORDS = Map.of(
		"no-launcher", "didn't start the game with McLauncher",
		"bad-ticket", "McLauncher ticket fake, too old or someone else's",
		"bad-mods", "mods that aren't in the modpack",
		"bad-packs", "resource packs from files",
		"bad-client", "extra Java tools",
		"paused", "account paused",
		"wrong-client", "not a Fabric game",
		"banned", "banned");
	/** Last refused-join line per player and reason, so retrying doesn't flood the log. */
	private final Map<String, Long> refusedLogged = new ConcurrentHashMap<>();

	private void logRefused(Player p, String key, String detail) {
		if (audit == null) return;
		String k = p.getUniqueId() + "|" + key;
		long now = System.currentTimeMillis();
		Long last = refusedLogged.get(k);
		if (last != null && now - last < 10 * 60_000L) return;
		refusedLogged.put(k, now);
		String code = KICK_CODES.get(key);
		String what = verified.contains(p.getUniqueId()) ? " was kicked" : " couldn't join";
		audit.post(p.getName() + what + (code != null ? " (error " + code + ")." : "."),
			p.getName() + what + ": " + KICK_WORDS.getOrDefault(key, key) + (detail.isEmpty() ? "" : " (" + detail + ")")
				+ (code != null ? ", error " + code : "") + ".");
	}

	private void kick(Player p, String key, String detail) {
		kicking.add(p.getUniqueId());
		logRefused(p, key, detail);
		String code = KICK_CODES.get(key);
		if (code != null && getConfig().getBoolean("hide-kick-reasons", true)) {
			getLogger().info(p.getName() + " kicked " + code + " (" + key + (detail.isEmpty() ? "" : ": " + detail) + ")");
			p.kick(MiniMessage.miniMessage().deserialize(
				"<red>Couldn't join La Gran Serie.</red>\n\n<gray>Error <code></gray>", Placeholder.unparsed("code", code)));
			return;
		}
		String raw = getConfig().getString("kick-messages." + key, "<red>Join with McLauncher.</red>");
		p.kick(MiniMessage.miniMessage().deserialize(raw, Placeholder.unparsed("mods", detail)));
	}

	@EventHandler
	public void onJoin(PlayerJoinEvent e) {
		Player p = e.getPlayer();
		if (p.hasPermission("mclauncher.bypass")) {
			gate.letIn(p);
			gate.hideHeldFrom(p);
			verified.add(p.getUniqueId());
			afterVerified(p);
			if (audit != null) audit.post(p.getName() + " joined without the McLauncher check (bypass permission)",
				p.getName() + " joined without the McLauncher check: they have mclauncher.bypass. Client: " + p.getClientBrandName());
			return;
		}
		// Held until the ticket checks out: no movement, no actions, nobody visible, only nearby chunks.
		if (!verified.contains(p.getUniqueId())) gate.hold(p);
		// "X joined the game" only once McLauncher checks out (a refused client never shows up in the chat).
		if (e.joinMessage() != null) joinMessages.put(p.getUniqueId(), e.joinMessage());
		e.joinMessage(null);
		// McLauncher always starts Fabric, and the client says which game it is before it joins. Anything
		// else (vanilla, Lunar, Badlion, Feather...) can never send a ticket: out right away.
		String brand = p.getClientBrandName();
		if (brand != null && !brand.toLowerCase(java.util.Locale.ROOT).contains("fabric")) {
			e.joinMessage(null);
			kick(p, "wrong-client", brand);
			return;
		}
		// A real McLauncher game sends its ticket the moment it joins; this is only for clients that pretend.
		long ticks = Math.max(1, getConfig().getLong("ticket-timeout-seconds", 3)) * 20L;
		p.getScheduler().runDelayed(this, task -> {
			if (p.isOnline() && !verified.contains(p.getUniqueId())) {
				getLogger().info(p.getName() + " joined without McLauncher.");
				kick(p, "no-launcher", "");
			}
		}, null, ticks);
	}

	@EventHandler
	public void onKick(PlayerKickEvent e) {
		if (kicking.contains(e.getPlayer().getUniqueId())) e.leaveMessage(net.kyori.adventure.text.Component.empty());
	}

	@EventHandler
	public void onQuit(PlayerQuitEvent e) {
		// Kicked by this plugin, or never got past the McLauncher check: no "left the game" in the chat.
		if (kicking.remove(e.getPlayer().getUniqueId()) || !verified.contains(e.getPlayer().getUniqueId())) e.quitMessage(null);
		verified.remove(e.getPlayer().getUniqueId());
		joinMessages.remove(e.getPlayer().getUniqueId());
		gate.forget(e.getPlayer());
		lastPos.remove(e.getPlayer().getUniqueId());
		Store.PlayerData d = store.find(e.getPlayer().getUniqueId().toString());
		if (d != null) {
			d.lastSeen = Instant.now().getEpochSecond();
			store.save(d);
		}
	}

	@Override
	public void onPluginMessageReceived(@NotNull String channel, @NotNull Player player, byte @NotNull [] message) {
		if (Info.SHARE.equals(channel)) {
			String json;
			try { json = TicketVerifier.readMcString(message); } catch (RuntimeException ex) { return; }
			if (json.length() > 4000) return;
			player.getScheduler().run(this, task -> shares.handle(player, json), null);
			return;
		}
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
			if (banned.contains(d.uuid)) {
				kick(player, "banned", "");
				return;
			}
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
				if (store.pause(d, why, Instant.now().getEpochSecond())) {
					getLogger().warning(player.getName() + " paused, " + why);
					if (audit != null) audit.post("The anti-cheat paused " + player.getName() + "'s account. An admin will look at it.",
						"McLauncher paused " + player.getName() + "'s account: " + why);
				}
				kick(player, "paused", why);
				return;
			}
			switch (result.status()) {
				case OK -> {
					gate.release(player);
					net.kyori.adventure.text.Component joined = joinMessages.remove(player.getUniqueId());
					if (joined != null) getServer().broadcast(joined);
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
		getServer().getScheduler().runTaskAsynchronously(this, this::syncEquipped);
		if (playtime != null && getConfig().getBoolean("tab-playtime", true)) playtime.update(p);
		teams.syncSoon();
		restart.sendInfo(p);
		shares.sendCount(p);
		// The new player learns what everyone wears; everyone else learns what the new player wears.
		JsonObject all = new JsonObject();
		for (Player o : getServer().getOnlinePlayers()) if (verified.contains(o.getUniqueId())) all.add(Store.clean(o.getUniqueId().toString()), ApiServer.equippedOf(data(o)));
		send(p, all, true);
		JsonObject one = new JsonObject();
		one.add(d.uuid, ApiServer.equippedOf(d));
		for (Player o : getServer().getOnlinePlayers()) if (o != p && verified.contains(o.getUniqueId())) send(o, one, false);
	}

	/**
	 * Off the main thread: reads what everyone wears from McLauncher's API and updates the players online.
	 * Anyone whose look changed gets their name color, and every McLauncher player learns the new look.
	 */
	private void syncEquipped() {
		if (syncing) return;
		Set<String> online = new HashSet<>();
		for (UUID u : verified) online.add(Store.clean(u.toString()));
		if (online.isEmpty()) return;
		syncing = true;
		try {
			String api = getConfig().getString("cosmetics-api", DEFAULT_COSMETICS_API);
			if (api == null || api.isBlank()) return;
			if (api.endsWith("/")) api = api.substring(0, api.length() - 1);
			JsonObject root = JsonParser.parseString(get(api + "/api/players")).getAsJsonObject();
			List<String> changed = new ArrayList<>();
			Set<String> nowBanned = new HashSet<>();
			for (JsonElement e : root.getAsJsonArray("players")) {
				JsonObject o = e.getAsJsonObject();
				String uuid = Store.clean(o.get("uuid").getAsString());
				if (o.has("banned") && o.get("banned").isJsonPrimitive() && o.get("banned").getAsBoolean()) nowBanned.add(uuid);
				if (!online.contains(uuid)) continue;
				Map<String, String> eq = new LinkedHashMap<>();
				JsonObject src = o.has("equipped") && o.get("equipped").isJsonObject() ? o.getAsJsonObject("equipped") : new JsonObject();
				for (Map.Entry<String, JsonElement> en : src.entrySet()) {
					if (Catalog.SLOTS.contains(en.getKey()) && en.getValue().isJsonPrimitive()) eq.put(en.getKey(), en.getValue().getAsString());
				}
				Store.PlayerData d = store.get(uuid, o.has("name") && !o.get("name").isJsonNull() ? o.get("name").getAsString() : null);
				if (eq.equals(d.equipped)) continue;
				d.equipped = eq;
				store.save(d);
				changed.add(uuid);
			}
			banned.retainAll(nowBanned);
			banned.addAll(nowBanned);
			if (!changed.isEmpty()) getServer().getScheduler().runTask(this, () -> changed.forEach(this::refresh));
			// Banned on the admin website while playing: out they go.
			if (online.stream().anyMatch(nowBanned::contains)) getServer().getScheduler().runTask(this, () -> {
				for (Player p : getServer().getOnlinePlayers()) {
					if (!banned.contains(Store.clean(p.getUniqueId().toString()))) continue;
					getLogger().info(p.getName() + " is banned, kicking.");
					kick(p, "banned", "");
				}
			});
			syncWarned = false;
		} catch (Exception e) {
			if (!syncWarned) getLogger().warning("Couldn't read what players wear from McLauncher (" + e.getMessage() + "). Trying again soon.");
			syncWarned = true;
		} finally {
			syncing = false;
		}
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
			// No name color: the scoreboard team adds [Team] and its color by itself.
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
		Component team = teams == null ? null : teams.tag(p);
		if (team != null) name = team.append(name);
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
			Trails.step(p, now, it.raw(), tick);
		}
	}

	// ------------------------------------------------------------------ commands

	@Override
	public boolean onCommand(@NotNull CommandSender sender, @NotNull Command command, @NotNull String label, String @NotNull [] args) {
		if (command.getName().equalsIgnoreCase("tc")) {
			if (!(sender instanceof Player p)) {
				sender.sendMessage("Only players have a team.");
				return true;
			}
			if (!verified.contains(p.getUniqueId())) return true;
			return teams.command(p, args);
		}
		if (args.length >= 1 && args[0].equalsIgnoreCase("restart")) {
			if (args.length == 2 && args[1].equalsIgnoreCase("cancel")) {
				sender.sendMessage(restart.cancel() ? "Restart called off." : "No restart is planned.");
				return true;
			}
			int minutes;
			try { minutes = args.length == 2 ? Integer.parseInt(args[1]) : -1; } catch (NumberFormatException e) { minutes = -1; }
			if (minutes < 1 || minutes > 240) {
				sender.sendMessage("Usage: /mclauncher restart <minutes 1-240> or /mclauncher restart cancel");
				return true;
			}
			restart.schedule(minutes);
			sender.sendMessage("Restart in " + minutes + " min. Everyone sees the countdown in the game and in McLauncher.");
			return true;
		}
		if (args.length == 1 && args[0].equalsIgnoreCase("reload")) {
			loadAll();
			startChat();
			startPlaytime();
			startSocial();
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
			sender.sendMessage("Mod files known: " + jarHashes.size() + ", mod ids allowed: " + allowedModIds.size() + ", catalog items: " + catalog.items.size());
			sender.sendMessage(teams.summary());
			sender.sendMessage(shares.summary());
			if (restart.at() > 0) sender.sendMessage("Restart in " + Math.max(0, (restart.at() - System.currentTimeMillis()) / 1000) + " s");
			for (Player p : getServer().getOnlinePlayers()) {
				sender.sendMessage(p.getName() + ": " + (verified.contains(p.getUniqueId()) ? "McLauncher" : p.hasPermission("mclauncher.bypass") ? "bypass" : "waiting"));
			}
			return true;
		}
		return false;
	}
}
