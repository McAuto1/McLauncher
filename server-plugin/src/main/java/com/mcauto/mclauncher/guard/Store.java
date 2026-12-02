package com.mcauto.mclauncher.guard;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Each player's items, opened doors, bonus cases and equipped cosmetics. One JSON file per player. */
public final class Store {
	public static final class PlayerData {
		public String uuid;
		public String name;
		public long lastSeen;
		/** itemId -> when it was won (epoch seconds). */
		public Map<String, Long> owned = new LinkedHashMap<>();
		/** door date "2026-12-02" -> itemId won behind it. */
		public Map<String, String> doors = new LinkedHashMap<>();
		/** caseId -> unopened bonus cases given by an admin. */
		public Map<String, Integer> bonus = new LinkedHashMap<>();
		/** slot -> itemId. */
		public Map<String, String> equipped = new LinkedHashMap<>();
		/** Why the account was paused for tampering (null = not paused). Only an admin can clear it. */
		public String paused;
		public long pausedAt;
	}

	private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();
	private final Path dir;
	private final Map<String, PlayerData> cache = new ConcurrentHashMap<>();

	public Store(Path dir) throws IOException {
		this.dir = dir;
		Files.createDirectories(dir);
		try (var files = Files.list(dir)) {
			for (Path p : files.toList()) {
				if (!p.toString().endsWith(".json")) continue;
				try {
					PlayerData d = GSON.fromJson(Files.readString(p, StandardCharsets.UTF_8), PlayerData.class);
					if (d != null && d.uuid != null) cache.put(d.uuid, d);
				} catch (RuntimeException ignored) {
					// A broken file shouldn't stop the server; it is kept on disk for a look later.
				}
			}
		}
	}

	public static String clean(String uuid) { return uuid.replace("-", "").toLowerCase(); }

	public synchronized PlayerData get(String uuid, String name) {
		PlayerData d = cache.computeIfAbsent(clean(uuid), u -> {
			PlayerData n = new PlayerData();
			n.uuid = u;
			return n;
		});
		if (name != null) d.name = name;
		return d;
	}

	public PlayerData find(String uuid) { return cache.get(clean(uuid)); }

	public PlayerData findByName(String name) {
		for (PlayerData d : cache.values()) if (name.equalsIgnoreCase(d.name)) return d;
		return null;
	}

	public Collection<PlayerData> all() { return cache.values(); }

	/** Pause an account. Keeps the first reason if it is already paused. Returns true if it was not paused before. */
	public synchronized boolean pause(PlayerData d, String reason, long now) {
		if (d.paused != null) return false;
		d.paused = reason.length() > 400 ? reason.substring(0, 400) : reason;
		d.pausedAt = now;
		save(d);
		return true;
	}

	public synchronized void unpause(PlayerData d) {
		d.paused = null;
		d.pausedAt = 0;
		save(d);
	}

	public synchronized void save(PlayerData d) {
		try {
			Path tmp = dir.resolve(d.uuid + ".json.tmp");
			Files.writeString(tmp, GSON.toJson(d), StandardCharsets.UTF_8);
			Files.move(tmp, dir.resolve(d.uuid + ".json"), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
		} catch (IOException e) {
			throw new IllegalStateException("Could not save cosmetics for " + d.name, e);
		}
	}
}
