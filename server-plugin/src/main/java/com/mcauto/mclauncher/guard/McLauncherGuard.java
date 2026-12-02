package com.mcauto.mclauncher.guard;

import net.kyori.adventure.text.minimessage.MiniMessage;
import net.kyori.adventure.text.minimessage.tag.resolver.Placeholder;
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

import java.time.Instant;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

public final class McLauncherGuard extends JavaPlugin implements Listener, PluginMessageListener {
	public static final String CHANNEL = "mclauncher:ticket";

	private final Set<UUID> verified = ConcurrentHashMap.newKeySet();
	private TicketVerifier verifier;

	@Override
	public void onEnable() {
		saveDefaultConfig();
		loadVerifier();
		getServer().getMessenger().registerIncomingPluginChannel(this, CHANNEL, this);
		getServer().getPluginManager().registerEvents(this, this);
		if ("change-me-to-a-long-random-string".equals(getConfig().getString("ticket-secret"))) {
			getLogger().warning("ticket-secret is still the default. Change it in config.yml and in McLauncher.");
		}
	}

	private void loadVerifier() {
		reloadConfig();
		verifier = new TicketVerifier(
			getConfig().getString("ticket-secret", ""),
			getConfig().getLong("max-ticket-age-hours", 12) * 3600,
			getConfig().getString("modpack-version", ""),
			new HashSet<>(getConfig().getStringList("allowed-mods")));
	}

	private void kick(Player p, String key, String mods) {
		String raw = getConfig().getString("kick-messages." + key, "<red>Join with McLauncher.</red>");
		p.kick(MiniMessage.miniMessage().deserialize(raw, Placeholder.unparsed("mods", mods)));
	}

	@EventHandler
	public void onJoin(PlayerJoinEvent e) {
		Player p = e.getPlayer();
		if (p.hasPermission("mclauncher.bypass")) return;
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
	}

	@Override
	public void onPluginMessageReceived(@NotNull String channel, @NotNull Player player, byte @NotNull [] message) {
		if (!CHANNEL.equals(channel)) return;
		TicketVerifier.Result r;
		try {
			r = verifier.verify(TicketVerifier.readMcString(message), player.getUniqueId().toString(), Instant.now().getEpochSecond());
		} catch (IllegalArgumentException ex) {
			r = new TicketVerifier.Result(TicketVerifier.Status.BAD_TICKET, java.util.List.of());
		}
		final TicketVerifier.Result result = r;
		player.getScheduler().run(this, task -> {
			switch (result.status()) {
				case OK -> verified.add(player.getUniqueId());
				case NO_TICKET -> kick(player, "no-launcher", "");
				case BAD_TICKET -> kick(player, "bad-ticket", "");
				case BAD_MODS -> {
					getLogger().info(player.getName() + " has mods not allowed: " + result.badMods());
					kick(player, "bad-mods", String.join(", ", result.badMods()));
				}
			}
		}, null);
	}

	@Override
	public boolean onCommand(@NotNull CommandSender sender, @NotNull Command command, @NotNull String label, String @NotNull [] args) {
		if (args.length == 1 && args[0].equalsIgnoreCase("reload")) {
			loadVerifier();
			sender.sendMessage("McLauncherGuard reloaded.");
			return true;
		}
		if (args.length == 1 && args[0].equalsIgnoreCase("status")) {
			for (Player p : getServer().getOnlinePlayers()) {
				sender.sendMessage(p.getName() + ": " + (verified.contains(p.getUniqueId()) ? "McLauncher" : p.hasPermission("mclauncher.bypass") ? "bypass" : "waiting"));
			}
			return true;
		}
		return false;
	}
}
