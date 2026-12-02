package com.mcauto.mclauncher;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayNetworking;
import net.fabricmc.fabric.api.networking.v1.PayloadTypeRegistry;
import net.fabricmc.loader.api.FabricLoader;
import net.fabricmc.loader.api.ModContainer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Set;

/**
 * On every server join, send the McLauncher ticket plus the list of loaded mods.
 * The Paper plugin kicks players who don't send a valid one.
 */
public class Companion implements ClientModInitializer {
	private static final Logger LOG = LoggerFactory.getLogger("mclauncher");
	private static final Set<String> BUILT_IN = Set.of("minecraft", "java", "fabricloader");

	@Override
	public void onInitializeClient() {
		PayloadTypeRegistry.serverboundPlay().register(TicketPayload.TYPE, TicketPayload.CODEC);
		ClientPlayConnectionEvents.JOIN.register((handler, sender, client) -> {
			try {
				ClientPlayNetworking.send(new TicketPayload(buildMessage()));
			} catch (Exception e) {
				LOG.warn("Could not send McLauncher ticket", e);
			}
		});
	}

	private static String buildMessage() throws Exception {
		JsonObject msg = new JsonObject();
		Path ticket = FabricLoader.getInstance().getConfigDir().resolve("mclauncher-ticket.json");
		if (Files.exists(ticket)) {
			msg.add("ticket", JsonParser.parseString(Files.readString(ticket)));
		}
		JsonArray mods = new JsonArray();
		for (ModContainer mod : FabricLoader.getInstance().getAllMods()) {
			String id = mod.getMetadata().getId();
			// Only top-level mods: skip built-ins and libraries bundled inside other mods.
			if (BUILT_IN.contains(id) || mod.getContainingMod().isPresent()) continue;
			mods.add(id + "@" + mod.getMetadata().getVersion().getFriendlyString());
		}
		msg.add("mods", mods);
		return msg.toString();
	}
}
