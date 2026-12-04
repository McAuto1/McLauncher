// McLauncher's web API on Supabase: advent cases, items, wardrobe, friends' cards and join tickets.
// The same routes McLauncherGuard used to serve, so the launcher only changes its address. Works without
// the Minecraft server. Data lives in the players table; only this function (service role) reads it.
//
// Sign-in works like joining a Minecraft server: McLauncher "joins" a one-time code at Mojang, we ask Mojang
// to confirm. The Minecraft token never reaches us.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CATALOG_URL = "https://raw.githubusercontent.com/McAuto1/McLauncher/main/modpack/cosmetics/catalog.json";
const SLOTS = ["cape", "hat", "name", "trail", "card"];
const SESSION_HOURS = 24;

class ApiError extends Error {
  constructor(readonly code: number, msg: string) { super(msg); }
}
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const now = () => Math.floor(Date.now() / 1000);
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const randomHex = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));
const clean = (u: string) => u.replace(/-/g, "").toLowerCase();
/** A name as an exact, case-insensitive ilike pattern (names can contain _, which ilike treats as a wildcard). */
const exact = (s: string) => s.replace(/[\\%_]/g, (m) => "\\" + m);

// ------------------------------------------------------------------ catalog and season (cached a few minutes)

interface Item { id: string; type: string; rarity: string; enabled?: boolean; secret?: string }
interface CaseType { id: string; when: string; odds: Record<string, number> }
interface Catalog { rarities: { id: string }[]; cases: CaseType[]; specialDays?: string[]; items: Item[] }
let catalogCache: { at: number; data: Catalog; text: string } | null = null;
let settingsCache: { at: number; data: Record<string, string> } | null = null;

async function catalog(): Promise<{ data: Catalog; text: string }> {
  if (catalogCache && Date.now() - catalogCache.at < 5 * 60_000) return catalogCache;
  try {
    const res = await fetch(CATALOG_URL);
    if (!res.ok) throw new Error(String(res.status));
    const text = await res.text();
    catalogCache = { at: Date.now(), data: JSON.parse(text), text };
  } catch {
    if (!catalogCache) throw new ApiError(502, "Couldn't load the item list");
  }
  return catalogCache!;
}

async function settings(): Promise<Record<string, string>> {
  if (settingsCache && Date.now() - settingsCache.at < 60_000) return settingsCache.data;
  const { data } = await db.from("settings").select("key, value");
  const out: Record<string, string> = {};
  for (const r of data ?? []) out[r.key] = r.value;
  settingsCache = { at: Date.now(), data: out };
  return out;
}

async function season() {
  const s = await settings();
  const zone = s.timezone || "Europe/Madrid";
  const [m, d] = (s.advent_start || "12-14").split("-").map(Number);
  const first = new Date(Date.UTC(Number(s.season_year || 2026), m - 1, d));
  const days = Math.max(1, Number(s.advent_days || 28));
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  const last = new Date(first.getTime() + (days - 1) * 86_400_000);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return { zone, firstDoor: iso(first), lastDoor: iso(last), today };
}

function caseForDoor(cat: Catalog, date: string): CaseType {
  const pick = (when: string) => cat.cases.find((c) => c.when === when) ?? cat.cases[0];
  if (cat.specialDays?.includes(date.slice(5))) return pick("special");
  const dow = new Date(date + "T12:00:00Z").getUTCDay();
  if (dow === 0) return pick("sunday");
  if (dow === 6) return pick("saturday");
  return pick("weekday");
}

/** Pick a rarity by the case's odds, then an item of that rarity, preferring ones the player doesn't own. */
function roll(cat: Catalog, type: CaseType, owned: Set<string>): { item: Item; duplicate: boolean } {
  const pool = (rarity: string, exclude: Set<string>) =>
    cat.items.filter((i) => i.enabled !== false && !i.secret && i.rarity === rarity && !exclude.has(i.id));
  const none = new Set<string>();
  const rs = Object.entries(type.odds).filter(([r, w]) => w > 0 && pool(r, none).length);
  const total = rs.reduce((n, [, w]) => n + w, 0);
  if (!total) throw new ApiError(500, `Case ${type.id} has no items`);
  let pick = Math.floor(Math.random() * total);
  let rarity = rs[rs.length - 1][0];
  for (const [r, w] of rs) {
    pick -= w;
    if (pick < 0) { rarity = r; break; }
  }
  let fresh = pool(rarity, owned);
  if (!fresh.length) fresh = rs.flatMap(([r]) => pool(r, owned));
  if (fresh.length) return { item: fresh[Math.floor(Math.random() * fresh.length)], duplicate: false };
  const all = pool(rarity, none);
  return { item: all[Math.floor(Math.random() * all.length)], duplicate: true };
}

// ------------------------------------------------------------------ players and sessions

interface Player {
  uuid: string; name: string | null; last_seen: number; owned: Record<string, number>; doors: Record<string, string>
  bonus: Record<string, number>; equipped: Record<string, string>; paused: string | null; paused_at: number; banned?: string | null
}
interface Session { token: string; uuid: string; name: string; admin: boolean }

async function player(uuid: string, name?: string): Promise<Player> {
  const { data } = await db.from("players").select("*").eq("uuid", uuid).maybeSingle();
  if (data) {
    if (name && data.name !== name) await db.from("players").update({ name }).eq("uuid", uuid);
    return { ...data, name: name ?? data.name } as Player;
  }
  const fresh = { uuid, name: name ?? null };
  const { data: made, error } = await db.from("players").upsert(fresh, { onConflict: "uuid" }).select("*").single();
  if (error) throw new ApiError(500, "Couldn't save the player");
  return made as Player;
}

const publicMe = (p: Player) => ({
  uuid: p.uuid, name: p.name, lastSeen: p.last_seen, owned: p.owned, doors: p.doors, bonus: p.bonus,
  equipped: p.equipped, paused: p.paused ?? undefined, pausedAt: p.paused_at,
});

async function isAdmin(name: string): Promise<boolean> {
  const { data } = await db.from("admin_names").select("name").ilike("name", exact(name)).maybeSingle();
  return !!data;
}

async function session(req: Request): Promise<Session> {
  const h = req.headers.get("x-mcl-session") ?? "";
  if (!h) throw new ApiError(401, "Sign in first");
  const { data } = await db.from("api_sessions").select("token, uuid, name, admin, expires").eq("token", h).maybeSingle();
  if (!data || Date.parse(data.expires) < Date.now()) throw new ApiError(401, "Session expired");
  // Admin can be turned on or off from the admin website at any time.
  const admin = await isAdmin(data.name);
  return { token: data.token, uuid: data.uuid, name: data.name, admin };
}

async function adminSession(req: Request): Promise<Session> {
  const s = await session(req);
  if (!s.admin) throw new ApiError(403, "Only admins can do that");
  return s;
}

// ------------------------------------------------------------------ routes

async function authStart() {
  await db.from("api_nonces").delete().lt("created_at", new Date(Date.now() - 5 * 60_000).toISOString());
  const nonce = randomHex(16);
  const { error } = await db.from("api_nonces").insert({ nonce });
  if (error) throw new ApiError(500, "Couldn't start sign-in");
  return { serverId: nonce };
}

async function authFinish(body: Record<string, unknown>) {
  const name = String(body.name ?? "");
  const nonce = String(body.serverId ?? "");
  if (!/^[A-Za-z0-9_]{1,16}$/.test(name) || !/^[0-9a-f]{32}$/.test(nonce)) throw new ApiError(400, "Missing name or code");
  const { data: used } = await db.from("api_nonces").delete().eq("nonce", nonce).select("created_at");
  if (!used?.length || Date.parse(used[0].created_at) < Date.now() - 120_000) throw new ApiError(401, "Sign-in code expired. Try again.");
  const r = await fetch(`https://sessionserver.mojang.com/session/minecraft/hasJoined?username=${encodeURIComponent(name)}&serverId=${nonce}`);
  if (r.status !== 200) throw new ApiError(401, "Mojang couldn't confirm this account");
  const prof = await r.json() as { id: string; name: string };
  const uuid = clean(prof.id);
  const admin = await isAdmin(prof.name);
  const token = randomHex(24);
  await db.from("api_sessions").delete().lt("expires", new Date().toISOString());
  await db.from("api_sessions").insert({ token, uuid, name: prof.name, admin, expires: new Date(Date.now() + SESSION_HOURS * 3600_000).toISOString() });
  await player(uuid, prof.name);
  await db.from("players").update({ last_seen: now() }).eq("uuid", uuid);
  return { token, uuid, name: prof.name, admin };
}

async function me(s: Session) {
  const p = await player(s.uuid, s.name);
  return { ...publicMe(p), admin: s.admin, today: (await season()).today };
}

async function hmacHex(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg))));
}

/** The newest McLauncher on GitHub Releases (from the updater's latest.yml), cached for 5 minutes. Null if unknown. */
let latestCache: { at: number; version: string | null } | null = null;
async function latestLauncher(): Promise<string | null> {
  if (latestCache && Date.now() - latestCache.at < 5 * 60_000) return latestCache.version;
  let version: string | null = null;
  try {
    const res = await fetch("https://github.com/McAuto1/McLauncher/releases/latest/download/latest.yml", { signal: AbortSignal.timeout(5000) });
    if (res.ok) version = (await res.text()).match(/^version:\s*['"]?([\d.]+)/m)?.[1] ?? null;
  } catch { /* GitHub down: don't lock anyone out */ }
  latestCache = { at: Date.now(), version };
  return version;
}
const older = (a: string, b: string) => {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
  return false;
};

/** The join ticket. Signed with the secret the Minecraft server also has (settings.ticket_secret). */
async function ticket(s: Session, body: Record<string, unknown>, version: string) {
  // Only the latest McLauncher can join (it reads its version from the x-mcl-version header).
  const latest = await latestLauncher();
  if (latest && older(/^\d+(\.\d+)*$/.test(version) ? version : "0", latest)) {
    throw new ApiError(426, `Update McLauncher to ${latest} to play.`);
  }
  const modpack = String(body.modpack ?? "");
  if (!modpack || modpack.length > 40) throw new ApiError(400, "Missing modpack version");
  const p = await player(s.uuid, s.name);
  if (p.banned) throw new ApiError(403, `This account is banned from La Gran Serie (${p.banned}).`);
  if (p.paused) throw new ApiError(423, `This account is paused (${p.paused}). Ask an admin to unpause it.`);
  const secret = (await settings()).ticket_secret;
  if (!secret) throw new ApiError(503, "Join tickets aren't set up yet");
  const issued = now();
  await db.from("players").update({ last_seen: issued }).eq("uuid", s.uuid);
  return { v: 1, uuid: s.uuid, issued, modpack, sig: await hmacHex(secret, `1|${s.uuid}|${issued}|${modpack}`) };
}

async function open(s: Session, body: Record<string, unknown>) {
  const { data: cat } = await catalog();
  const sea = await season();
  const p = await player(s.uuid, s.name);
  const door = typeof body.door === "string" ? body.door : null;
  const bonus = typeof body.bonus === "string" ? body.bonus : null;
  let type: CaseType | undefined;
  if (door) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(door)) throw new ApiError(400, "Bad door");
    if (door < sea.firstDoor || door > sea.lastDoor) throw new ApiError(400, "That isn't an advent door");
    if (door > sea.today) throw new ApiError(403, "This door isn't open yet");
    if (p.doors[door]) throw new ApiError(409, "You already opened this door");
    type = caseForDoor(cat, door);
  } else if (bonus) {
    type = cat.cases.find((c) => c.id === bonus);
    if (!type || (p.bonus[bonus] ?? 0) <= 0) throw new ApiError(403, "You have no case like that");
  } else {
    throw new ApiError(400, "Pick a door or a bonus case");
  }
  const r = roll(cat, type, new Set(Object.keys(p.owned)));
  const { data: res, error } = await db.rpc("api_open_commit", { p_uuid: s.uuid, p_door: door, p_bonus: bonus, p_item: r.item.id, p_now: now() });
  if (error) throw new ApiError(500, "Couldn't open the case");
  if (res === "opened") throw new ApiError(409, "You already opened this door");
  if (res === "none") throw new ApiError(403, "You have no case like that");
  return { item: r.item.id, case: type.id, duplicate: r.duplicate };
}

async function equip(s: Session, body: Record<string, unknown>) {
  const slot = String(body.slot ?? "");
  const item = body.item == null ? null : String(body.item);
  if (!SLOTS.includes(slot)) throw new ApiError(400, "Unknown slot");
  const p = await player(s.uuid, s.name);
  const equipped = { ...p.equipped };
  if (item === null) delete equipped[slot];
  else {
    const it = (await catalog()).data.items.find((i) => i.id === item);
    if (!it || it.type !== slot) throw new ApiError(400, "That item doesn't go there");
    if (!p.owned[item]) throw new ApiError(403, "You don't own that");
    equipped[slot] = item;
  }
  await db.from("players").update({ equipped }).eq("uuid", s.uuid);
  return equipped;
}

/** Everyone's public card: name, equipped items, item count and best rarity. No sign-in needed. */
async function players() {
  const { data: cat } = await catalog();
  const order = cat.rarities.map((r) => r.id);
  const rarityOf = new Map(cat.items.map((i) => [i.id, i.rarity]));
  const { data } = await db.from("players").select("uuid, name, last_seen, owned, equipped, banned").not("name", "is", null);
  return {
    players: (data ?? []).map((d) => {
      let best = -1;
      for (const id of Object.keys(d.owned ?? {})) best = Math.max(best, order.indexOf(rarityOf.get(id) ?? ""));
      return {
        // Items taken out of the catalog don't count and aren't worn.
        uuid: d.uuid, name: d.name, items: Object.keys(d.owned ?? {}).filter((id) => rarityOf.has(id)).length,
        equipped: Object.fromEntries(Object.entries(d.equipped ?? {}).filter(([, id]) => rarityOf.has(String(id)))),
        best: best >= 0 ? order[best] : undefined, online: false, lastSeen: d.last_seen,
        // The Minecraft server kicks banned players (McLauncherGuard reads this list).
        ...(d.banned ? { banned: true } : {}),
      };
    }),
  };
}

/** A player by name or uuid. Not seen yet: look the name up at Mojang so admins can give things before a first sign-in. */
async function target(body: Record<string, unknown>): Promise<Player> {
  const who = String(body.player ?? "").trim();
  if (!who) throw new ApiError(400, "Who?");
  const { data } = await db.from("players").select("*").ilike("name", exact(who)).maybeSingle();
  if (data) return data as Player;
  if (/^[0-9a-fA-F-]{32,36}$/.test(who)) {
    const { data: byId } = await db.from("players").select("*").eq("uuid", clean(who)).maybeSingle();
    if (byId) return byId as Player;
  }
  const r = await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(who)}`);
  if (r.status !== 200) throw new ApiError(404, `No Minecraft player called ${who}`);
  const prof = await r.json() as { id: string; name: string };
  return player(clean(prof.id), prof.name);
}

async function grant(body: Record<string, unknown>) {
  const caseId = String(body.case ?? "");
  if (!(await catalog()).data.cases.some((c) => c.id === caseId)) throw new ApiError(400, "Unknown case");
  const count = Number(body.count ?? 1);
  if (!Number.isInteger(count) || count < 1 || count > 50) throw new ApiError(400, "Give 1 to 50 cases");
  const p = await target(body);
  const bonus = { ...p.bonus, [caseId]: (p.bonus[caseId] ?? 0) + count };
  await db.from("players").update({ bonus }).eq("uuid", p.uuid);
  return { player: p.name, bonus };
}

async function give(body: Record<string, unknown>) {
  const item = String(body.item ?? "");
  if (!(await catalog()).data.items.some((i) => i.id === item)) throw new ApiError(400, "Unknown item");
  const p = await target(body);
  if (!p.owned[item]) await db.from("players").update({ owned: { ...p.owned, [item]: now() } }).eq("uuid", p.uuid);
  return { player: p.name, item };
}

/** A secret found in McLauncher: gives the item that belongs to it, once. */
async function secret(s: Session, body: Record<string, unknown>) {
  const id = String(body.id ?? "");
  if (!/^[a-z]{1,20}$/.test(id)) throw new ApiError(400, "Unknown secret");
  const item = (await catalog()).data.items.find((i) => i.secret === id && i.enabled !== false);
  if (!item) throw new ApiError(404, "Unknown secret");
  const p = await player(s.uuid, s.name);
  if (p.owned[item.id]) return { item: item.id, fresh: false };
  await db.from("players").update({ owned: { ...p.owned, [item.id]: now() } }).eq("uuid", s.uuid);
  return { item: item.id, fresh: true };
}

/** McLauncher caught this player changing the game's files. Pause the account until an admin looks at it. */
async function report(s: Session, body: Record<string, unknown>) {
  const reason = String(body.reason ?? "").replace(/[\p{Cc}]/gu, " ").trim();
  if (!reason) throw new ApiError(400, "Missing reason");
  const p = await player(s.uuid, s.name);
  if (!p.paused) await db.from("players").update({ paused: `McLauncher: ${reason}`.slice(0, 400), paused_at: now() }).eq("uuid", s.uuid);
  return { paused: true };
}

async function pausedList() {
  const { data } = await db.from("players").select("uuid, name, paused, paused_at").not("paused", "is", null);
  return { players: (data ?? []).map((d) => ({ name: d.name ?? d.uuid, reason: d.paused, at: d.paused_at })) };
}

async function unpause(body: Record<string, unknown>) {
  const who = String(body.player ?? "").trim();
  if (!who) throw new ApiError(400, "Who?");
  let { data } = await db.from("players").select("uuid, name").ilike("name", exact(who)).maybeSingle();
  if (!data && /^[0-9a-fA-F-]{32,36}$/.test(who)) ({ data } = await db.from("players").select("uuid, name").eq("uuid", clean(who)).maybeSingle());
  if (!data) throw new ApiError(404, `No McLauncher player called ${who}`);
  await db.from("players").update({ paused: null, paused_at: 0 }).eq("uuid", data.uuid);
  return { player: data.name };
}

async function readBody(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > 16 * 1024) throw new ApiError(413, "Request too big");
  if (!text) return {};
  try { return JSON.parse(text); } catch { throw new ApiError(400, "Bad JSON"); }
}

Deno.serve(async (req) => {
  try {
    const path = new URL(req.url).pathname.replace(/^.*?\/api\//, "/api/");
    const route = `${req.method} ${path}`;
    switch (route) {
      case "GET /api/ping": return json({ ok: true, ...(await season()) });
      case "GET /api/catalog": return new Response((await catalog()).text, { headers: { "Content-Type": "application/json; charset=utf-8" } });
      case "GET /api/players": return json(await players());
      case "POST /api/auth/start": return json(await authStart());
      case "POST /api/auth/finish": return json(await authFinish(await readBody(req)));
      case "GET /api/me": return json(await me(await session(req)));
      case "POST /api/ticket": return json(await ticket(await session(req), await readBody(req), req.headers.get("x-mcl-version") ?? ""));
      case "POST /api/open": return json(await open(await session(req), await readBody(req)));
      case "POST /api/secret": return json(await secret(await session(req), await readBody(req)));
      case "POST /api/equip": return json(await equip(await session(req), await readBody(req)));
      case "POST /api/report": return json(await report(await session(req), await readBody(req)));
      case "POST /api/admin/grant": await adminSession(req); return json(await grant(await readBody(req)));
      case "POST /api/admin/give": await adminSession(req); return json(await give(await readBody(req)));
      case "GET /api/admin/paused": await adminSession(req); return json(await pausedList());
      case "POST /api/admin/unpause": await adminSession(req); return json(await unpause(await readBody(req)));
      default: throw new ApiError(404, "Not found");
    }
  } catch (e) {
    if (e instanceof ApiError) return json({ error: e.message }, e.code);
    console.error(e);
    return json({ error: "Server error" }, 500);
  }
});
