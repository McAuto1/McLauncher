package com.mcauto.mclauncher.guard;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.HashSet;

/**
 * modpack/cosmetics/catalog.json: items, rarities and cases. Shared with McLauncher and the companion mod.
 * No Bukkit imports so it can be unit tested.
 */
public final class Catalog {
	public record Item(String id, String type, String rarity, boolean enabled, JsonObject raw) {}
	public record CaseType(String id, String when, Map<String, Integer> odds) {}

	public static final List<String> SLOTS = List.of("cape", "hat", "name", "trail", "card");

	public final String json;
	public final Map<String, Item> items = new LinkedHashMap<>();
	public final Map<String, CaseType> cases = new LinkedHashMap<>();
	public final List<String> rarities = new ArrayList<>();
	public final Set<String> specialDays = new HashSet<>();

	public Catalog(String json) {
		this.json = json;
		JsonObject root = JsonParser.parseString(json).getAsJsonObject();
		for (JsonElement e : root.getAsJsonArray("rarities")) rarities.add(e.getAsJsonObject().get("id").getAsString());
		for (JsonElement e : root.getAsJsonArray("cases")) {
			JsonObject c = e.getAsJsonObject();
			Map<String, Integer> odds = new LinkedHashMap<>();
			for (Map.Entry<String, JsonElement> o : c.getAsJsonObject("odds").entrySet()) odds.put(o.getKey(), o.getValue().getAsInt());
			cases.put(c.get("id").getAsString(), new CaseType(c.get("id").getAsString(), c.get("when").getAsString(), odds));
		}
		JsonArray days = root.getAsJsonArray("specialDays");
		if (days != null) for (JsonElement d : days) specialDays.add(d.getAsString());
		for (JsonElement e : root.getAsJsonArray("items")) {
			JsonObject i = e.getAsJsonObject();
			boolean enabled = !i.has("enabled") || i.get("enabled").getAsBoolean();
			items.put(i.get("id").getAsString(), new Item(i.get("id").getAsString(), i.get("type").getAsString(), i.get("rarity").getAsString(), enabled, i));
		}
	}

	public Item item(String id) { return id == null ? null : items.get(id); }

	public CaseType caseFor(String when) {
		for (CaseType c : cases.values()) if (c.when().equals(when)) return c;
		return cases.values().iterator().next();
	}
}
