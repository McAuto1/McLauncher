package com.mcauto.mclauncher;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.fabricmc.loader.api.FabricLoader;

import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;

/**
 * The resource packs La Gran Serie allows. McLauncher writes the list (config/mclauncher-packs.json) and puts the
 * files in resourcepacks/ on every Play. A pack only counts when its file still matches McLauncher's SHA-1.
 */
public final class AllowedPacks {
	private AllowedPacks() {}

	public record Pack(String id, String name, String file, String sha1) {}

	static Path folder() {
		return FabricLoader.getInstance().getGameDir().resolve("resourcepacks");
	}

	/** Every allowed pack whose file is there and unchanged. */
	static List<Pack> verified() {
		List<Pack> out = new ArrayList<>();
		Path list = FabricLoader.getInstance().getConfigDir().resolve("mclauncher-packs.json");
		try {
			JsonObject o = JsonParser.parseString(Files.readString(list)).getAsJsonObject();
			for (JsonElement e : o.getAsJsonArray("packs")) {
				JsonObject p = e.getAsJsonObject();
				String file = p.get("file").getAsString();
				String sha1 = p.get("sha1").getAsString().toLowerCase();
				// Plain file names only: nothing outside resourcepacks/.
				if (file.contains("/") || file.contains("\\") || file.contains("..")) continue;
				Path path = folder().resolve(file);
				if (!Files.isRegularFile(path) || !sha1.equals(sha1(path))) continue;
				out.add(new Pack("file/" + file, p.has("name") ? p.get("name").getAsString() : file, file, sha1));
			}
		} catch (Exception e) {
			Companion.LOG.debug("No allowed resource packs: {}", e.toString());
		}
		return out;
	}

	/** SHA-1 of a selected file pack, for the server's check. "folder" or "missing" never match anything. */
	static String sha1OfPack(String id) {
		if (!id.startsWith("file/")) return "builtin";
		Path p = folder().resolve(id.substring(5));
		if (!p.normalize().startsWith(folder().normalize())) return "missing";
		if (Files.isDirectory(p)) return "folder";
		try {
			return Files.isRegularFile(p) ? sha1(p) : "missing";
		} catch (Exception e) {
			return "missing";
		}
	}

	static String sha1(Path p) throws Exception {
		MessageDigest md = MessageDigest.getInstance("SHA-1");
		try (InputStream in = Files.newInputStream(p)) {
			byte[] buf = new byte[65536];
			for (int n; (n = in.read(buf)) > 0; ) md.update(buf, 0, n);
		}
		return HexFormat.of().formatHex(md.digest());
	}
}
