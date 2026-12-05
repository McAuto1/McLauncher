package com.mcauto.mclauncher.guard;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;
import java.util.function.Supplier;

/**
 * Checks the message the companion mod sends on join:
 * {"ticket":{v,uuid,issued,modpack,sig}, "mods":["id@ver"], "jars":[{"id","sha1"}], "packs":["vanilla",...], "agents":[...]}
 *
 * The ticket is signed by this server's own API (see ApiServer#ticket): sig = hex(HMAC-SHA256(secret, "1|uuid|issued|modpack")).
 * Every mod jar and file resource pack must match a file in the modpack manifest by SHA-1. Java agents are refused.
 * No Bukkit imports here so it can be unit tested.
 */
public final class TicketVerifier {
	public enum Status { OK, NO_TICKET, BAD_TICKET, BAD_MODS, BAD_PACKS, BAD_CLIENT }

	public record Result(Status status, List<String> bad) {
		static Result of(Status s) { return new Result(s, List.of()); }
		public List<String> badMods() { return bad; }
	}

	private final byte[] secret;
	private final long maxAgeSeconds;
	private final String modpackVersion;
	private final Set<String> allowedMods;
	private final Supplier<Set<String>> allowedJars;
	private boolean requireNoAttach;

	/** Refuse games started without -XX:+DisableAttachMechanism (McLauncher always adds it; cheat injectors need it off). */
	public TicketVerifier requireNoAttach(boolean on) {
		this.requireNoAttach = on;
		return this;
	}

	public TicketVerifier(String secret, long maxAgeSeconds, String modpackVersion, Set<String> allowedMods, Supplier<Set<String>> allowedJars) {
		this.secret = secret.getBytes(StandardCharsets.UTF_8);
		this.maxAgeSeconds = maxAgeSeconds;
		this.modpackVersion = modpackVersion == null ? "" : modpackVersion;
		this.allowedMods = allowedMods;
		this.allowedJars = allowedJars;
	}

	public Result verify(String json, String playerUuid, long nowSeconds) {
		JsonObject msg;
		try {
			msg = JsonParser.parseString(json).getAsJsonObject();
		} catch (RuntimeException e) {
			return Result.of(Status.BAD_TICKET);
		}

		JsonElement t = msg.get("ticket");
		if (t == null || !t.isJsonObject()) return Result.of(Status.NO_TICKET);
		JsonObject ticket = t.getAsJsonObject();
		try {
			int v = ticket.get("v").getAsInt();
			String uuid = ticket.get("uuid").getAsString();
			long issued = ticket.get("issued").getAsLong();
			String modpack = ticket.get("modpack").getAsString();
			String sig = ticket.get("sig").getAsString();

			String expected = hmac(secret, v + "|" + uuid + "|" + issued + "|" + modpack);
			if (!MessageDigest.isEqual(expected.getBytes(StandardCharsets.US_ASCII), sig.getBytes(StandardCharsets.US_ASCII)))
				return Result.of(Status.BAD_TICKET);
			if (!uuid.equalsIgnoreCase(playerUuid.replace("-", ""))) return Result.of(Status.BAD_TICKET);
			if (issued > nowSeconds + 300 || nowSeconds - issued > maxAgeSeconds) return Result.of(Status.BAD_TICKET);
			if (!modpackVersion.isEmpty() && !modpackVersion.equals(modpack)) return Result.of(Status.BAD_TICKET);
		} catch (RuntimeException e) {
			return Result.of(Status.BAD_TICKET);
		}

		// Java agents can change the game while it runs: never allowed.
		List<String> agents = strings(msg.get("agents"));
		if (agents == null) return Result.of(Status.BAD_TICKET);
		if (!agents.isEmpty()) return new Result(Status.BAD_CLIENT, agents);
		if (requireNoAttach) {
			JsonElement na = msg.get("noAttach");
			if (na == null || !na.isJsonPrimitive() || !na.getAsBoolean()) return new Result(Status.BAD_CLIENT, List.of("attach-open"));
		}

		// Mod ids, then the exact jar files.
		List<String> mods = strings(msg.get("mods"));
		if (mods == null) return Result.of(Status.BAD_TICKET);
		List<String> bad = new ArrayList<>();
		for (String entry : mods) {
			String id = entry.contains("@") ? entry.substring(0, entry.indexOf('@')) : entry;
			if (!allowedMods.isEmpty() && !allowedMods.contains(id)) bad.add(id);
		}
		Set<String> jars = allowedJars.get();
		JsonElement j = msg.get("jars");
		if (!jars.isEmpty()) {
			if (j == null || !j.isJsonArray()) return Result.of(Status.BAD_TICKET);
			for (JsonElement e : j.getAsJsonArray()) {
				JsonObject jar = e.getAsJsonObject();
				String sha1 = jar.get("sha1").getAsString().toLowerCase();
				if (!jars.contains(sha1)) bad.add(jar.get("id").getAsString() + " (changed file)");
			}
		}
		if (!bad.isEmpty()) return new Result(Status.BAD_MODS, bad);

		// Built-in packs, the server's own pack, and the modpack's allowed packs (the companion mod sends each file
		// pack's SHA-1 in "packFiles"; it must match a resourcepacks/ file of the manifest). Anything else is refused.
		List<String> packs = strings(msg.get("packs"));
		if (packs == null) return Result.of(Status.BAD_TICKET);
		java.util.Map<String, String> packSha = new java.util.HashMap<>();
		if (msg.has("packFiles") && msg.get("packFiles").isJsonArray()) {
			for (JsonElement e : msg.getAsJsonArray("packFiles")) {
				if (!e.isJsonObject()) continue;
				JsonObject o = e.getAsJsonObject();
				if (o.has("id") && o.has("sha1")) packSha.put(o.get("id").getAsString(), o.get("sha1").getAsString().toLowerCase());
			}
		}
		Set<String> okFiles = allowedJars.get();
		List<String> badPacks = new ArrayList<>();
		for (String p : packs) {
			if (!p.startsWith("file/")) continue;
			String sha = packSha.get(p);
			if (sha == null || !okFiles.contains(sha)) badPacks.add(p.substring(5));
		}
		if (!badPacks.isEmpty()) return new Result(Status.BAD_PACKS, badPacks);

		return Result.of(Status.OK);
	}

	private static List<String> strings(JsonElement e) {
		if (e == null || !e.isJsonArray()) return null;
		List<String> out = new ArrayList<>();
		for (JsonElement x : e.getAsJsonArray()) out.add(x.getAsString());
		return out;
	}

	public static String sign(String secret, String data) {
		return hmac(secret.getBytes(StandardCharsets.UTF_8), data);
	}

	private static String hmac(byte[] key, String data) {
		try {
			Mac mac = Mac.getInstance("HmacSHA256");
			mac.init(new SecretKeySpec(key, "HmacSHA256"));
			return HexFormat.of().formatHex(mac.doFinal(data.getBytes(StandardCharsets.UTF_8)));
		} catch (Exception e) {
			throw new IllegalStateException(e);
		}
	}

	/** Minecraft strings on the wire: VarInt byte length, then UTF-8 bytes. */
	public static String readMcString(byte[] data) {
		int value = 0, pos = 0, shift = 0;
		byte b;
		do {
			if (pos >= data.length || shift >= 35) throw new IllegalArgumentException("bad varint");
			b = data[pos++];
			value |= (b & 0x7f) << shift;
			shift += 7;
		} while ((b & 0x80) != 0);
		if (value < 0 || pos + value > data.length) throw new IllegalArgumentException("bad length");
		return new String(data, pos, value, StandardCharsets.UTF_8);
	}

	public static byte[] writeMcString(String s) {
		byte[] body = s.getBytes(StandardCharsets.UTF_8);
		java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream(body.length + 5);
		int v = body.length;
		while ((v & ~0x7f) != 0) {
			out.write((v & 0x7f) | 0x80);
			v >>>= 7;
		}
		out.write(v);
		out.writeBytes(body);
		return out.toByteArray();
	}

	/** Reads SHA-1s of the mod jars and allowed resource packs from the modpack manifest JSON. */
	public static Set<String> jarHashes(String manifestJson) {
		Set<String> out = new java.util.HashSet<>();
		JsonArray files = JsonParser.parseString(manifestJson).getAsJsonObject().getAsJsonArray("files");
		for (JsonElement e : files) {
			JsonObject f = e.getAsJsonObject();
			String path = f.get("path").getAsString();
			if (path.startsWith("mods/") || path.startsWith("resourcepacks/")) out.add(f.get("sha1").getAsString().toLowerCase());
		}
		return out;
	}

	/** Mod ids the modpack manifest lists ("modIds"), so a modpack update doesn't need a server config change too. */
	public static Set<String> modIds(String manifestJson) {
		Set<String> out = new java.util.HashSet<>();
		JsonObject m = JsonParser.parseString(manifestJson).getAsJsonObject();
		if (m.has("modIds") && m.get("modIds").isJsonArray()) for (JsonElement e : m.getAsJsonArray("modIds")) out.add(e.getAsString());
		return out;
	}
}
