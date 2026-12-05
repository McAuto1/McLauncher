package com.mcauto.mclauncher.guard;

import com.google.gson.JsonObject;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.format.NamedTextColor;
import org.bukkit.Bukkit;
import org.bukkit.entity.Player;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.scheduler.BukkitTask;

import java.time.Instant;
import java.util.Set;
import java.util.function.Predicate;

/**
 * /mclauncher restart <minutes>: a countdown everyone sees. In the game (companion mod, top of the screen) and in
 * McLauncher, in minutes until the last 60 seconds, then in seconds. Chat reminders too, for players without the
 * new companion mod. At zero the server restarts (Paper's restart; the host starts it again).
 */
final class Restart {
	/** Seconds left when the chat gets a reminder. */
	private static final Set<Long> REMIND = Set.of(1800L, 900L, 600L, 300L, 120L, 60L, 30L, 10L, 5L, 4L, 3L, 2L, 1L);

	private final JavaPlugin plugin;
	private final java.util.function.Supplier<Supa> supa;
	private final Predicate<Player> verified;
	private volatile long at;
	private BukkitTask task;

	Restart(JavaPlugin plugin, java.util.function.Supplier<Supa> supa, Predicate<Player> verified) {
		this.plugin = plugin;
		this.supa = supa;
		this.verified = verified;
	}

	/** The server just started: any restart McLauncher still shows is over. */
	void clearRemote() { report(0); }

	long at() { return at; }

	void schedule(int minutes) {
		cancelTask();
		at = System.currentTimeMillis() + minutes * 60_000L;
		broadcastInfo();
		report(at);
		Bukkit.broadcast(Component.text("The server restarts in " + minutes + " min.", NamedTextColor.GOLD));
		task = Bukkit.getScheduler().runTaskTimer(plugin, this::tick, 20L, 20L);
	}

	boolean cancel() {
		if (at == 0) return false;
		cancelTask();
		at = 0;
		broadcastInfo();
		report(0);
		Bukkit.broadcast(Component.text("The restart was called off.", NamedTextColor.GOLD));
		return true;
	}

	private void cancelTask() {
		if (task != null) task.cancel();
		task = null;
	}

	private void tick() {
		long left = Math.round((at - System.currentTimeMillis()) / 1000.0);
		if (left <= 0) {
			cancelTask();
			for (Player p : Bukkit.getOnlinePlayers()) p.kick(Component.text("La Gran Serie is restarting. Back in a minute.", NamedTextColor.GOLD));
			plugin.getLogger().info("Restarting now (scheduled with /mclauncher restart).");
			Bukkit.getServer().restart();
			return;
		}
		if (REMIND.contains(left)) {
			String text = left >= 60 ? left / 60 + " min" : left + " s";
			Bukkit.broadcast(Component.text("The server restarts in " + text + ".", NamedTextColor.GOLD));
		}
	}

	/** To one player (after they join) or everyone: when the restart is, or 0 for none. */
	void sendInfo(Player p) {
		JsonObject o = new JsonObject();
		o.addProperty("restart", at);
		o.addProperty("now", System.currentTimeMillis());
		Info.send(plugin, p, o);
	}

	private void broadcastInfo() {
		for (Player p : Bukkit.getOnlinePlayers()) if (verified.test(p)) sendInfo(p);
	}

	private void report(long when) {
		if (!supa.get().ready()) return;
		JsonObject req = new JsonObject();
		if (when == 0) req.add("p_at", com.google.gson.JsonNull.INSTANCE);
		else req.addProperty("p_at", Instant.ofEpochMilli(when).toString());
		Bukkit.getScheduler().runTaskAsynchronously(plugin, () -> {
			try { supa.get().rpc("bridge_restart", req); } catch (Exception e) { plugin.getLogger().warning("McLauncher restart notice: " + e.getMessage()); }
		});
	}
}
