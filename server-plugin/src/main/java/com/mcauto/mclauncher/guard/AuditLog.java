package com.mcauto.mclauncher.guard;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.format.NamedTextColor;
import org.bukkit.Bukkit;
import org.bukkit.GameMode;
import org.bukkit.Material;
import org.bukkit.command.BlockCommandSender;
import org.bukkit.command.CommandSender;
import org.bukkit.command.ConsoleCommandSender;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.HandlerList;
import org.bukkit.event.Listener;
import org.bukkit.event.block.BlockPlaceEvent;
import org.bukkit.event.player.PlayerCommandPreprocessEvent;
import org.bukkit.event.player.PlayerGameModeChangeEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.event.server.PluginDisableEvent;
import org.bukkit.event.server.PluginEnableEvent;
import org.bukkit.event.server.RemoteServerCommandEvent;
import org.bukkit.event.server.ServerCommandEvent;
import org.bukkit.inventory.ItemStack;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.scheduler.BukkitTask;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.regex.Pattern;

/**
 * Admin log: anything that changes the server is reported to McLauncher's chat, at three levels:
 * #public-logs (everyone, and the game chat) gets everything that gives no gameplay edge, coordinates hidden;
 * #private-logs (admins, and ops in the game chat) adds detail that is a little unfair to know (config values, mod
 * names, which world); #critical-logs (admins, only after typing its password, which everyone sees in #public-logs)
 * gets the full detail, coordinates included. Covers commands from ops, the panel console and RCON, game mode changes, items taken in creative,
 * command blocks, plugins added/removed, config files edited (also while the server was off), modpack updates and
 * McLauncher's admin tools. There's no switch to turn it off: changing this plugin's config is itself logged, and if the
 * plugin goes quiet while players are on, McLauncher reports that too (see the log_watchdog database function).
 */
final class AuditLog implements Listener {
	static final String PUBLIC = "public-logs";
	static final String PRIVATE = "private-logs";
	static final String CRITICAL = "critical-logs";

	/** Commands that never change anything: not logged. */
	private static final Set<String> HARMLESS = Set.of(
		"msg", "tell", "w", "r", "reply", "me", "list", "help", "?", "teammsg", "tm", "trigger", "ping", "rules",
		"pvpinfo", "pvpstatus", "pvplist", "tps", "mspt", "version", "ver", "about", "plugins", "pl", "save-all", "spark");
	/** Commands worth logging even from players who aren't op (permission plugins can give them out). */
	private static final Set<String> SENSITIVE = Set.of(
		"give", "item", "i", "gamemode", "gm", "gmc", "gms", "gma", "gmsp", "difficulty", "gamerule", "time", "weather",
		"op", "deop", "ban", "ban-ip", "pardon", "pardon-ip", "kick", "whitelist", "effect", "enchant", "xp", "experience",
		"clear", "kill", "summon", "tp", "teleport", "tphere", "attribute", "setblock", "fill", "clone", "loot", "data",
		"execute", "worldborder", "setworldspawn", "spawnpoint", "seed", "locate", "reload", "stop", "restart", "lp",
		"luckperms", "co", "coreprotect", "grim", "pvp", "pvpmanager", "mclauncher", "invsee", "vanish", "v", "fly",
		"god", "heal", "feed", "speed", "spectate", "place", "ride", "damage", "tick", "function", "schedule",
		"scoreboard", "team", "bossbar", "forceload", "save-off", "save-on", "defaultgamemode", "random", "rotate");
	/** Commands whose arguments could hold a password: shown as "/name" only, except in #critical-logs. */
	private static final Set<String> SECRET_ARGS = Set.of("login", "l", "register", "reg", "changepassword", "changepass", "rcon");
	/** Commands that take x z (two numbers) as a position. */
	private static final Set<String> FLAT_POS = Set.of("worldborder", "spreadplayers", "forceload");
	private static final Pattern COORD = Pattern.compile("^[~^]?-?\\d*(\\.\\d+)?$");
	private static final Pattern SECRET_LINE = Pattern.compile("(?i)(pass|secret|token|key|seed|rcon|ip\\b|address)[^:=]*[:=]");
	private static final Set<String> ROOT_FILES = Set.of(
		"server.properties", "bukkit.yml", "spigot.yml", "commands.yml", "permissions.yml", "ops.json", "whitelist.json",
		"banned-players.json", "banned-ips.json");
	/** Config of the anti-cheat side (Grim, anti-xray in paper-world, this plugin): values would help cheaters, so admins only. */
	private static final Pattern ANTICHEAT_FILE = Pattern.compile("(?i)(grim|anti.?xray|paper-world|mclauncherguard|pvpmanager)");
	private static final Set<String> NAME_LISTS = Set.of("ops.json", "whitelist.json", "banned-players.json");
	private static final Set<String> TEXT_EXT = Set.of("yml", "yaml", "json", "properties", "toml", "conf", "txt");
	private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();

	private record Entry(String channel, String text) {}
	record FileState(String hash, String text) {}

	private final JavaPlugin plugin;
	private final HttpClient http;
	private final String url, key, secret;
	private final boolean inGame;
	private final Path root;
	private final Path dataDir;
	private final Path snapshotFile;
	private final ConcurrentLinkedQueue<Entry> queue = new ConcurrentLinkedQueue<>();
	/** Inventory when a player switched to creative, to report what they came out with. */
	private final Map<UUID, Map<Material, Integer>> creativeStart = new HashMap<>();
	private final Map<UUID, Long> creativeSince = new HashMap<>();
	private Map<String, FileState> files = Map.of();
	/** Each world's datapacks folder (datapacks can give items or change rules, like plugins). */
	private List<Path> datapackDirs = List.of();
	private BukkitTask sendTask, scanTask, beatTask;
	private volatile boolean ready;
	private volatile boolean sending;
	private volatile boolean warned;

	AuditLog(JavaPlugin plugin, HttpClient http, String url, String key, String secret, boolean inGame) {
		this.plugin = plugin;
		this.http = http;
		this.url = url == null ? "" : url.endsWith("/") ? url.substring(0, url.length() - 1) : url;
		this.key = key == null ? "" : key;
		this.secret = secret == null ? "" : secret;
		this.inGame = inGame;
		this.root = Path.of("").toAbsolutePath();
		this.dataDir = plugin.getDataFolder().toPath().toAbsolutePath();
		this.snapshotFile = dataDir.resolve("audit-snapshot.json");
	}

	private boolean online() {
		return !url.isBlank() && !secret.isBlank();
	}

	// ------------------------------------------------------------------ start / stop

	void start() {
		Bukkit.getPluginManager().registerEvents(this, plugin);
		if (!online()) plugin.getLogger().warning("Admin log: chat-bridge.secret isn't set, so logs only go to audit.log and the game chat.");

		// What changed since the last time this plugin ran (edits made in the panel while the server was off).
		String oldSnapshotHash = null;
		JsonObject old = null;
		try {
			if (Files.exists(snapshotFile)) {
				byte[] raw = Files.readAllBytes(snapshotFile);
				oldSnapshotHash = sha256(raw);
				old = JsonParser.parseString(new String(raw, StandardCharsets.UTF_8)).getAsJsonObject();
			}
		} catch (Exception e) {
			plugin.getLogger().warning("Admin log: couldn't read the last snapshot (" + e.getMessage() + ").");
		}
		Map<String, FileState> before = old == null ? null : readStates(old.getAsJsonObject("files"));
		boolean clean = old == null || (old.has("clean") && old.get("clean").getAsBoolean());
		List<Path> dirs = new ArrayList<>();
		for (var w : Bukkit.getWorlds()) dirs.add(w.getWorldFolder().toPath().toAbsolutePath().resolve("datapacks"));
		datapackDirs = dirs;
		files = scan();
		if (before == null) {
			post("Server started. Admin log is on: changes to the server show here from now on.",
				"Server started. First run of the admin log: " + files.size() + " files are now watched.");
		} else {
			List<String[]> changes = diff(before, files);
			StringBuilder pub = new StringBuilder("Server started").append(clean ? "." : " (it didn't shut down cleanly last time).");
			StringBuilder priv = new StringBuilder(pub);
			if (changes.isEmpty()) {
				pub.append(" No files changed while it was off.");
				priv.append(" No files changed while it was off.");
			} else {
				pub.append(" Changed while it was off:");
				priv.append(" Changed while it was off:");
			}
			post(pub.toString(), priv.toString());
			for (String[] c : changes) post("While off: " + c[0], "While off: " + c[1]);
		}
		writeSnapshot(false);
		final String expect = oldSnapshotHash;
		Bukkit.getScheduler().runTaskAsynchronously(plugin, () -> heartbeat(expect));

		sendTask = Bukkit.getScheduler().runTaskTimerAsynchronously(plugin, this::flush, 40L, 40L);
		scanTask = Bukkit.getScheduler().runTaskTimerAsynchronously(plugin, this::rescan, 600L, 600L);
		beatTask = Bukkit.getScheduler().runTaskTimerAsynchronously(plugin, () -> heartbeat(null), 1200L, 1200L);
		// Plugins enabling during startup are normal: only count enables/disables once the server is up.
		Bukkit.getScheduler().runTask(plugin, () -> ready = true);
	}

	/** Server shutting down (or plugin reload): last scan, mark a clean stop, send what's left right away. */
	void stop() {
		HandlerList.unregisterAll(this);
		for (BukkitTask t : new BukkitTask[] { sendTask, scanTask, beatTask }) if (t != null) t.cancel();
		for (Player p : Bukkit.getOnlinePlayers()) if (creativeStart.containsKey(p.getUniqueId())) leftCreative(p, "the server stopped");
		rescanNow();
		post("Server stopping.", "Server stopping (" + Bukkit.getOnlinePlayers().size() + " online).");
		writeSnapshot(true);
		flush();
		heartbeat(null);
	}

	// ------------------------------------------------------------------ logging

	/** One event: a line for everyone, and the detail for admins (no coordinates in it). */
	void post(String publicText, String privateText) {
		post(publicText, privateText, privateText);
	}

	/**
	 * One event at three levels. publicText: everyone (null = not public). privateText: admins, nothing that shows where
	 * anyone is. criticalText: the full detail, coordinates included (null = same as privateText).
	 */
	void post(String publicText, String privateText, String criticalText) {
		String priv = privateText != null ? privateText : publicText;
		String crit = criticalText != null ? criticalText : priv;
		appendLocal(Instant.now() + " " + crit);
		if (publicText != null) queue.add(new Entry(PUBLIC, cap(publicText)));
		queue.add(new Entry(PRIVATE, cap(priv)));
		queue.add(new Entry(CRITICAL, cap(crit)));
		if (inGame && publicText != null) {
			Component pub = Component.text("[Log] ", NamedTextColor.DARK_GRAY).append(Component.text(publicText, NamedTextColor.GRAY));
			Component op = Component.text("[Log] ", NamedTextColor.DARK_GRAY).append(Component.text(priv, NamedTextColor.GRAY));
			Runnable show = () -> {
				for (Player p : Bukkit.getOnlinePlayers()) p.sendMessage(p.isOp() ? op : pub);
			};
			if (Bukkit.isPrimaryThread()) show.run();
			else Bukkit.getScheduler().runTask(plugin, show);
		}
	}

	/** Only admins should know (#private-logs and #critical-logs, not the game chat). */
	void postPrivate(String text) {
		appendLocal(Instant.now() + " " + text);
		queue.add(new Entry(PRIVATE, cap(text)));
		queue.add(new Entry(CRITICAL, cap(text)));
	}

	private static String cap(String s) {
		s = s.replaceAll("\\s+", " ").trim();
		return s.length() > 480 ? s.substring(0, 477) + "..." : s;
	}

	private synchronized void appendLocal(String line) {
		try {
			Files.createDirectories(dataDir);
			Files.writeString(dataDir.resolve("audit.log"), line + System.lineSeparator(), StandardCharsets.UTF_8,
				StandardOpenOption.CREATE, StandardOpenOption.APPEND);
		} catch (IOException ignored) {
			// The chat copy still goes out.
		}
	}

	private void flush() {
		if (!online()) {
			queue.clear();
			return;
		}
		if (sending) return;
		sending = true;
		try {
			Entry e;
			while ((e = queue.peek()) != null) {
				JsonObject body = new JsonObject();
				body.addProperty("secret", secret);
				body.addProperty("p_channel", e.channel());
				body.addProperty("p_body", e.text());
				rpc("bridge_log", body);
				queue.poll();
			}
			warned = false;
		} catch (Exception ex) {
			if (!warned) plugin.getLogger().warning("Admin log: couldn't send to McLauncher (" + ex.getMessage() + "). Will retry.");
			warned = true;
			while (queue.size() > 500) queue.poll();
		} finally {
			sending = false;
		}
	}

	/**
	 * Tells McLauncher the plugin is alive (its watchdog complains when this stops while players are on), with the hash
	 * of the snapshot file. At startup, `expect` is the hash of the snapshot as found on disk: if the database remembers
	 * a different one, someone edited the snapshot while the server was off (to hide changes).
	 */
	private void heartbeat(String expect) {
		if (!online()) return;
		try {
			JsonObject info = new JsonObject();
			info.addProperty("snapshot", Files.exists(snapshotFile) ? sha256(Files.readAllBytes(snapshotFile)) : "");
			info.addProperty("players", Bukkit.getOnlinePlayers().size());
			JsonObject body = new JsonObject();
			body.addProperty("secret", secret);
			body.add("p_info", info);
			JsonElement prev = rpc("bridge_heartbeat", body);
			if (expect != null && prev != null && prev.isJsonObject() && prev.getAsJsonObject().has("snapshot")) {
				String last = prev.getAsJsonObject().get("snapshot").getAsString();
				if (!last.isEmpty() && !last.equals(expect)) {
					post("Warning: the admin log's saved file list was edited while the server was off (or the server crashed).",
						"Warning: audit-snapshot.json doesn't match the copy McLauncher saw last (" + last.substring(0, 12)
							+ " vs " + expect.substring(0, 12) + "). Edited while off, or the server crashed mid-save.");
				}
			}
		} catch (Exception e) {
			if (!warned) plugin.getLogger().warning("Admin log heartbeat: " + e.getMessage());
			warned = true;
		}
	}

	private JsonElement rpc(String fn, JsonObject body) throws Exception {
		HttpRequest req = HttpRequest.newBuilder(URI.create(url + "/rest/v1/rpc/" + fn))
			.timeout(Duration.ofSeconds(6))
			.header("apikey", key)
			.header("Content-Type", "application/json")
			.POST(HttpRequest.BodyPublishers.ofString(body.toString()))
			.build();
		HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
		if (res.statusCode() / 100 != 2) throw new IllegalStateException("HTTP " + res.statusCode() + " " + res.body());
		return res.body().isBlank() ? null : JsonParser.parseString(res.body());
	}

	// ------------------------------------------------------------------ commands

	@EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
	public void onPlayerCommand(PlayerCommandPreprocessEvent e) {
		String line = e.getMessage().startsWith("/") ? e.getMessage().substring(1) : e.getMessage();
		String label = label(line);
		if (HARMLESS.contains(label)) return;
		if (!e.getPlayer().isOp() && !SENSITIVE.contains(label)) return;
		command(e.getPlayer().getName() + (e.getPlayer().isOp() ? "" : " (not op)"), label, line);
	}

	@EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
	public void onConsoleCommand(ServerCommandEvent e) {
		CommandSender s = e.getSender();
		if (s instanceof BlockCommandSender) return; // command blocks: placing one is logged instead
		String label = label(e.getCommand());
		if (HARMLESS.contains(label)) return;
		String who = s instanceof ConsoleCommandSender ? "Console (server panel)" : s.getName();
		command(who, label, e.getCommand().startsWith("/") ? e.getCommand().substring(1) : e.getCommand());
	}

	@EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
	public void onRcon(RemoteServerCommandEvent e) {
		String label = label(e.getCommand());
		if (HARMLESS.contains(label)) return;
		command("RCON", label, e.getCommand());
	}

	private void command(String who, String label, String line) {
		String args = line.contains(" ") ? line.substring(line.indexOf(' ') + 1).trim() : "";
		String shown = args.isEmpty() || SECRET_ARGS.contains(label) ? "" : " " + hideCoords(label, args);
		String pub = label.equals("seed") ? who + " looked at the world seed" : who + " used /" + label + shown;
		post(pub, who + " ran /" + label + shown, who + " ran /" + line);
	}

	private static String label(String line) {
		String s = line.startsWith("/") ? line.substring(1) : line;
		int sp = s.indexOf(' ');
		String l = (sp < 0 ? s : s.substring(0, sp)).toLowerCase(Locale.ROOT);
		int colon = l.indexOf(':'); // minecraft:give -> give
		return colon >= 0 ? l.substring(colon + 1) : l;
	}

	private static final Pattern SELECTOR_POS = Pattern.compile("(?i)\\b(x|y|z|dx|dy|dz)=~?-?[\\d.]+");
	private static final Pattern LIST_POS = Pattern.compile("\\[\\s*-?[\\d.]+[dDfF]?\\s*,\\s*-?[\\d.]+[dDfF]?\\s*,\\s*-?[\\d.]+[dDfF]?\\s*]");

	/**
	 * Positions become "…", so a /tp doesn't give away where a base is: three numbers in a row (x y z), any ~ or ^
	 * position, x=/z= in selectors, [x, y, z] lists (Pos:[...]), and two numbers in a row for commands that take x z.
	 */
	static String hideCoords(String label, String args) {
		String a = SELECTOR_POS.matcher(args).replaceAll("$1=…");
		a = LIST_POS.matcher(a).replaceAll("[…]");
		String[] t = a.trim().split("\\s+");
		boolean flat = FLAT_POS.contains(label);
		List<String> out = new ArrayList<>();
		for (int i = 0; i < t.length; i++) {
			if (i + 2 < t.length && isCoord(t[i]) && isCoord(t[i + 1]) && isCoord(t[i + 2])) {
				out.add("…");
				i += 2;
			} else if (flat && i + 1 < t.length && isCoord(t[i]) && isCoord(t[i + 1])) {
				out.add("…");
				i += 1;
			} else if (t[i].startsWith("~") || t[i].startsWith("^")) out.add("…");
			else out.add(t[i]);
		}
		return String.join(" ", out).replaceAll("(… )+…", "…");
	}

	private static boolean isCoord(String t) {
		return !t.isEmpty() && COORD.matcher(t).matches() && !t.equals("-") && !t.equals(".");
	}

	// ------------------------------------------------------------------ game modes and creative items

	@EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
	public void onGameMode(PlayerGameModeChangeEvent e) {
		Player p = e.getPlayer();
		GameMode from = p.getGameMode(), to = e.getNewGameMode();
		String cause = e.getCause().name().toLowerCase(Locale.ROOT).replace('_', ' ');
		String line = p.getName() + " switched from " + mode(from) + " to " + mode(to) + " (" + cause + ") in " + p.getWorld().getName();
		post(p.getName() + " switched from " + mode(from) + " to " + mode(to), line,
			line + " at " + p.getLocation().getBlockX() + " " + p.getLocation().getBlockY() + " " + p.getLocation().getBlockZ());
		if (to == GameMode.CREATIVE && from != GameMode.CREATIVE) {
			creativeStart.put(p.getUniqueId(), count(p));
			creativeSince.put(p.getUniqueId(), System.currentTimeMillis());
		} else if (from == GameMode.CREATIVE && to != GameMode.CREATIVE) {
			// The game mode changes after this event: count next tick.
			Bukkit.getScheduler().runTask(plugin, () -> leftCreative(p, "left creative"));
		}
	}

	@EventHandler(priority = EventPriority.MONITOR)
	public void onQuit(PlayerQuitEvent e) {
		if (creativeStart.containsKey(e.getPlayer().getUniqueId())) leftCreative(e.getPlayer(), "logged out in creative");
	}

	private void leftCreative(Player p, String how) {
		Map<Material, Integer> start = creativeStart.remove(p.getUniqueId());
		Long since = creativeSince.remove(p.getUniqueId());
		if (start == null) return;
		Map<Material, Integer> now = count(p);
		List<String> gained = new ArrayList<>();
		for (Map.Entry<Material, Integer> en : now.entrySet()) {
			int d = en.getValue() - start.getOrDefault(en.getKey(), 0);
			if (d > 0) gained.add(d + " " + en.getKey().getKey().getKey().replace('_', ' '));
		}
		long minutes = since == null ? 0 : (System.currentTimeMillis() - since) / 60000;
		String what = gained.isEmpty() ? "with no new items" : "with new items: " + String.join(", ", gained);
		post(p.getName() + " " + how + " after " + minutes + " min, " + what,
			p.getName() + " " + how + " after " + minutes + " min, " + what + ". (Items put in chests while in creative aren't counted.)");
	}

	private static Map<Material, Integer> count(Player p) {
		Map<Material, Integer> out = new TreeMap<>();
		for (ItemStack it : p.getInventory().getContents()) {
			if (it == null || it.getType().isAir()) continue;
			out.merge(it.getType(), it.getAmount(), Integer::sum);
		}
		return out;
	}

	private static String mode(GameMode m) {
		return m.name().toLowerCase(Locale.ROOT);
	}

	@EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
	public void onPlace(BlockPlaceEvent e) {
		Material m = e.getBlockPlaced().getType();
		if (m == Material.COMMAND_BLOCK || m == Material.CHAIN_COMMAND_BLOCK || m == Material.REPEATING_COMMAND_BLOCK
			|| m == Material.STRUCTURE_BLOCK || m == Material.JIGSAW) {
			var l = e.getBlockPlaced().getLocation();
			String what = e.getPlayer().getName() + " placed a " + m.getKey().getKey().replace('_', ' ');
			post(what, what + " in " + l.getWorld().getName(),
				what + " in " + l.getWorld().getName() + " at " + l.getBlockX() + " " + l.getBlockY() + " " + l.getBlockZ());
		}
	}

	// ------------------------------------------------------------------ plugins turned on/off while running

	@EventHandler(priority = EventPriority.MONITOR)
	public void onPluginEnable(PluginEnableEvent e) {
		if (ready && !Bukkit.isStopping()) post("Plugin turned on: " + e.getPlugin().getName(), "Plugin turned on while running: " + e.getPlugin().getName() + " " + e.getPlugin().getPluginMeta().getVersion());
	}

	@EventHandler(priority = EventPriority.MONITOR)
	public void onPluginDisable(PluginDisableEvent e) {
		if (ready && !Bukkit.isStopping() && e.getPlugin() != plugin)
			post("Plugin turned off: " + e.getPlugin().getName(), "Plugin turned off while running: " + e.getPlugin().getName());
	}

	// ------------------------------------------------------------------ files

	private void rescan() {
		try {
			rescanNow();
		} catch (Exception e) {
			plugin.getLogger().warning("Admin log scan: " + e.getMessage());
		}
	}

	private synchronized void rescanNow() {
		Map<String, FileState> now = scan();
		List<String[]> changes = diff(files, now);
		if (changes.isEmpty()) return;
		files = now;
		for (String[] c : changes) post(c[0], c[1]);
		writeSnapshot(false);
		Bukkit.getScheduler().runTaskAsynchronously(plugin, () -> heartbeat(null));
	}

	/** Config files, ban/op lists and plugin jars, by path relative to the server folder. */
	private Map<String, FileState> scan() {
		Map<String, FileState> out = new TreeMap<>();
		for (String f : ROOT_FILES) add(out, root.resolve(f), true);
		// The server jar(s) next to server.properties: a swapped Paper build could hide anything.
		try (var s = Files.list(root)) {
			s.filter(p -> Files.isRegularFile(p) && p.getFileName().toString().toLowerCase(Locale.ROOT).endsWith(".jar")).forEach(p -> add(out, p, false));
		} catch (IOException ignored) { /* skip */ }
		// How the server was started (a -javaagent here would run code before any plugin).
		String args = String.join("\n", java.lang.management.ManagementFactory.getRuntimeMXBean().getInputArguments());
		out.put("(server start flags)", new FileState(sha256(args.getBytes(StandardCharsets.UTF_8)), args));
		for (Path dir : datapackDirs) {
			try (var s = Files.list(dir)) {
				for (Path pack : s.toList()) {
					String rel = root.relativize(pack.toAbsolutePath()).toString().replace('\\', '/');
					if (Files.isRegularFile(pack)) add(out, pack, false);
					else if (Files.isDirectory(pack)) out.put(rel + "/", new FileState(treeHash(pack), null));
				}
			} catch (IOException ignored) { /* no datapacks folder */ }
		}
		try (var s = Files.list(root.resolve("config"))) {
			s.filter(p -> p.toString().endsWith(".yml")).forEach(p -> add(out, p, true));
		} catch (IOException ignored) { /* no config folder */ }
		Path plugins = root.resolve("plugins");
		try (var s = Files.list(plugins)) {
			for (Path p : s.toList()) {
				String name = p.getFileName().toString();
				if (Files.isRegularFile(p) && name.toLowerCase(Locale.ROOT).endsWith(".jar")) add(out, p, false);
				else if (Files.isDirectory(p)) {
					boolean ours = p.toAbsolutePath().equals(dataDir);
					try (var inner = Files.list(p)) {
						for (Path f : inner.toList()) {
							String fn = f.getFileName().toString();
							String ext = fn.contains(".") ? fn.substring(fn.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT) : "";
							if (!Files.isRegularFile(f) || !TEXT_EXT.contains(ext)) continue;
							if (ours && !fn.equals("config.yml")) continue; // our own data files change all the time
							add(out, f, true);
						}
					} catch (IOException ignored) { /* skip */ }
				}
			}
		} catch (IOException ignored) { /* no plugins folder? */ }
		return out;
	}

	/** One hash for a whole folder (file names and contents). */
	private static String treeHash(Path dir) {
		try (var walk = Files.walk(dir)) {
			MessageDigest md = MessageDigest.getInstance("SHA-256");
			for (Path f : walk.filter(Files::isRegularFile).sorted().limit(5000).toList()) {
				md.update(dir.relativize(f).toString().replace('\\', '/').getBytes(StandardCharsets.UTF_8));
				md.update(Files.readAllBytes(f));
			}
			return HexFormat.of().formatHex(md.digest());
		} catch (Exception e) {
			return "unreadable";
		}
	}

	private void add(Map<String, FileState> out, Path p, boolean text) {
		try {
			if (!Files.isRegularFile(p) || Files.size(p) > 2_000_000) return;
			byte[] raw = Files.readAllBytes(p);
			String rel = root.relativize(p.toAbsolutePath()).toString().replace('\\', '/');
			out.put(rel, new FileState(sha256(raw), text && raw.length <= 256_000 ? new String(raw, StandardCharsets.UTF_8) : null));
		} catch (IOException ignored) { /* locked or gone */ }
	}

	/** Each change as {public text, private text}. */
	static List<String[]> diff(Map<String, FileState> before, Map<String, FileState> after) {
		List<String[]> out = new ArrayList<>();
		// Plugin jars: one line for all added/removed.
		List<String> added = new ArrayList<>(), removed = new ArrayList<>(), replaced = new ArrayList<>();
		Set<String> all = new LinkedHashSet<>(before.keySet());
		all.addAll(after.keySet());
		for (String path : all) {
			FileState a = before.get(path), b = after.get(path);
			if (a != null && b != null && a.hash().equals(b.hash())) continue;
			if (path.startsWith("plugins/") && path.endsWith(".jar") && path.indexOf('/', 8) < 0) {
				String jar = path.substring(8);
				if (a == null) added.add(jar);
				else if (b == null) removed.add(jar);
				else replaced.add(jar);
				continue;
			}
			if (a == null) {
				out.add(new String[] { "New file: " + path + (ANTICHEAT_FILE.matcher(path).find() ? "" : preview(b.text())), "New file: " + path + preview(b.text()) });
			} else if (b == null) {
				out.add(new String[] { "File deleted: " + path, "File deleted: " + path });
			} else {
				out.add(changed(path, a.text(), b.text()));
			}
		}
		if (!added.isEmpty() || !removed.isEmpty() || !replaced.isEmpty()) {
			StringBuilder s = new StringBuilder("Plugins changed:");
			if (!added.isEmpty()) s.append(" added ").append(String.join(", ", added)).append('.');
			if (!removed.isEmpty()) s.append(" removed ").append(String.join(", ", removed)).append('.');
			if (!replaced.isEmpty()) s.append(" replaced ").append(String.join(", ", replaced)).append('.');
			out.add(0, new String[] { s.toString(), s.toString() });
		}
		return out;
	}

	private static String[] changed(String path, String oldText, String newText) {
		if (oldText == null || newText == null) return new String[] { "File changed: " + path, "File changed: " + path };
		String name = path.contains("/") ? path.substring(path.lastIndexOf('/') + 1) : path;
		if (NAME_LISTS.contains(path)) {
			Set<String> a = names(oldText), b = names(newText);
			Set<String> plus = new LinkedHashSet<>(b), minus = new LinkedHashSet<>(a);
			plus.removeAll(a);
			minus.removeAll(b);
			String what = switch (name) { case "ops.json" -> "Operators"; case "whitelist.json" -> "Whitelist"; default -> "Ban list"; };
			String s = what + " changed:" + (plus.isEmpty() ? "" : " added " + String.join(", ", plus) + ".")
				+ (minus.isEmpty() ? "" : " removed " + String.join(", ", minus) + ".");
			if (plus.isEmpty() && minus.isEmpty()) s = what + " file changed (" + path + ")";
			return new String[] { s, s };
		}
		List<String> oldLines = lines(oldText), newLines = lines(newText);
		List<String> gone = new ArrayList<>(oldLines), came = new ArrayList<>(newLines);
		for (String l : newLines) gone.remove(l);
		for (String l : oldLines) came.remove(l);
		List<String> shown = new ArrayList<>();
		for (String l : came) shown.add(mask(l));
		List<String> was = new ArrayList<>();
		for (String l : gone) was.add(mask(l));
		if (ANTICHEAT_FILE.matcher(path).find()) {
			String pub = "Anti-cheat setting changed in " + path + " (" + Math.max(1, shown.size() + was.size()) + " line(s); the values are for admins only)";
			String priv = "Changed " + path + ". Now: " + (shown.isEmpty() ? "-" : String.join(" | ", shown.subList(0, Math.min(10, shown.size()))))
				+ ". Was: " + (was.isEmpty() ? "-" : String.join(" | ", was.subList(0, Math.min(10, was.size()))));
			return new String[] { pub, priv };
		}
		String pub = "Setting changed in " + path + (shown.isEmpty() ? " (lines removed)" : ": " + String.join(" | ", shown.subList(0, Math.min(3, shown.size()))))
			+ (shown.size() > 3 ? " (+" + (shown.size() - 3) + " more)" : "");
		String priv = "Changed " + path + ". Now: " + (shown.isEmpty() ? "-" : String.join(" | ", shown.subList(0, Math.min(10, shown.size()))))
			+ ". Was: " + (was.isEmpty() ? "-" : String.join(" | ", was.subList(0, Math.min(10, was.size()))));
		return new String[] { pub, priv };
	}

	private static String preview(String text) {
		if (text == null) return "";
		List<String> l = lines(text);
		List<String> shown = new ArrayList<>();
		for (String s : l.subList(0, Math.min(5, l.size()))) shown.add(mask(s));
		return shown.isEmpty() ? "" : " (" + String.join(" | ", shown) + (l.size() > 5 ? " ..." : "") + ")";
	}

	/** Meaningful lines: no blanks or comments, trimmed. */
	private static List<String> lines(String text) {
		List<String> out = new ArrayList<>();
		for (String l : text.split("\\R")) {
			String t = l.strip();
			if (t.isEmpty() || t.startsWith("#")) continue;
			out.add(t.length() > 90 ? t.substring(0, 87) + "..." : t);
		}
		return out;
	}

	/** Never print passwords, secrets, keys, the seed or IP addresses. */
	static String mask(String line) {
		var m = SECRET_LINE.matcher(line);
		if (m.find()) return line.substring(0, m.end()) + " •••";
		return line;
	}

	private static Set<String> names(String json) {
		Set<String> out = new LinkedHashSet<>();
		try {
			for (JsonElement e : JsonParser.parseString(json).getAsJsonArray()) {
				if (e.isJsonObject() && e.getAsJsonObject().has("name")) out.add(e.getAsJsonObject().get("name").getAsString());
				else if (e.isJsonObject() && e.getAsJsonObject().has("ip")) out.add("an IP address");
			}
		} catch (RuntimeException ignored) { /* not a list */ }
		return out;
	}

	// ------------------------------------------------------------------ snapshot on disk

	private synchronized void writeSnapshot(boolean clean) {
		JsonObject o = new JsonObject();
		o.addProperty("clean", clean);
		o.addProperty("at", Instant.now().getEpochSecond());
		JsonObject f = new JsonObject();
		for (Map.Entry<String, FileState> e : files.entrySet()) {
			JsonObject s = new JsonObject();
			s.addProperty("hash", e.getValue().hash());
			if (e.getValue().text() != null) s.addProperty("text", e.getValue().text());
			f.add(e.getKey(), s);
		}
		o.add("files", f);
		try {
			Files.createDirectories(dataDir);
			Files.writeString(snapshotFile, GSON.toJson(o), StandardCharsets.UTF_8);
		} catch (IOException e) {
			plugin.getLogger().warning("Admin log: couldn't save the snapshot (" + e.getMessage() + ").");
		}
	}

	private static Map<String, FileState> readStates(JsonObject f) {
		Map<String, FileState> out = new LinkedHashMap<>();
		if (f == null) return out;
		for (Map.Entry<String, JsonElement> e : f.entrySet()) {
			JsonObject s = e.getValue().getAsJsonObject();
			out.put(e.getKey(), new FileState(s.get("hash").getAsString(), s.has("text") ? s.get("text").getAsString() : null));
		}
		return out;
	}

	static String sha256(byte[] data) {
		try {
			return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data));
		} catch (Exception e) {
			throw new IllegalStateException(e);
		}
	}

	/** For tests: build a state from text. */
	static Map<String, FileState> states(Map<String, String> texts) {
		Map<String, FileState> out = new TreeMap<>();
		texts.forEach((k, v) -> out.put(k, new FileState(sha256(v.getBytes(StandardCharsets.UTF_8)), k.endsWith(".jar") ? null : v)));
		return out;
	}

	static String hideCoordsForTest(String args) {
		return hideCoords("tp", args);
	}
}
