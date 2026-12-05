package com.mcauto.mclauncher.guard;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.reflect.TypeToken;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.format.NamedTextColor;
import org.bukkit.Bukkit;
import org.bukkit.OfflinePlayer;
import org.bukkit.Statistic;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.HandlerList;
import org.bukkit.event.Listener;
import org.bukkit.event.inventory.InventoryClickEvent;
import org.bukkit.event.inventory.InventoryDragEvent;
import org.bukkit.inventory.Inventory;
import org.bukkit.inventory.InventoryHolder;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.PlayerInventory;
import org.bukkit.plugin.java.JavaPlugin;
import org.jetbrains.annotations.NotNull;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.function.Function;
import java.util.function.Predicate;

/**
 * Private stats. Nobody sees anything until its owner allows it: per person, what they may see (stats, inventory,
 * armor, ender chest). Managed from the eye in the companion mod's inventory screen. The server decides everything
 * here, so a changed mod can't read what it wasn't given. Inventories show in a read-only copy (nothing can be taken).
 */
final class Shares implements Listener {
	static final List<String> PARTS = List.of("stats", "inventory", "armor", "ender");
	private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();

	private final JavaPlugin plugin;
	private final Store store;
	private final Predicate<Player> verified;
	/** Owner's team name (or null), to list teammates first. */
	private final Function<String, String> teamOf;
	private final Path file;
	/** owner uuid → (viewer uuid → parts). Clean uuids (no dashes). */
	private Map<String, Map<String, List<String>>> shares = new TreeMap<>();

	Shares(JavaPlugin plugin, Store store, Predicate<Player> verified, Function<String, String> teamOf) {
		this.plugin = plugin;
		this.store = store;
		this.verified = verified;
		this.teamOf = teamOf;
		this.file = plugin.getDataFolder().toPath().resolve("shares.json");
	}

	void start() {
		try {
			if (Files.exists(file)) {
				Map<String, Map<String, List<String>>> loaded = GSON.fromJson(Files.readString(file),
					new TypeToken<TreeMap<String, Map<String, List<String>>>>() {}.getType());
				if (loaded != null) shares = loaded;
			}
		} catch (Exception e) {
			plugin.getLogger().warning("Couldn't read shares.json (" + e.getMessage() + "). Starting with nothing shared.");
		}
		Bukkit.getPluginManager().registerEvents(this, plugin);
	}

	void stop() { HandlerList.unregisterAll(this); }

	private void save() {
		try {
			Path tmp = file.resolveSibling("shares.json.tmp");
			Files.writeString(tmp, GSON.toJson(shares), StandardCharsets.UTF_8);
			Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
		} catch (IOException e) {
			plugin.getLogger().warning("Couldn't save shares.json: " + e.getMessage());
		}
	}

	private static String id(Player p) { return Store.clean(p.getUniqueId().toString()); }

	private static UUID uuid(String clean) {
		return UUID.fromString(clean.replaceFirst("(\\w{8})(\\w{4})(\\w{4})(\\w{4})(\\w{12})", "$1-$2-$3-$4-$5"));
	}

	private String nameOf(String clean) {
		Store.PlayerData d = store.find(clean);
		if (d != null && d.name != null) return d.name;
		OfflinePlayer op = Bukkit.getOfflinePlayer(uuid(clean));
		return op.getName() == null ? clean.substring(0, 8) : op.getName();
	}

	private List<String> parts(String owner, String viewer) {
		Map<String, List<String>> m = shares.get(owner);
		List<String> p = m == null ? null : m.get(viewer);
		return p == null ? List.of() : p;
	}

	int count(Player owner) {
		Map<String, List<String>> m = shares.get(id(owner));
		return m == null ? 0 : m.size();
	}

	/** After the McLauncher check: the number next to the eye. */
	void sendCount(Player p) {
		JsonObject o = new JsonObject();
		o.addProperty("shareCount", count(p));
		Info.send(plugin, p, o);
	}

	// ------------------------------------------------------------------ requests from the companion mod

	void handle(Player p, String json) {
		if (!verified.test(p)) return;
		JsonObject req;
		try { req = JsonParser.parseString(json).getAsJsonObject(); } catch (RuntimeException e) { return; }
		String op = req.has("op") ? req.get("op").getAsString() : "";
		switch (op) {
			case "get" -> sendState(p);
			case "set" -> set(p, str(req, "viewer"), req.has("parts") && req.get("parts").isJsonArray() ? req.getAsJsonArray("parts") : new JsonArray());
			case "view" -> view(p, str(req, "owner"));
			case "open" -> open(p, str(req, "owner"), str(req, "what"));
			default -> { }
		}
	}

	private static String str(JsonObject o, String k) {
		return o.has(k) && o.get(k).isJsonPrimitive() ? Store.clean(o.get(k).getAsString()) : "";
	}

	private void sendState(Player p) {
		String me = id(p);
		JsonObject s = new JsonObject();
		JsonArray viewers = new JsonArray();
		for (Map.Entry<String, List<String>> e : shares.getOrDefault(me, Map.of()).entrySet()) {
			viewers.add(row(e.getKey(), e.getValue()));
		}
		JsonArray shared = new JsonArray();
		for (Map.Entry<String, Map<String, List<String>>> e : shares.entrySet()) {
			List<String> mine = e.getValue().get(me);
			if (mine == null || mine.isEmpty()) continue;
			JsonObject r = row(e.getKey(), mine);
			Player o = Bukkit.getPlayer(uuid(e.getKey()));
			r.addProperty("online", o != null && verified.test(o));
			shared.add(r);
		}
		// Everyone who has played with McLauncher, teammates first, for the "share with..." list.
		String myTeam = teamOf.apply(me);
		Map<String, JsonObject> players = new LinkedHashMap<>();
		List<Store.PlayerData> known = new ArrayList<>(store.all());
		known.sort((a, b) -> String.valueOf(a.name).compareToIgnoreCase(String.valueOf(b.name)));
		for (Store.PlayerData d : known) {
			if (d.uuid == null || d.uuid.equals(me) || d.name == null) continue;
			JsonObject r = new JsonObject();
			r.addProperty("uuid", d.uuid);
			r.addProperty("name", d.name);
			r.addProperty("teammate", myTeam != null && myTeam.equals(teamOf.apply(d.uuid)));
			players.put(d.uuid, r);
		}
		JsonArray list = new JsonArray();
		players.values().stream().filter(r -> r.get("teammate").getAsBoolean()).forEach(list::add);
		players.values().stream().filter(r -> !r.get("teammate").getAsBoolean()).forEach(list::add);
		s.add("viewers", viewers);
		s.add("shared", shared);
		s.add("players", list);
		s.addProperty("count", viewers.size());
		JsonObject msg = Info.of("share", s);
		msg.addProperty("shareCount", viewers.size());
		Info.send(plugin, p, msg);
	}

	private JsonObject row(String uuid, List<String> parts) {
		JsonObject r = new JsonObject();
		r.addProperty("uuid", uuid);
		r.addProperty("name", nameOf(uuid));
		JsonArray a = new JsonArray();
		parts.forEach(a::add);
		r.add("parts", a);
		return r;
	}

	private void set(Player p, String viewer, JsonArray parts) {
		String me = id(p);
		if (viewer.length() != 32 || viewer.equals(me) || store.find(viewer) == null) return;
		List<String> next = new ArrayList<>();
		for (JsonElement e : parts) {
			String part = e.getAsString();
			if (PARTS.contains(part) && !next.contains(part)) next.add(part);
		}
		Map<String, List<String>> mine = shares.computeIfAbsent(me, k -> new TreeMap<>());
		boolean wasNew = !mine.containsKey(viewer);
		if (next.isEmpty()) mine.remove(viewer);
		else mine.put(viewer, next);
		if (mine.isEmpty()) shares.remove(me);
		save();
		sendState(p);
		Player v = Bukkit.getPlayer(uuid(viewer));
		if (v != null && verified.test(v) && wasNew && !next.isEmpty()) {
			v.sendMessage(Component.text(p.getName() + " shared their stats with you. Open your inventory and click the eye to see them.", NamedTextColor.GRAY));
		}
	}

	private void view(Player p, String owner) {
		List<String> allowed = parts(owner, id(p));
		JsonObject v = new JsonObject();
		v.addProperty("owner", owner);
		v.addProperty("name", nameOf(owner));
		JsonArray a = new JsonArray();
		allowed.forEach(a::add);
		v.add("parts", a);
		Player o = Bukkit.getPlayer(uuid(owner));
		v.addProperty("online", o != null && verified.test(o));
		if (allowed.contains("stats")) v.add("stats", stats(o != null ? o : Bukkit.getOfflinePlayer(uuid(owner))));
		Info.send(plugin, p, Info.of("view", v));
	}

	private static JsonObject stats(OfflinePlayer op) {
		JsonObject s = new JsonObject();
		try {
			s.addProperty("playHours", op.getStatistic(Statistic.PLAY_ONE_MINUTE) / 72000.0);
			s.addProperty("deaths", op.getStatistic(Statistic.DEATHS));
			s.addProperty("mobKills", op.getStatistic(Statistic.MOB_KILLS));
			s.addProperty("playerKills", op.getStatistic(Statistic.PLAYER_KILLS));
			s.addProperty("damageDealt", op.getStatistic(Statistic.DAMAGE_DEALT) / 20.0);
			s.addProperty("damageTaken", op.getStatistic(Statistic.DAMAGE_TAKEN) / 20.0);
			s.addProperty("walkedKm", (op.getStatistic(Statistic.WALK_ONE_CM) + op.getStatistic(Statistic.SPRINT_ONE_CM)) / 100000.0);
			s.addProperty("sinceDeathHours", op.getStatistic(Statistic.TIME_SINCE_DEATH) / 72000.0);
		} catch (RuntimeException e) {
			s.addProperty("missing", true);
		}
		return s;
	}

	// ------------------------------------------------------------------ read-only inventory views

	/** Marks our read-only copies. */
	static final class View implements InventoryHolder {
		Inventory inv;
		@Override public @NotNull Inventory getInventory() { return inv; }
	}

	private void open(Player p, String owner, String what) {
		List<String> allowed = parts(owner, id(p));
		Player o = Bukkit.getPlayer(uuid(owner));
		if (o == null || !verified.test(o)) {
			p.sendMessage(Component.text(nameOf(owner) + " isn't on the server right now.", NamedTextColor.GRAY));
			return;
		}
		View holder = new View();
		if (what.equals("ender")) {
			if (!allowed.contains("ender")) return;
			holder.inv = Bukkit.createInventory(holder, 27, Component.text(o.getName() + "'s ender chest"));
			holder.inv.setContents(copy(o.getEnderChest().getContents()));
		} else {
			boolean inv = allowed.contains("inventory"), armor = allowed.contains("armor");
			if (!inv && !armor) return;
			PlayerInventory src = o.getInventory();
			if (inv) {
				holder.inv = Bukkit.createInventory(holder, armor ? 54 : 36, Component.text(o.getName() + "'s inventory"));
				ItemStack[] main = src.getStorageContents();
				// Main rows first, hotbar last, like the player sees it.
				for (int i = 9; i < 36 && i < main.length; i++) holder.inv.setItem(i - 9, clone(main[i]));
				for (int i = 0; i < 9 && i < main.length; i++) holder.inv.setItem(27 + i, clone(main[i]));
				if (armor) putArmor(holder.inv, 45, src);
			} else {
				holder.inv = Bukkit.createInventory(holder, 9, Component.text(o.getName() + "'s armor"));
				putArmor(holder.inv, 0, src);
			}
		}
		p.openInventory(holder.inv);
	}

	private static void putArmor(Inventory inv, int at, PlayerInventory src) {
		ItemStack[] armor = src.getArmorContents(); // boots, leggings, chestplate, helmet
		for (int i = 0; i < 4 && i < armor.length; i++) inv.setItem(at + i, clone(armor[3 - i]));
		inv.setItem(at + 5, clone(src.getItemInOffHand()));
	}

	private static ItemStack[] copy(ItemStack[] items) {
		ItemStack[] out = new ItemStack[items.length];
		for (int i = 0; i < items.length; i++) out[i] = clone(items[i]);
		return out;
	}

	private static ItemStack clone(ItemStack s) { return s == null ? null : s.clone(); }

	@EventHandler(ignoreCancelled = true)
	public void onClick(InventoryClickEvent e) {
		if (e.getView().getTopInventory().getHolder(false) instanceof View) e.setCancelled(true);
	}

	@EventHandler(ignoreCancelled = true)
	public void onDrag(InventoryDragEvent e) {
		if (e.getView().getTopInventory().getHolder(false) instanceof View) e.setCancelled(true);
	}

	/** For /mclauncher status. */
	String summary() {
		int n = 0;
		for (Map<String, List<String>> m : shares.values()) n += m.size();
		return "Stats shares: " + n + " (from " + shares.size() + " player(s))";
	}
}
