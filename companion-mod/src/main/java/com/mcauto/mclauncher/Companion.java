package com.mcauto.mclauncher;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayNetworking;
import net.fabricmc.fabric.api.client.rendering.v1.LivingEntityRenderLayerRegistrationCallback;
import net.fabricmc.fabric.api.networking.v1.PayloadTypeRegistry;
import net.fabricmc.loader.api.FabricLoader;
import net.fabricmc.loader.api.ModContainer;
import net.fabricmc.loader.api.metadata.ModOrigin;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.entity.player.AvatarRenderer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.InputStream;
import java.lang.management.ManagementFactory;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Set;

/**
 * On every server join, send the McLauncher ticket plus a report of what this game is running:
 * mod ids, the SHA-1 of every mod jar, the selected resource packs (with the SHA-1 of file packs) and any Java agents.
 * The Paper plugin kicks players whose report doesn't match the modpack.
 * Also draws everyone's McLauncher cosmetics (see {@link Cosmetics}).
 */
public class Companion implements ClientModInitializer {
	static final Logger LOG = LoggerFactory.getLogger("mclauncher");
	private static final Set<String> BUILT_IN = Set.of("minecraft", "java", "fabricloader");

	@Override
	public void onInitializeClient() {
		PayloadTypeRegistry.serverboundPlay().register(TicketPayload.TYPE, TicketPayload.CODEC);
		PayloadTypeRegistry.clientboundPlay().register(CosmeticsPayload.TYPE, CosmeticsPayload.CODEC);

		PayloadTypeRegistry.clientboundPlay().register(InfoPayload.TYPE, InfoPayload.CODEC);
		PayloadTypeRegistry.serverboundPlay().register(SharePayload.TYPE, SharePayload.CODEC);

		ClientPlayNetworking.registerGlobalReceiver(CosmeticsPayload.TYPE,
			(payload, context) -> Cosmetics.receive(payload.json()));
		ClientPlayNetworking.registerGlobalReceiver(InfoPayload.TYPE, (payload, context) -> info(payload.json()));

		ClientPlayConnectionEvents.JOIN.register((handler, sender, client) -> {
			try {
				ClientPlayNetworking.send(new TicketPayload(buildReport(client)));
			} catch (Exception e) {
				LOG.warn("Could not send McLauncher ticket", e);
			}
		});
		ClientPlayConnectionEvents.DISCONNECT.register((handler, client) -> {
			Cosmetics.clear();
			TeamHud.clear();
			RestartTimer.clear();
			Sharing.clear();
		});
		Cosmetics.loadLocal();
		ServerButton.register();
		Advent.register();
		Countdown.register();
		TeamHud.register();
		RestartTimer.register();
		DeathCoords.register();
		Link.register();
		Sharing.register();

		LivingEntityRenderLayerRegistrationCallback.EVENT.register((type, renderer, helper, context) -> {
			if (renderer instanceof AvatarRenderer<?> avatar) helper.register(new HatLayer(avatar));
		});
	}

	/** "mclauncher:info" from the Paper plugin: each key goes to the feature it belongs to. */
	private static void info(String json) {
		try {
			JsonObject o = JsonParser.parseString(json).getAsJsonObject();
			if (o.has("team")) TeamHud.receive(o.get("team"));
			if (o.has("restart")) RestartTimer.receive(o);
			if (o.has("share") || o.has("shareCount") || o.has("view")) Sharing.receive(o);
		} catch (Exception e) {
			LOG.warn("Bad McLauncher info message", e);
		}
	}

	static String buildReport(Minecraft client) throws Exception {
		JsonObject msg = new JsonObject();
		Path ticket = FabricLoader.getInstance().getConfigDir().resolve("mclauncher-ticket.json");
		if (Files.exists(ticket)) {
			msg.add("ticket", JsonParser.parseString(Files.readString(ticket)));
		}

		JsonArray mods = new JsonArray();
		JsonArray jars = new JsonArray();
		for (ModContainer mod : FabricLoader.getInstance().getAllMods()) {
			String id = mod.getMetadata().getId();
			// Only top-level mods: skip built-ins and libraries bundled inside other mods.
			if (BUILT_IN.contains(id) || mod.getContainingMod().isPresent()) continue;
			mods.add(id + "@" + mod.getMetadata().getVersion().getFriendlyString());
			ModOrigin origin = mod.getOrigin();
			if (origin.getKind() != ModOrigin.Kind.PATH) continue;
			for (Path p : origin.getPaths()) {
				JsonObject jar = new JsonObject();
				jar.addProperty("id", id);
				jar.addProperty("sha1", Files.isRegularFile(p) ? sha1(p) : "folder");
				jars.add(jar);
			}
		}
		msg.add("mods", mods);
		msg.add("jars", jars);

		JsonArray packs = new JsonArray();
		JsonArray packFiles = new JsonArray();
		for (String pack : client.getResourcePackRepository().getSelectedIds()) {
			packs.add(pack);
			if (!pack.startsWith("file/")) continue;
			JsonObject f = new JsonObject();
			f.addProperty("id", pack);
			f.addProperty("sha1", AllowedPacks.sha1OfPack(pack));
			packFiles.add(f);
		}
		msg.add("packs", packs);
		msg.add("packFiles", packFiles);

		JsonArray agents = new JsonArray();
		boolean noAttach = false;
		for (String arg : ManagementFactory.getRuntimeMXBean().getInputArguments()) {
			String a = arg.toLowerCase();
			if (a.equals("-xx:+disableattachmechanism")) noAttach = true;
			if (a.startsWith("-javaagent") || a.startsWith("-agentlib") || a.startsWith("-agentpath")
				|| a.startsWith("-xx:+enabledynamicagentloading")) agents.add(arg);
		}
		msg.add("agents", agents);
		// McLauncher starts the game with attaching turned off; other launchers don't.
		msg.addProperty("noAttach", noAttach);
		return msg.toString();
	}

	private static String sha1(Path p) throws Exception {
		MessageDigest md = MessageDigest.getInstance("SHA-1");
		try (InputStream in = Files.newInputStream(p)) {
			byte[] buf = new byte[65536];
			for (int n; (n = in.read(buf)) > 0; ) md.update(buf, 0, n);
		}
		return HexFormat.of().formatHex(md.digest());
	}
}
