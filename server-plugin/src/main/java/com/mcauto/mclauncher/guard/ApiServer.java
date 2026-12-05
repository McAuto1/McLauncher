package com.mcauto.mclauncher.guard;

import com.google.gson.Gson;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HexFormat;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.function.Supplier;
import java.util.logging.Logger;

/**
 * McLauncher's web API on the extra port: sign-in, server-signed join tickets, advent cases, items, equipping.
 *
 * Sign-in works like joining a real server: McLauncher asks for a one-time code, tells Mojang's session server
 * "I'm joining with this code" using the player's own access token, and we ask Mojang whether that player really did.
 * The access token never reaches this server.
 */
public final class ApiServer {
	public interface Hooks {
		/** Equipped items changed for this player (uuid without dashes). Called off the main thread. */
		void equippedChanged(String uuid);
		boolean isOnline(String uuid);
		/** This account was just paused: kick the player if they are online. Called off the main thread. */
		void paused(String uuid, String reason);
		/** An admin used McLauncher's dev tools (give cases or items, unpause): goes to the admin log. */
		default void adminAction(String publicText, String privateText) {}
	}

	private record Session(String uuid, String name, boolean admin, long expires) {}
	private record Window(long start, int count) {}

	private static final Gson GSON = new Gson();
	private static final long NONCE_TTL = 120, SESSION_TTL = 24 * 3600;

	private final Logger log;
	private final Store store;
	private final Supplier<Catalog> catalog;
	private final Supplier<Cases> cases;
	private final Supplier<String> ticketSecret;
	private final Set<String> admins;
	private final ZoneId zone;
	private final Hooks hooks;
	private final SecureRandom random = new SecureRandom();
	private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(8)).build();
	private final Map<String, Long> nonces = new ConcurrentHashMap<>();
	private final Map<String, Session> sessions = new ConcurrentHashMap<>();
	private final Map<String, Window> rate = new ConcurrentHashMap<>();
	private HttpServer server;

	public ApiServer(Logger log, Store store, Supplier<Catalog> catalog, Supplier<Cases> cases, Supplier<String> ticketSecret,
	                 Set<String> admins, ZoneId zone, Hooks hooks) {
		this.log = log;
		this.store = store;
		this.catalog = catalog;
		this.cases = cases;
		this.ticketSecret = ticketSecret;
		this.admins = admins;
		this.zone = zone;
		this.hooks = hooks;
	}

	public void start(String host, int port) throws IOException {
		server = HttpServer.create(new InetSocketAddress(host, port), 32);
		server.setExecutor(Executors.newFixedThreadPool(4));
		server.createContext("/api/", this::handle);
		server.start();
		if (port != 0) log.info("McLauncher API listening on port " + port);
	}

	/** The port the API really listens on (useful when started on port 0). */
	public int port() { return server.getAddress().getPort(); }

	public void stop() {
		if (server != null) server.stop(0);
	}

	private LocalDate today() { return LocalDate.now(zone); }
	private static long now() { return Instant.now().getEpochSecond(); }

	private String token() {
		byte[] b = new byte[24];
		random.nextBytes(b);
		return HexFormat.of().formatHex(b);
	}

	// ------------------------------------------------------------------ routing

	private void handle(HttpExchange ex) throws IOException {
		try (ex) {
			if (!allow(ex)) {
				send(ex, 429, error("Too many requests. Wait a minute."));
				return;
			}
			String path = ex.getRequestURI().getPath();
			String method = ex.getRequestMethod();
			JsonObject res = switch (method + " " + path) {
				case "GET /api/ping" -> ping();
				case "GET /api/catalog" -> JsonParser.parseString(catalog.get().json).getAsJsonObject();
				case "GET /api/players" -> players();
				case "POST /api/auth/start" -> authStart();
				case "POST /api/auth/finish" -> authFinish(body(ex));
				case "GET /api/me" -> me(session(ex));
				case "POST /api/ticket" -> ticket(session(ex), body(ex));
				case "POST /api/open" -> open(session(ex), body(ex));
				case "POST /api/equip" -> equip(session(ex), body(ex));
				case "POST /api/admin/grant" -> grant(admin(ex), body(ex));
				case "POST /api/admin/give" -> give(admin(ex), body(ex));
				case "POST /api/report" -> report(session(ex), body(ex));
				case "GET /api/admin/paused" -> pausedList(admin(ex));
				case "POST /api/admin/unpause" -> unpause(admin(ex), body(ex));
				default -> throw new ApiError(404, "Not found");
			};
			send(ex, 200, res);
		} catch (ApiError e) {
			send(ex, e.code, error(e.getMessage()));
		} catch (RuntimeException e) {
			log.warning("McLauncher API error: " + e);
			send(ex, 500, error("Server error"));
		}
	}

	private static final class ApiError extends RuntimeException {
		final int code;
		ApiError(int code, String msg) { super(msg); this.code = code; }
	}

	private boolean allow(HttpExchange ex) {
		InetSocketAddress from = ex.getRemoteAddress();
		// Requests that came in through the shared Minecraft port arrive from 127.0.0.1: use the player's real IP.
		String ip = from.getAddress().isLoopbackAddress()
			? ApiBridge.REAL_IP.getOrDefault(from.getPort(), "local")
			: from.getAddress().getHostAddress();
		long minute = now() / 60;
		Window w = rate.compute(ip, (k, old) -> old == null || old.start != minute ? new Window(minute, 1) : new Window(minute, old.count + 1));
		if (rate.size() > 5000) rate.clear();
		return w.count <= 120;
	}

	private static JsonObject body(HttpExchange ex) throws IOException {
		try (InputStream in = ex.getRequestBody()) {
			byte[] data = in.readNBytes(16 * 1024 + 1);
			if (data.length > 16 * 1024) throw new ApiError(413, "Request too big");
			if (data.length == 0) return new JsonObject();
			try {
				return JsonParser.parseString(new String(data, StandardCharsets.UTF_8)).getAsJsonObject();
			} catch (RuntimeException e) {
				throw new ApiError(400, "Bad JSON");
			}
		}
	}

	private static void send(HttpExchange ex, int code, JsonObject body) throws IOException {
		byte[] data = GSON.toJson(body).getBytes(StandardCharsets.UTF_8);
		ex.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
		ex.getResponseHeaders().set("Cache-Control", "no-store");
		ex.sendResponseHeaders(code, data.length);
		try (OutputStream out = ex.getResponseBody()) {
			out.write(data);
		}
	}

	private static JsonObject error(String msg) {
		JsonObject o = new JsonObject();
		o.addProperty("error", msg);
		return o;
	}

	private static String str(JsonObject o, String key) {
		JsonElement e = o.get(key);
		return e == null || e.isJsonNull() ? null : e.getAsString();
	}

	// ------------------------------------------------------------------ auth

	private Session session(HttpExchange ex) {
		String h = ex.getRequestHeaders().getFirst("Authorization");
		if (h == null || !h.startsWith("Bearer ")) throw new ApiError(401, "Sign in first");
		Session s = sessions.get(h.substring(7));
		if (s == null || s.expires < now()) throw new ApiError(401, "Session expired");
		return s;
	}

	private Session admin(HttpExchange ex) {
		Session s = session(ex);
		if (!s.admin) throw new ApiError(403, "Only admins can do that");
		return s;
	}

	private JsonObject authStart() {
		long t = now();
		nonces.values().removeIf(exp -> exp < t);
		if (nonces.size() > 2000) throw new ApiError(429, "Busy, try again");
		String nonce = token().substring(0, 32);
		nonces.put(nonce, t + NONCE_TTL);
		JsonObject o = new JsonObject();
		o.addProperty("serverId", nonce);
		return o;
	}

	private JsonObject authFinish(JsonObject body) {
		String name = str(body, "name");
		String nonce = str(body, "serverId");
		if (name == null || nonce == null || !name.matches("[A-Za-z0-9_]{1,16}")) throw new ApiError(400, "Missing name or code");
		Long exp = nonces.remove(nonce);
		if (exp == null || exp < now()) throw new ApiError(401, "Sign-in code expired. Try again.");
		JsonObject profile;
		try {
			String url = "https://sessionserver.mojang.com/session/minecraft/hasJoined?username="
				+ URLEncoder.encode(name, StandardCharsets.UTF_8) + "&serverId=" + URLEncoder.encode(nonce, StandardCharsets.UTF_8);
			HttpResponse<String> r = http.send(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(10)).GET().build(), HttpResponse.BodyHandlers.ofString());
			if (r.statusCode() != 200 || r.body().isBlank()) throw new ApiError(401, "Mojang couldn't confirm this account");
			profile = JsonParser.parseString(r.body()).getAsJsonObject();
		} catch (IOException | InterruptedException e) {
			throw new ApiError(502, "Mojang's session server didn't answer");
		}
		String uuid = Store.clean(profile.get("id").getAsString());
		String realName = profile.get("name").getAsString();
		boolean admin = admins.stream().anyMatch(a -> a.equalsIgnoreCase(realName));
		String token = token();
		sessions.values().removeIf(s -> s.expires < now());
		sessions.put(token, new Session(uuid, realName, admin, now() + SESSION_TTL));
		Store.PlayerData d = store.get(uuid, realName);
		d.lastSeen = now();
		store.save(d);
		JsonObject o = new JsonObject();
		o.addProperty("token", token);
		o.addProperty("uuid", uuid);
		o.addProperty("name", realName);
		o.addProperty("admin", admin);
		return o;
	}

	// ------------------------------------------------------------------ player endpoints

	private JsonObject ping() {
		JsonObject o = new JsonObject();
		o.addProperty("ok", true);
		o.addProperty("today", today().toString());
		o.addProperty("firstDoor", cases.get().firstDoor().toString());
		o.addProperty("lastDoor", cases.get().lastDoor().toString());
		o.addProperty("zone", zone.getId());
		return o;
	}

	private JsonObject me(Session s) {
		Store.PlayerData d = store.get(s.uuid, s.name);
		JsonObject o = GSON.toJsonTree(d).getAsJsonObject();
		o.addProperty("admin", s.admin);
		o.addProperty("today", today().toString());
		return o;
	}

	/** The join ticket, signed with a secret that only this server knows. */
	private JsonObject ticket(Session s, JsonObject body) {
		String modpack = str(body, "modpack");
		if (modpack == null || modpack.length() > 40) throw new ApiError(400, "Missing modpack version");
		Store.PlayerData d = store.get(s.uuid, s.name);
		if (d.paused != null) throw new ApiError(423, "This account is paused (" + d.paused + "). Ask an admin to unpause it.");
		long issued = now();
		JsonObject t = new JsonObject();
		t.addProperty("v", 1);
		t.addProperty("uuid", s.uuid);
		t.addProperty("issued", issued);
		t.addProperty("modpack", modpack);
		t.addProperty("sig", TicketVerifier.sign(ticketSecret.get(), "1|" + s.uuid + "|" + issued + "|" + modpack));
		return t;
	}

	private JsonObject open(Session s, JsonObject body) {
		Catalog cat = catalog.get();
		Cases cs = cases.get();
		Store.PlayerData d = store.get(s.uuid, s.name);
		String door = str(body, "door");
		String bonus = str(body, "bonus");
		Catalog.CaseType type;
		synchronized (store) {
			if (door != null) {
				LocalDate date;
				try {
					date = LocalDate.parse(door);
				} catch (RuntimeException e) {
					throw new ApiError(400, "Bad door");
				}
				if (!cs.isDoor(date)) throw new ApiError(400, "That isn't an advent door");
				if (date.isAfter(today())) throw new ApiError(403, "This door isn't open yet");
				if (d.doors.containsKey(door)) throw new ApiError(409, "You already opened this door");
				type = cs.caseForDoor(date);
			} else if (bonus != null) {
				type = cat.cases.get(bonus);
				if (type == null || d.bonus.getOrDefault(bonus, 0) <= 0) throw new ApiError(403, "You have no case like that");
			} else {
				throw new ApiError(400, "Pick a door or a bonus case");
			}
			Cases.Roll roll = cs.roll(type, d.owned.keySet(), random);
			d.owned.putIfAbsent(roll.item().id(), now());
			if (door != null) d.doors.put(door, roll.item().id());
			else d.bonus.merge(bonus, -1, Integer::sum);
			store.save(d);
			log.info(s.name + " opened a " + type.id() + " case: " + roll.item().id() + (roll.duplicate() ? " (duplicate)" : ""));
			JsonObject o = new JsonObject();
			o.addProperty("item", roll.item().id());
			o.addProperty("case", type.id());
			o.addProperty("duplicate", roll.duplicate());
			return o;
		}
	}

	private JsonObject equip(Session s, JsonObject body) {
		String slot = str(body, "slot");
		String item = str(body, "item");
		if (!Catalog.SLOTS.contains(slot)) throw new ApiError(400, "Unknown slot");
		Store.PlayerData d = store.get(s.uuid, s.name);
		synchronized (store) {
			if (item == null) d.equipped.remove(slot);
			else {
				Catalog.Item it = catalog.get().item(item);
				if (it == null || !it.type().equals(slot)) throw new ApiError(400, "That item doesn't go there");
				if (!d.owned.containsKey(item)) throw new ApiError(403, "You don't own that");
				d.equipped.put(slot, item);
			}
			store.save(d);
		}
		hooks.equippedChanged(s.uuid);
		return GSON.toJsonTree(d.equipped).getAsJsonObject();
	}

	/** Everyone's public card: name, equipped items, item count and best rarity. No auth needed. */
	private JsonObject players() {
		Catalog cat = catalog.get();
		JsonArray list = new JsonArray();
		for (Store.PlayerData d : store.all()) {
			if (d.name == null) continue;
			JsonObject p = new JsonObject();
			p.addProperty("uuid", d.uuid);
			p.addProperty("name", d.name);
			p.add("equipped", GSON.toJsonTree(d.equipped));
			p.addProperty("items", d.owned.size());
			int best = -1;
			for (String id : d.owned.keySet()) {
				Catalog.Item it = cat.item(id);
				if (it != null) best = Math.max(best, cat.rarities.indexOf(it.rarity()));
			}
			if (best >= 0) p.addProperty("best", cat.rarities.get(best));
			p.addProperty("online", hooks.isOnline(d.uuid));
			p.addProperty("lastSeen", d.lastSeen);
			list.add(p);
		}
		JsonObject o = new JsonObject();
		o.add("players", list);
		return o;
	}

	// ------------------------------------------------------------------ admin

	private Store.PlayerData target(JsonObject body) {
		String who = str(body, "player");
		if (who == null) throw new ApiError(400, "Who?");
		Store.PlayerData d = store.findByName(who);
		if (d == null && who.matches("[0-9a-fA-F-]{32,36}")) d = store.find(who);
		if (d == null) {
			// Not seen yet: look the name up at Mojang so you can give cases before someone's first login.
			try {
				HttpResponse<String> r = http.send(HttpRequest.newBuilder(URI.create("https://api.mojang.com/users/profiles/minecraft/"
					+ URLEncoder.encode(who, StandardCharsets.UTF_8))).GET().build(), HttpResponse.BodyHandlers.ofString());
				if (r.statusCode() != 200) throw new ApiError(404, "No Minecraft player called " + who);
				JsonObject p = JsonParser.parseString(r.body()).getAsJsonObject();
				d = store.get(p.get("id").getAsString(), p.get("name").getAsString());
			} catch (IOException | InterruptedException e) {
				throw new ApiError(502, "Couldn't reach Mojang to find " + who);
			}
		}
		return d;
	}

	private JsonObject grant(Session admin, JsonObject body) {
		String caseId = str(body, "case");
		if (catalog.get().cases.get(caseId) == null) throw new ApiError(400, "Unknown case");
		int count = body.has("count") ? body.get("count").getAsInt() : 1;
		if (count < 1 || count > 50) throw new ApiError(400, "Give 1 to 50 cases");
		Store.PlayerData d = target(body);
		synchronized (store) {
			d.bonus.merge(caseId, count, Integer::sum);
			store.save(d);
		}
		log.info(admin.name + " gave " + count + " " + caseId + " case(s) to " + d.name);
		hooks.adminAction(admin.name + " gave " + count + " " + caseId + " case(s) to " + d.name + " (McLauncher dev tools)", null);
		JsonObject o = new JsonObject();
		o.addProperty("player", d.name);
		o.add("bonus", GSON.toJsonTree(d.bonus));
		return o;
	}

	private JsonObject give(Session admin, JsonObject body) {
		String item = str(body, "item");
		if (catalog.get().item(item) == null) throw new ApiError(400, "Unknown item");
		Store.PlayerData d = target(body);
		synchronized (store) {
			d.owned.putIfAbsent(item, now());
			store.save(d);
		}
		log.info(admin.name + " gave " + item + " to " + d.name);
		hooks.adminAction(admin.name + " gave the item " + item + " to " + d.name + " (McLauncher dev tools)", null);
		JsonObject o = new JsonObject();
		o.addProperty("player", d.name);
		o.addProperty("item", item);
		return o;
	}

	// ------------------------------------------------------------------ tampering

	/** McLauncher caught this player changing the game's files. Pause the account until an admin looks at it. */
	private JsonObject report(Session s, JsonObject body) {
		String reason = str(body, "reason");
		if (reason == null || reason.isBlank()) throw new ApiError(400, "Missing reason");
		Store.PlayerData d = store.get(s.uuid, s.name);
		String why = "McLauncher: " + reason.replaceAll("[\\p{Cntrl}]", " ").trim();
		if (store.pause(d, why, now())) {
			log.warning(s.name + " paused. " + why);
			hooks.paused(s.uuid, why);
			hooks.adminAction(null, "McLauncher paused " + s.name + "'s account: " + why);
		}
		JsonObject o = new JsonObject();
		o.addProperty("paused", true);
		return o;
	}

	private JsonObject pausedList(Session admin) {
		JsonArray list = new JsonArray();
		for (Store.PlayerData d : store.all()) {
			if (d.paused == null) continue;
			JsonObject p = new JsonObject();
			p.addProperty("name", d.name == null ? d.uuid : d.name);
			p.addProperty("reason", d.paused);
			p.addProperty("at", d.pausedAt);
			list.add(p);
		}
		JsonObject o = new JsonObject();
		o.add("players", list);
		return o;
	}

	private JsonObject unpause(Session admin, JsonObject body) {
		String who = str(body, "player");
		if (who == null) throw new ApiError(400, "Who?");
		Store.PlayerData d = store.findByName(who);
		if (d == null && who.matches("[0-9a-fA-F-]{32,36}")) d = store.find(who);
		if (d == null) throw new ApiError(404, "No McLauncher player called " + who);
		store.unpause(d);
		log.info(admin.name + " unpaused " + d.name);
		hooks.adminAction(admin.name + " unpaused " + d.name + "'s account (McLauncher dev tools)", null);
		JsonObject o = new JsonObject();
		o.addProperty("player", d.name);
		return o;
	}

	/** For the companion mod and trails: what everyone online has equipped. */
	public static JsonObject equippedOf(Store.PlayerData d) {
		return GSON.toJsonTree(d.equipped).getAsJsonObject();
	}

}
