package com.mcauto.mclauncher.guard;

import io.papermc.paper.event.player.AsyncChatEvent;
import io.papermc.paper.event.player.AsyncPlayerSpawnLocationEvent;
import org.bukkit.Bukkit;
import org.bukkit.Difficulty;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.NamespacedKey;
import org.bukkit.World;
import org.bukkit.WorldCreator;
import org.bukkit.entity.Entity;
import org.bukkit.entity.Player;
import org.bukkit.entity.Projectile;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.block.BlockBreakEvent;
import org.bukkit.event.block.BlockPlaceEvent;
import org.bukkit.event.entity.EntityDamageByEntityEvent;
import org.bukkit.event.entity.EntityDamageEvent;
import org.bukkit.event.entity.EntityPickupItemEvent;
import org.bukkit.event.inventory.InventoryClickEvent;
import org.bukkit.event.inventory.InventoryOpenEvent;
import org.bukkit.event.player.PlayerCommandPreprocessEvent;
import org.bukkit.event.player.PlayerDropItemEvent;
import org.bukkit.event.player.PlayerInteractEntityEvent;
import org.bukkit.event.player.PlayerInteractEvent;
import org.bukkit.event.player.PlayerMoveEvent;
import org.bukkit.event.player.PlayerSwapHandItemsEvent;
import org.bukkit.generator.ChunkGenerator;
import org.bukkit.persistence.PersistentDataType;
import org.bukkit.plugin.java.JavaPlugin;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The few seconds between joining and the McLauncher check. Until the ticket is verified a player is "held":
 * the server sends only the chunks right around them, they see nobody and nobody sees them, they can't be hurt,
 * and they can't move, hit, use, open, break, place, drop, pick up, chat or run commands.
 * Without this, a cheat client without a ticket would get 3 seconds in the world on every join (enough for a
 * kill-aura hit, grabbing a chest, or saving the area around them with a world downloader).
 * Players also arrive in an empty "limbo" world and only go to where they really are once the check passes,
 * so the server sends nothing at all from the real world before that. Their real spot is kept in their player
 * data too, so a crash while someone is held doesn't leave them in limbo.
 */
final class Gate implements Listener {
	static final String LIMBO = "mclauncher_limbo";

	private record Held(int sendDistance, boolean invulnerable, Location real) {}

	private final JavaPlugin plugin;
	private final NamespacedKey realKey;
	private final Map<UUID, Held> held = new ConcurrentHashMap<>();
	/** Where players were going to spawn, saved while they're sent to limbo instead (before they fully join). */
	private final Map<UUID, Location> arriving = new ConcurrentHashMap<>();
	private volatile World limbo;

	Gate(JavaPlugin plugin) {
		this.plugin = plugin;
		this.realKey = new NamespacedKey("mclauncher", "real_pos");
	}

	/** An empty world with one barrier block to stand on. Without it, held players wait where they are. */
	void createLimbo() {
		try {
			World w = new WorldCreator(LIMBO).generator(new VoidGen()).generateStructures(false).createWorld();
			if (w == null) return;
			w.setDifficulty(Difficulty.PEACEFUL);
			w.setSpawnLocation(0, 101, 0);
			w.getBlockAt(0, 100, 0).setType(Material.BARRIER);
			limbo = w;
		} catch (RuntimeException e) {
			plugin.getLogger().warning("Couldn't make the waiting world (" + e + "). Players wait where they are.");
		}
	}

	private Location limboSpot() {
		return new Location(limbo, 0.5, 101, 0.5);
	}

	private static final class VoidGen extends ChunkGenerator {
		@Override public boolean shouldGenerateNoise() { return false; }
		@Override public boolean shouldGenerateSurface() { return false; }
		@Override public boolean shouldGenerateBedrock() { return false; }
		@Override public boolean shouldGenerateCaves() { return false; }
		@Override public boolean shouldGenerateDecorations() { return false; }
		@Override public boolean shouldGenerateMobs() { return false; }
		@Override public boolean shouldGenerateStructures() { return false; }
	}

	@EventHandler(priority = EventPriority.HIGHEST)
	public void onSpawnLocation(AsyncPlayerSpawnLocationEvent e) {
		World l = limbo;
		if (l == null || e.getConnection().getProfile().getId() == null) return;
		UUID id = e.getConnection().getProfile().getId();
		Location at = e.getSpawnLocation();
		if (at.getWorld() != null && at.getWorld() != l) arriving.put(id, at.clone());
		else arriving.remove(id);
		e.setSpawnLocation(limboSpot());
	}

	/** Where this player really is: the spot they were going to spawn at, or the one saved if they got stuck in limbo. */
	private Location realOf(Player p) {
		Location a = arriving.remove(p.getUniqueId());
		if (a != null && a.getWorld() != null) return a;
		Location saved = parse(p.getPersistentDataContainer().get(realKey, PersistentDataType.STRING));
		if (saved != null) return saved;
		if (limbo == null || p.getWorld() != limbo) return p.getLocation();
		Location bed = p.getRespawnLocation();
		return bed != null ? bed : Bukkit.getWorlds().get(0).getSpawnLocation();
	}

	private static String format(Location l) {
		return l.getWorld().getName() + ";" + l.getX() + ";" + l.getY() + ";" + l.getZ() + ";" + l.getYaw() + ";" + l.getPitch();
	}

	private static Location parse(String s) {
		if (s == null) return null;
		try {
			String[] a = s.split(";");
			World w = Bukkit.getWorld(a[0]);
			if (w == null || a[0].equals(LIMBO)) return null;
			return new Location(w, Double.parseDouble(a[1]), Double.parseDouble(a[2]), Double.parseDouble(a[3]),
				Float.parseFloat(a[4]), Float.parseFloat(a[5]));
		} catch (RuntimeException e) {
			return null;
		}
	}

	private void back(Player p, Location real, boolean now) {
		if (limbo == null || p.getWorld() != limbo) {
			p.getPersistentDataContainer().remove(realKey);
			return;
		}
		if (now) {
			if (p.teleport(real)) p.getPersistentDataContainer().remove(realKey);
		} else {
			p.teleportAsync(real).thenAccept(ok -> { if (ok) p.getPersistentDataContainer().remove(realKey); });
		}
	}

	/** Players who skip the check (mclauncher.bypass): straight to where they really are. */
	void letIn(Player p) {
		back(p, realOf(p), false);
	}

	boolean isHeld(Player p) {
		return held.containsKey(p.getUniqueId());
	}

	void hold(Player p) {
		if (held.containsKey(p.getUniqueId())) return;
		Location real = realOf(p);
		if (limbo != null) p.getPersistentDataContainer().set(realKey, PersistentDataType.STRING, format(real));
		held.put(p.getUniqueId(), new Held(p.getSendViewDistance(), p.isInvulnerable(), real));
		if (limbo != null && p.getWorld() != limbo) p.teleport(limboSpot());
		try {
			p.setSendViewDistance(2);
		} catch (RuntimeException ignored) { /* older server: skip */ }
		p.setInvulnerable(true);
		for (Player o : Bukkit.getOnlinePlayers()) {
			if (o == p) continue;
			p.hidePlayer(plugin, o);
			o.hidePlayer(plugin, p);
		}
	}

	/** Verified: back to normal. */
	void release(Player p) {
		Held h = held.remove(p.getUniqueId());
		if (h == null) return;
		try {
			p.setSendViewDistance(h.sendDistance());
		} catch (RuntimeException ignored) { /* older server */ }
		p.setInvulnerable(h.invulnerable());
		back(p, h.real(), false);
		for (Player o : Bukkit.getOnlinePlayers()) {
			if (o == p) continue;
			if (!isHeld(o)) p.showPlayer(plugin, o);
			o.showPlayer(plugin, p);
		}
	}

	/** Left (or was kicked) while held: save them back at their real spot, not in limbo. */
	void forget(Player p) {
		arriving.remove(p.getUniqueId());
		Held h = held.remove(p.getUniqueId());
		if (h == null) return;
		p.setInvulnerable(h.invulnerable());
		back(p, h.real(), true);
	}

	/** A verified player joined: they shouldn't see anyone who is still being checked. */
	void hideHeldFrom(Player newcomer) {
		for (Player o : Bukkit.getOnlinePlayers()) if (o != newcomer && isHeld(o)) newcomer.hidePlayer(plugin, o);
	}

	private boolean heldEntity(Entity e) {
		if (e instanceof Player p) return isHeld(p);
		if (e instanceof Projectile pr && pr.getShooter() instanceof Player p) return isHeld(p);
		return false;
	}

	@EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
	public void onMove(PlayerMoveEvent e) {
		if (!isHeld(e.getPlayer())) return;
		Location from = e.getFrom(), to = e.getTo();
		if (from.getX() != to.getX() || from.getY() != to.getY() || from.getZ() != to.getZ()) {
			Location back = from.clone();
			back.setYaw(to.getYaw());
			back.setPitch(to.getPitch());
			e.setTo(back);
		}
	}

	@EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
	public void onInteract(PlayerInteractEvent e) { if (isHeld(e.getPlayer())) e.setCancelled(true); }

	@EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
	public void onInteractEntity(PlayerInteractEntityEvent e) { if (isHeld(e.getPlayer())) e.setCancelled(true); }

	@EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
	public void onHit(EntityDamageByEntityEvent e) { if (heldEntity(e.getDamager()) || heldEntity(e.getEntity())) e.setCancelled(true); }

	@EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
	public void onDamage(EntityDamageEvent e) { if (heldEntity(e.getEntity())) e.setCancelled(true); }

	@EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
	public void onBreak(BlockBreakEvent e) { if (isHeld(e.getPlayer())) e.setCancelled(true); }

	@EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
	public void onPlace(BlockPlaceEvent e) { if (isHeld(e.getPlayer())) e.setCancelled(true); }

	@EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
	public void onDrop(PlayerDropItemEvent e) { if (isHeld(e.getPlayer())) e.setCancelled(true); }

	@EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
	public void onPickup(EntityPickupItemEvent e) { if (heldEntity(e.getEntity())) e.setCancelled(true); }

	@EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
	public void onOpen(InventoryOpenEvent e) { if (e.getPlayer() instanceof Player p && isHeld(p)) e.setCancelled(true); }

	@EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
	public void onClick(InventoryClickEvent e) { if (e.getWhoClicked() instanceof Player p && isHeld(p)) e.setCancelled(true); }

	@EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
	public void onSwap(PlayerSwapHandItemsEvent e) { if (isHeld(e.getPlayer())) e.setCancelled(true); }

	@EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
	public void onChat(AsyncChatEvent e) { if (isHeld(e.getPlayer())) e.setCancelled(true); }

	@EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
	public void onCommand(PlayerCommandPreprocessEvent e) { if (isHeld(e.getPlayer())) e.setCancelled(true); }
}
