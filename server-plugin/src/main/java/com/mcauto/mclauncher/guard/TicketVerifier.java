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

/**
 * Checks the message the companion mod sends. Must match launcher/src/main/ticket.ts:
 * sig = hex(HMAC-SHA256(secret, "1|uuid|issued|modpack")), uuid without dashes.
 * No Bukkit imports here so it can be unit tested.
 */
public final class TicketVerifier {
	public enum Status { OK, NO_TICKET, BAD_TICKET, BAD_MODS }

	public record Result(Status status, List<String> badMods) {
		static Result of(Status s) { return new Result(s, List.of()); }
	}

	private final byte[] secret;
	private final long maxAgeSeconds;
	private final String modpackVersion;
	private final Set<String> allowedMods;

	public TicketVerifier(String secret, long maxAgeSeconds, String modpackVersion, Set<String> allowedMods) {
		this.secret = secret.getBytes(StandardCharsets.UTF_8);
		this.maxAgeSeconds = maxAgeSeconds;
		this.modpackVersion = modpackVersion == null ? "" : modpackVersion;
		this.allowedMods = allowedMods;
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

			String expected = hmac(v + "|" + uuid + "|" + issued + "|" + modpack);
			if (!MessageDigest.isEqual(expected.getBytes(StandardCharsets.US_ASCII), sig.getBytes(StandardCharsets.US_ASCII)))
				return Result.of(Status.BAD_TICKET);
			if (!uuid.equalsIgnoreCase(playerUuid.replace("-", ""))) return Result.of(Status.BAD_TICKET);
			if (issued > nowSeconds + 300 || nowSeconds - issued > maxAgeSeconds) return Result.of(Status.BAD_TICKET);
			if (!modpackVersion.isEmpty() && !modpackVersion.equals(modpack)) return Result.of(Status.BAD_TICKET);
		} catch (RuntimeException e) {
			return Result.of(Status.BAD_TICKET);
		}

		List<String> bad = new ArrayList<>();
		JsonElement m = msg.get("mods");
		if (m != null && m.isJsonArray()) {
			JsonArray mods = m.getAsJsonArray();
			for (JsonElement e : mods) {
				String entry = e.getAsString();
				String id = entry.contains("@") ? entry.substring(0, entry.indexOf('@')) : entry;
				if (!allowedMods.contains(id)) bad.add(id);
			}
		} else {
			return Result.of(Status.BAD_TICKET);
		}
		return bad.isEmpty() ? Result.of(Status.OK) : new Result(Status.BAD_MODS, bad);
	}

	private String hmac(String data) {
		try {
			Mac mac = Mac.getInstance("HmacSHA256");
			mac.init(new SecretKeySpec(secret, "HmacSHA256"));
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
}
