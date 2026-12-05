package com.mcauto.mclauncher.guard;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import io.papermc.paper.event.player.AsyncChatEvent;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.format.NamedTextColor;
import net.kyori.adventure.text.serializer.plain.PlainTextComponentSerializer;
import org.bukkit.Bukkit;
import org.bukkit.attribute.Attribute;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.HandlerList;
import org.bukkit.event.Listener;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.scheduler.BukkitTask;
import org.bukkit.scoreboard.Scoreboard;
import org.bukkit.scoreboard.Team;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Consumer;
import java.util.function.Predicate;

/**
 * McLauncher teams (made in McLauncher's Teams tab, kept in Supabase) on this server:
 * the team's color and [Name] in the tab list, chat and above heads (a scoreboard team, friendly fire on),
 * /tc for team chat (linked both ways with the team's chat in McLauncher), and the team HUD in the companion mod
 * (teammates' health and who is online; never positions).
 */
final class Teams implements Listener {
	record Member(String uuid, String name) {}
	record T(String id, String name, NamedTextColor color, List<Member> members) {
		String board() { return "mcl_t_" + id.replace("-", "").substring(0, 10); }
	}

	private static final String PREFIX = "mcl_t_";
	private final JavaPlugin plugin;
	private final Supa supa;
	private final Predicate<Player> verified;
	private final Consumer<Player> renamed;
	private volatile Map<String, T> byPlayer = Map.of();
	private volatile List<T> all = List.of();
	/** Players who turned on /tc: everything they type goes to their team. */
	private final Set<UUID> teamMode = ConcurrentHashMap.newKeySet();
	/** Last team HUD sent to each player, so only changes go out. */
	private final Map<UUID, String> lastHud = new HashMap<>();
	private final List<BukkitTask> tasks = new ArrayList<>();
	private volatile long after = -1;
	private volatile boolean polling;
	private volatile boolean warned;

	Teams(JavaPlugin plugin, Supa supa, Predicate<Player> verified, Consumer<Player> renamed) {
		this.plugin = plugin;
		this.supa = supa;
		this.verified = verified;
		this.renamed = renamed;
	}

	void start() {
		Bukkit.getPluginManager().registerEvents(this, plugin);
		if (supa.ready()) {
			tasks.add(Bukkit.getScheduler().runTaskTimerAsynchronously(plugin, this::sync, 20L, 600L));
			tasks.add(Bukkit.getScheduler().runTaskTimerAsynchronously(plugin, this::poll, 60L, 40L));
		}
		tasks.add(Bukkit.getScheduler().runTaskTimer(plugin, this::hud, 40L, 20L));
	}

	void stop() {
		HandlerList.unregisterAll(this);
		tasks.forEach(BukkitTask::cancel);
		tasks.clear();
	}

	/** Ask for the team list again soon (a player just joined). */
	void syncSoon() {
		if (supa.ready()) Bukkit.getScheduler().runTaskLaterAsynchronously(plugin, this::sync, 20L);
	}

	// ------------------------------------------------------------------ team list

	private void sync() {
		try {
			JsonElement res = supa.rpc("bridge_teams", new JsonObject());
			List<T> list = new ArrayList<>();
			if (res.isJsonArray()) for (JsonElement e : res.getAsJsonArray()) {
				JsonObject o = e.getAsJsonObject();
				NamedTextColor color = NamedTextColor.NAMES.value(o.get("color").getAsString());
				List<Member> members = new ArrayList<>();
				for (JsonElement m : o.getAsJsonArray("members")) {
					JsonObject mo = m.getAsJsonObject();
					members.add(new Member(Store.clean(mo.get("uuid").getAsString()), mo.get("name").getAsString()));
				}
				list.add(new T(o.get("id").getAsString(), o.get("name").getAsString(), color == null ? NamedTextColor.WHITE : color, members));
			}
			Bukkit.getScheduler().runTask(plugin, () -> apply(list));
			warned = false;
		} catch (Exception e) {
			if (!warned) plugin.getLogger().warning("McLauncher teams: " + e.getMessage());
			warned = true;
		}
	}

	/** Main thread: new team list. Scoreboard teams follow it; players whose team changed get their name redone. */
	private void apply(List<T> list) {
		Map<String, T> before = byPlayer;
		Map<String, T> next = new HashMap<>();
		for (T t : list) for (Member m : t.members()) next.put(m.uuid(), t);
		all = List.copyOf(list);
		byPlayer = Map.copyOf(next);

		Scoreboard sb = Bukkit.getScoreboardManager().getMainScoreboard();
		Set<String> keep = new HashSet<>();
		for (T t : list) {
			keep.add(t.board());
			Team st = sb.getTeam(t.board());
			if (st == null) st = sb.registerNewTeam(t.board());
			st.color(t.color());
			st.setAllowFriendlyFire(true);
			st.prefix(Component.text("[" + t.name() + "] ", t.color()));
			Set<String> names = new HashSet<>();
			for (Member m : t.members()) names.add(m.name());
			for (String entry : new HashSet<>(st.getEntries())) if (!names.contains(entry)) st.removeEntry(entry);
			for (String n : names) if (!st.hasEntry(n)) st.addEntry(n);
		}
		for (Team st : new HashSet<>(sb.getTeams())) if (st.getName().startsWith(PREFIX) && !keep.contains(st.getName())) st.unregister();

		for (Player p : Bukkit.getOnlinePlayers()) {
			String u = Store.clean(p.getUniqueId().toString());
			T a = before.get(u), b = next.get(u);
			boolean same = a == null ? b == null : b != null && a.id().equals(b.id()) && a.name().equals(b.name()) && a.color() == b.color();
			if (!same) {
				renamed.accept(p);
				if (b == null) teamMode.remove(p.getUniqueId());
			}
		}
	}

	T teamOf(Player p) { return byPlayer.get(Store.clean(p.getUniqueId().toString())); }

	/** Team id of a player (clean uuid), or null. */
	String teamIdOf(String cleanUuid) {
		T t = byPlayer.get(cleanUuid);
		return t == null ? null : t.id();
	}

	/** "[Team] " in the team's color, or null without a team. */
	Component tag(Player p) {
		T t = teamOf(p);
		return t == null ? null : Component.text("[" + t.name() + "] ", t.color());
	}

	/** Players on this server who are in the same team (not counting p). */
	List<Player> teammatesOnline(Player p) {
		T t = teamOf(p);
		List<Player> out = new ArrayList<>();
		if (t == null) return out;
		for (Member m : t.members()) {
			if (m.uuid().equals(Store.clean(p.getUniqueId().toString()))) continue;
			Player o = online(m.uuid());
			if (o != null && verified.test(o)) out.add(o);
		}
		return out;
	}

	// ------------------------------------------------------------------ /tc

	/** /tc [message]: with a message, send it to the team; without, switch team mode on or off. */
	boolean command(Player p, String[] args) {
		T t = teamOf(p);
		if (t == null) {
			p.sendMessage(Component.text("You aren't in a team. Make or join one in McLauncher's Teams tab.", NamedTextColor.GRAY));
			teamMode.remove(p.getUniqueId());
			return true;
		}
		if (args.length == 0) {
			boolean on = teamMode.add(p.getUniqueId());
			if (!on) teamMode.remove(p.getUniqueId());
			p.sendMessage(Component.text(on ? "Team chat on: what you type goes to " + t.name() + ". /tc again to turn it off."
				: "Team chat off: back to everyone.", t.color()));
			return true;
		}
		sendToTeam(p, String.join(" ", args));
		return true;
	}

	@EventHandler(priority = EventPriority.LOW, ignoreCancelled = true)
	public void onChat(AsyncChatEvent event) {
		Player p = event.getPlayer();
		if (!teamMode.contains(p.getUniqueId())) return;
		event.setCancelled(true);
		String text = PlainTextComponentSerializer.plainText().serialize(event.message()).trim();
		if (!text.isEmpty()) Bukkit.getScheduler().runTask(plugin, () -> sendToTeam(p, text));
	}

	private void sendToTeam(Player p, String text) {
		T t = teamOf(p);
		if (t == null) return;
		String body = text.length() > 500 ? text.substring(0, 500) : text;
		Component line = Component.text("[" + t.name() + "] ", t.color())
			.append(Component.text(p.getName(), NamedTextColor.WHITE))
			.append(Component.text(": " + body, NamedTextColor.GRAY));
		p.sendMessage(line);
		for (Player o : teammatesOnline(p)) o.sendMessage(line);
		plugin.getLogger().info("[Team " + t.name() + "] " + p.getName() + ": " + body);
		if (!supa.ready()) return;
		JsonObject req = new JsonObject();
		req.addProperty("mc_uuid", p.getUniqueId().toString());
		req.addProperty("body", body);
		Bukkit.getScheduler().runTaskAsynchronously(plugin, () -> {
			try { supa.rpc("bridge_team_post", req); } catch (Exception e) { plugin.getLogger().warning("McLauncher team chat: " + e.getMessage()); }
		});
	}

	/** Team chat written in McLauncher, to the teammates who are in the game. */
	private void poll() {
		if (polling) return;
		polling = true;
		try {
			JsonObject req = new JsonObject();
			req.addProperty("after_id", after);
			JsonArray rows = supa.rpc("bridge_team_poll", req).getAsJsonArray();
			if (after < 0) {
				after = rows.isEmpty() ? 0 : rows.get(0).getAsJsonObject().get("id").getAsLong();
				return;
			}
			for (JsonElement e : rows) {
				JsonObject m = e.getAsJsonObject();
				after = Math.max(after, m.get("id").getAsLong());
				String team = m.get("team").getAsString();
				String who = m.get("author_name").getAsString(), body = m.get("body").getAsString();
				Bukkit.getScheduler().runTask(plugin, () -> {
					T t = null;
					for (T x : all) if (x.id().equals(team)) t = x;
					if (t == null) return;
					Component line = Component.text("[" + t.name() + "] ", t.color())
						.append(Component.text("[McLauncher] ", NamedTextColor.GOLD))
						.append(Component.text(who, NamedTextColor.WHITE))
						.append(Component.text(": " + body, NamedTextColor.GRAY));
					for (Member mem : t.members()) {
						Player o = online(mem.uuid());
						if (o != null && verified.test(o)) o.sendMessage(line);
					}
				});
			}
		} catch (Exception e) {
			if (!warned) plugin.getLogger().warning("McLauncher team chat: " + e.getMessage());
			warned = true;
		} finally {
			polling = false;
		}
	}

	private static Player online(String cleanUuid) {
		for (Player p : Bukkit.getOnlinePlayers()) if (Store.clean(p.getUniqueId().toString()).equals(cleanUuid)) return p;
		return null;
	}

	// ------------------------------------------------------------------ team HUD

	/** Every second: teammates' health and who is online, to each player in a team. Only changes are sent. */
	private void hud() {
		for (Player p : Bukkit.getOnlinePlayers()) {
			if (!verified.test(p)) continue;
			T t = teamOf(p);
			JsonElement team = JsonNull.INSTANCE;
			if (t != null && t.members().size() > 1) {
				JsonObject o = new JsonObject();
				o.addProperty("name", t.name());
				o.addProperty("color", t.color().value());
				JsonArray members = new JsonArray();
				String me = Store.clean(p.getUniqueId().toString());
				for (Member m : t.members()) {
					if (m.uuid().equals(me)) continue;
					JsonObject mo = new JsonObject();
					mo.addProperty("name", m.name());
					mo.addProperty("uuid", m.uuid());
					Player o2 = online(m.uuid());
					boolean on = o2 != null && verified.test(o2);
					mo.addProperty("online", on);
					if (on) {
						mo.addProperty("health", Math.round(o2.getHealth() * 10) / 10.0);
						var max = o2.getAttribute(Attribute.MAX_HEALTH);
						mo.addProperty("max", max == null ? 20 : max.getValue());
						mo.addProperty("dead", o2.isDead());
					}
					members.add(mo);
				}
				o.add("members", members);
				team = o;
			}
			JsonObject msg = Info.of("team", team);
			String text = msg.toString();
			if (text.equals(lastHud.get(p.getUniqueId()))) continue;
			lastHud.put(p.getUniqueId(), text);
			Info.send(plugin, p, msg);
		}
	}

	@EventHandler
	public void onQuit(PlayerQuitEvent e) {
		teamMode.remove(e.getPlayer().getUniqueId());
		lastHud.remove(e.getPlayer().getUniqueId());
	}

	/** For /mclauncher status. */
	String summary() {
		StringBuilder b = new StringBuilder("Teams: " + all.size());
		for (T t : all) {
			b.append("\n  ").append(t.name()).append(" (").append(t.color().toString().toLowerCase(Locale.ROOT)).append("): ");
			List<String> names = new ArrayList<>();
			for (Member m : t.members()) names.add(m.name());
			b.append(String.join(", ", names));
		}
		return b.toString();
	}
}
