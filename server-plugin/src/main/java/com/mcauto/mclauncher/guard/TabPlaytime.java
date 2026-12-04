package com.mcauto.mclauncher.guard;

import io.papermc.paper.scoreboard.numbers.NumberFormat;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.format.NamedTextColor;
import org.bukkit.Bukkit;
import org.bukkit.Statistic;
import org.bukkit.entity.Player;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.scheduler.BukkitTask;
import org.bukkit.scoreboard.Criteria;
import org.bukkit.scoreboard.DisplaySlot;
import org.bukkit.scoreboard.Objective;
import org.bukkit.scoreboard.RenderType;
import org.bukkit.scoreboard.Scoreboard;

import java.util.Locale;

/**
 * Each player's time on this server, on the right of their row in the tab list: "(12.3h)".
 * A scoreboard objective in the tab list slot, with the hours as the shown text. Updated every minute.
 * Leaves the slot alone if another plugin already uses it.
 */
final class TabPlaytime {
	static final String NAME = "mcl_playtime";

	private final JavaPlugin plugin;
	private BukkitTask task;
	private boolean warned;

	TabPlaytime(JavaPlugin plugin) { this.plugin = plugin; }

	void start() {
		task = Bukkit.getScheduler().runTaskTimer(plugin, () -> update(), 40L, 1200L);
	}

	void stop() {
		if (task != null) task.cancel();
		task = null;
	}

	/** Takes the objective out of the tab list (when the setting is turned off). */
	void remove() {
		Objective o = Bukkit.getScoreboardManager().getMainScoreboard().getObjective(NAME);
		if (o != null) o.unregister();
	}

	void update() {
		Scoreboard sb = Bukkit.getScoreboardManager().getMainScoreboard();
		Objective shown = sb.getObjective(DisplaySlot.PLAYER_LIST);
		if (shown != null && !shown.getName().equals(NAME)) {
			if (!warned) plugin.getLogger().info("The tab list already shows \"" + shown.getName() + "\", so play time stays hidden.");
			warned = true;
			return;
		}
		Objective o = sb.getObjective(NAME);
		if (o == null) o = sb.registerNewObjective(NAME, Criteria.DUMMY, Component.text("Play time"), RenderType.INTEGER);
		if (shown == null) o.setDisplaySlot(DisplaySlot.PLAYER_LIST);
		for (Player p : Bukkit.getOnlinePlayers()) update(o, p);
	}

	void update(Player p) {
		Objective o = Bukkit.getScoreboardManager().getMainScoreboard().getObjective(NAME);
		if (o != null) update(o, p);
	}

	private static void update(Objective o, Player p) {
		int ticks = p.getStatistic(Statistic.PLAY_ONE_MINUTE); // despite the name, counted in ticks
		var score = o.getScore(p);
		score.setScore(ticks / 1200);
		score.numberFormat(NumberFormat.fixed(Component.text(String.format(Locale.ROOT, "(%.1fh)", ticks / 72000.0), NamedTextColor.GRAY)));
	}
}
