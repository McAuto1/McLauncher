package com.mcauto.mclauncher;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.mojang.blaze3d.platform.NativeImage;
import net.minecraft.client.Minecraft;
import net.minecraft.client.model.geom.ModelPart;
import net.minecraft.client.model.geom.PartPose;
import net.minecraft.client.model.geom.builders.CubeListBuilder;
import net.minecraft.client.model.geom.builders.LayerDefinition;
import net.minecraft.client.model.geom.builders.MeshDefinition;
import net.minecraft.client.renderer.entity.state.AvatarRenderState;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.core.ClientAsset;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.MutableComponent;
import net.minecraft.resources.Identifier;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.player.PlayerSkin;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Who wears which McLauncher cosmetic, plus the downloaded textures and hat models.
 * The server sends {"base": url, "full": bool, "players": {uuid: {cape, hat, name, trail, card}}}. The card also
 * colors that player's row in the tab list (TabBanner).
 * Art comes from base (catalog.json, capes/*.png, hats/*.json + .png). Trails are drawn by the server.
 */
public final class Cosmetics {
	public record Equip(String cape, String hat, String name, String card) {}
	public record Hat(ModelPart part, Identifier texture) {}

	private static final int MAX_BYTES = 2 * 1024 * 1024;
	private static final ExecutorService IO = Executors.newFixedThreadPool(2, r -> {
		Thread t = new Thread(r, "mclauncher-cosmetics");
		t.setDaemon(true);
		return t;
	});

	private static volatile String base;
	private static volatile Map<String, JsonObject> items = Map.of();
	private static final Map<UUID, Equip> players = new ConcurrentHashMap<>();
	private static final Map<String, Identifier> textures = new ConcurrentHashMap<>();
	private static final Map<String, Hat> hats = new ConcurrentHashMap<>();
	private static final Set<String> loading = ConcurrentHashMap.newKeySet();
	private static boolean catalogLoading;

	private Cosmetics() {}

	// ---- network ----

	static void receive(String json) {
		try {
			JsonObject msg = JsonParser.parseString(json).getAsJsonObject();
			if (msg.has("base")) setBase(msg.get("base").getAsString());
			if (msg.has("full") && msg.get("full").getAsBoolean()) players.clear();
			JsonObject list = msg.getAsJsonObject("players");
			if (list == null) return;
			for (Map.Entry<String, JsonElement> e : list.entrySet()) {
				UUID uuid = parseUuid(e.getKey());
				if (uuid == null) continue;
				if (!e.getValue().isJsonObject()) { players.remove(uuid); continue; }
				JsonObject p = e.getValue().getAsJsonObject();
				players.put(uuid, new Equip(str(p, "cape"), str(p, "hat"), str(p, "name"), str(p, "card")));
			}
		} catch (RuntimeException e) {
			Companion.LOG.warn("Bad cosmetics message", e);
		}
	}

	static void clear() {
		players.clear();
		loadLocal();
	}

	/**
	 * Your own look from McLauncher (config/mclauncher-cosmetics.json, written on every Play), so you see your
	 * cape and hat in singleplayer and before the server's list arrives. The server's list wins once it comes.
	 */
	static void loadLocal() {
		try {
			java.nio.file.Path file = net.fabricmc.loader.api.FabricLoader.getInstance().getConfigDir().resolve("mclauncher-cosmetics.json");
			if (!java.nio.file.Files.exists(file)) return;
			JsonObject o = JsonParser.parseString(java.nio.file.Files.readString(file)).getAsJsonObject();
			if (o.has("base")) setBase(o.get("base").getAsString());
			UUID uuid = parseUuid(str(o, "uuid") == null ? "" : str(o, "uuid"));
			JsonObject eq = o.has("equipped") && o.get("equipped").isJsonObject() ? o.getAsJsonObject("equipped") : null;
			if (uuid != null && eq != null) players.putIfAbsent(uuid, new Equip(str(eq, "cape"), str(eq, "hat"), str(eq, "name"), str(eq, "card")));
		} catch (Exception e) {
			Companion.LOG.warn("Could not read your McLauncher look", e);
		}
	}

	private static synchronized void setBase(String url) {
		if (!(url.startsWith("https://") || url.startsWith("http://"))) return;
		if (!url.endsWith("/")) url += "/";
		if (url.equals(base) && (catalogLoading || !items.isEmpty())) return;
		base = url;
		catalogLoading = true;
		String from = url;
		fetch(from + "catalog.json").thenAccept(bytes -> {
			Map<String, JsonObject> map = new HashMap<>();
			JsonArray arr = JsonParser.parseString(new String(bytes, java.nio.charset.StandardCharsets.UTF_8))
				.getAsJsonObject().getAsJsonArray("items");
			for (JsonElement el : arr) {
				JsonObject it = el.getAsJsonObject();
				map.put(it.get("id").getAsString(), it);
			}
			items = map;
		}).whenComplete((v, err) -> {
			synchronized (Cosmetics.class) { catalogLoading = false; }
			if (err != null) Companion.LOG.warn("Could not load the cosmetics catalog", err);
		});
	}

	// ---- render hooks ----

	/** Called at the end of AvatarRenderer#extractRenderState. Swaps in the cape and colors the name tag. */
	public static void apply(UUID uuid, AvatarRenderState state) {
		Equip e = players.get(uuid);
		if (e == null) return;
		if (e.cape() != null) {
			JsonObject item = items.get(e.cape());
			if (item != null && item.has("texture")) {
				Identifier tex = texture(item.get("texture").getAsString());
				if (tex != null && state.skin != null) {
					ClientAsset.ResourceTexture cape = new ClientAsset.ResourceTexture(tex, tex);
					PlayerSkin s = state.skin;
					state.skin = new PlayerSkin(s.body(), cape, s.elytra(), s.model(), s.secure());
				}
			}
		}
		if (e.name() != null && state.nameTag != null) {
			JsonObject item = items.get(e.name());
			if (item != null && item.has("colors")) state.nameTag = gradient(state.nameTag.getString(), item.getAsJsonArray("colors"));
		}
	}

	/** The profile card this player has on in McLauncher ({colors, pattern, accent}), or null. */
	public static JsonObject cardFor(UUID uuid) {
		if (uuid == null) return null;
		Equip e = players.get(uuid);
		if (e == null || e.card() == null) return null;
		JsonObject item = items.get(e.card());
		return item != null && item.has("card") && item.get("card").isJsonObject() ? item.getAsJsonObject("card") : null;
	}

	/** The hat to draw on the entity with this network id, or null. */
	public static Hat hatFor(int entityId) {
		Minecraft mc = Minecraft.getInstance();
		if (mc.level == null) return null;
		Entity ent = mc.level.getEntity(entityId);
		if (ent == null) return null;
		Equip e = players.get(ent.getUUID());
		if (e == null || e.hat() == null) return null;
		Hat hat = hats.get(e.hat());
		if (hat != null) return hat;
		JsonObject item = items.get(e.hat());
		if (item != null && item.has("model")) loadHat(e.hat(), item.get("model").getAsString());
		return null;
	}

	// ---- loading ----

	/** A registered texture for this path under base, or null while it downloads. Call on the render thread. */
	private static Identifier texture(String path) {
		Identifier id = textures.get(path);
		if (id != null) return id;
		String from = base;
		if (from == null || !safePath(path) || !loading.add("tex:" + path)) return null;
		fetch(from + path).thenAccept(bytes -> Minecraft.getInstance().execute(() -> {
			try {
				NativeImage img = NativeImage.read(bytes);
				if (img.getWidth() > 1024 || img.getHeight() > 1024) {
					img.close();
					return;
				}
				Identifier tid = Identifier.fromNamespaceAndPath("mclauncher", "cosmetic/" + path.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9/._-]", "_"));
				Minecraft.getInstance().getTextureManager().register(tid, new DynamicTexture(() -> "mclauncher " + path, img));
				textures.put(path, tid);
			} catch (IOException | RuntimeException e) {
				Companion.LOG.warn("Bad cosmetic texture {}", path, e);
			}
		})).exceptionally(err -> {
			Companion.LOG.warn("Could not download {}", path, err);
			return null;
		});
		return null;
	}

	private static void loadHat(String itemId, String modelPath) {
		String from = base;
		if (from == null || !safePath(modelPath) || !loading.add("hat:" + itemId)) return;
		fetch(from + modelPath).thenAccept(bytes -> Minecraft.getInstance().execute(() -> {
			try {
				JsonObject json = JsonParser.parseString(new String(bytes, java.nio.charset.StandardCharsets.UTF_8)).getAsJsonObject();
				JsonArray size = json.getAsJsonArray("textureSize");
				MeshDefinition mesh = new MeshDefinition();
				CubeListBuilder cubes = CubeListBuilder.create();
				for (JsonElement el : json.getAsJsonArray("cubes")) {
					JsonObject c = el.getAsJsonObject();
					float[] f = floats(c.getAsJsonArray("from")), s = floats(c.getAsJsonArray("size"));
					JsonArray uv = c.getAsJsonArray("uv");
					// Hat files use head space: y up from the neck, +z toward the face. Minecraft models use y down, -z = face.
					cubes.texOffs(uv.get(0).getAsInt(), uv.get(1).getAsInt())
						.addBox(f[0], -(f[1] + s[1]), -(f[2] + s[2]), s[0], s[1], s[2]);
				}
				mesh.getRoot().addOrReplaceChild("hat", cubes, PartPose.ZERO);
				ModelPart root = LayerDefinition.create(mesh, size.get(0).getAsInt(), size.get(1).getAsInt()).bakeRoot();
				String texPath = json.get("texture").getAsString();
				waitForTexture(itemId, root, texPath, 0);
			} catch (RuntimeException e) {
				Companion.LOG.warn("Bad hat model {}", modelPath, e);
			}
		}));
	}

	private static void waitForTexture(String itemId, ModelPart part, String texPath, int tries) {
		Identifier tex = texture(texPath);
		if (tex != null) {
			hats.put(itemId, new Hat(part, tex));
		} else if (tries < 200) {
			CompletableFuture.delayedExecutor(100, java.util.concurrent.TimeUnit.MILLISECONDS)
				.execute(() -> Minecraft.getInstance().execute(() -> waitForTexture(itemId, part, texPath, tries + 1)));
		}
	}

	private static CompletableFuture<byte[]> fetch(String url) {
		return CompletableFuture.supplyAsync(() -> {
			try {
				HttpURLConnection c = (HttpURLConnection) URI.create(url).toURL().openConnection();
				c.setConnectTimeout(8000);
				c.setReadTimeout(15000);
				c.setRequestProperty("User-Agent", "McLauncher-Companion");
				if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode() + " for " + url);
				try (InputStream in = c.getInputStream()) {
					ByteArrayOutputStream out = new ByteArrayOutputStream();
					byte[] buf = new byte[16384];
					for (int n; (n = in.read(buf)) > 0; ) {
						out.write(buf, 0, n);
						if (out.size() > MAX_BYTES) throw new IOException("Too big: " + url);
					}
					return out.toByteArray();
				}
			} catch (IOException e) {
				throw new java.io.UncheckedIOException(e);
			}
		}, IO);
	}

	// ---- helpers ----

	static Component gradient(String text, JsonArray colors) {
		int n = colors.size();
		if (n == 0 || text.isEmpty()) return Component.literal(text);
		int[] rgb = new int[n];
		for (int i = 0; i < n; i++) rgb[i] = Integer.parseInt(colors.get(i).getAsString().replace("#", ""), 16);
		if (n == 1) return Component.literal(text).withColor(rgb[0]);
		MutableComponent out = Component.empty();
		int len = text.codePointCount(0, text.length());
		int i = 0;
		for (int off = 0; off < text.length(); ) {
			int cp = text.codePointAt(off);
			float t = len == 1 ? 0 : (float) i / (len - 1) * (n - 1);
			int a = Math.min((int) t, n - 2);
			out.append(Component.literal(new String(Character.toChars(cp))).withColor(mix(rgb[a], rgb[a + 1], t - a)));
			off += Character.charCount(cp);
			i++;
		}
		return out;
	}

	private static int mix(int a, int b, float t) {
		int r = Math.round(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t);
		int g = Math.round(((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t);
		int bl = Math.round((a & 255) * (1 - t) + (b & 255) * t);
		return (r << 16) | (g << 8) | bl;
	}

	private static boolean safePath(String p) {
		return !p.isEmpty() && !p.contains("..") && !p.startsWith("/") && !p.contains(":") && !p.contains("\\");
	}

	private static float[] floats(JsonArray a) {
		return new float[] {a.get(0).getAsFloat(), a.get(1).getAsFloat(), a.get(2).getAsFloat()};
	}

	private static String str(JsonObject o, String key) {
		JsonElement e = o.get(key);
		return e == null || e.isJsonNull() ? null : e.getAsString();
	}

	private static UUID parseUuid(String s) {
		try {
			if (s.length() == 32) s = s.replaceFirst("(.{8})(.{4})(.{4})(.{4})(.{12})", "$1-$2-$3-$4-$5");
			return UUID.fromString(s);
		} catch (IllegalArgumentException e) {
			return null;
		}
	}
}
