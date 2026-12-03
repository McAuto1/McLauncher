// McLauncher chat sign-in. Works like joining a Minecraft server: the launcher tells Mojang it is "joining"
// a one-time code, then this function asks Mojang to confirm. No Minecraft token ever reaches us.
// Returns a normal Supabase session for that Minecraft account.
//
//   POST { step: "start" }                       -> { serverId }
//   POST { step: "finish", name, serverId }      -> { access_token, refresh_token, expires_at, profile }
//
// Test profiles (admins only, the caller's own chat session in Authorization):
//   POST { step: "test", name }                  -> same as finish, for a made-up player with a Test tag
//   POST { step: "test-delete", name }           -> { ok: true }
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const anon = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

const dashed = (u: string) => `${u.slice(0, 8)}-${u.slice(8, 12)}-${u.slice(12, 16)}-${u.slice(16, 20)}-${u.slice(20)}`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let body: { step?: string; name?: string; serverId?: string };
  try { body = await req.json(); } catch { return json({ error: "Bad JSON" }, 400); }

  if (body.step === "start") {
    const bytes = crypto.getRandomValues(new Uint8Array(15));
    const serverId = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    // Old codes are useless after a couple of minutes.
    await admin.from("auth_challenges").delete().lt("created_at", new Date(Date.now() - 5 * 60_000).toISOString());
    const { error } = await admin.from("auth_challenges").insert({ server_id: serverId });
    if (error) return json({ error: "Couldn't start sign-in" }, 500);
    return json({ serverId });
  }

  if (body.step === "test" || body.step === "test-delete") return test(req, body.step, String(body.name ?? ""));
  if (body.step !== "finish") return json({ error: "Unknown step" }, 400);
  const name = String(body.name ?? "");
  const serverId = String(body.serverId ?? "");
  if (!/^[A-Za-z0-9_]{1,16}$/.test(name) || !/^[0-9a-f]{30}$/.test(serverId)) return json({ error: "Bad sign-in" }, 400);

  // Each code works once, for two minutes.
  const { data: used } = await admin.from("auth_challenges").delete().eq("server_id", serverId).select("created_at");
  if (!used?.length || Date.parse(used[0].created_at) < Date.now() - 2 * 60_000) return json({ error: "Sign-in expired, try again" }, 401);

  const mojang = await fetch(
    `https://sessionserver.mojang.com/session/minecraft/hasJoined?username=${encodeURIComponent(name)}&serverId=${serverId}`,
  );
  if (mojang.status !== 200) return json({ error: "Mojang didn't confirm this account" }, 401);
  const who = await mojang.json() as { id: string; name: string };
  const mcUuid = dashed(who.id);

  const { data: isAdmin } = await admin.from("admin_names").select("name").ilike("name", who.name).maybeSingle();
  let { data: profile } = await admin.from("profiles").select("id").eq("mc_uuid", mcUuid).maybeSingle();
  const email = `${who.id}@players.mclauncher.invalid`;
  if (!profile) {
    const { data: created, error } = await admin.auth.admin.createUser({
      email, email_confirm: true, user_metadata: { mc_uuid: mcUuid, name: who.name },
    });
    if (error || !created.user) return json({ error: "Couldn't create the chat account" }, 500);
    const { error: pe } = await admin.from("profiles").insert({ id: created.user.id, mc_uuid: mcUuid, name: who.name, admin: !!isAdmin });
    if (pe) return json({ error: "Couldn't create the chat profile" }, 500);
    profile = { id: created.user.id };
  } else {
    await admin.from("profiles").update({ name: who.name, admin: !!isAdmin, last_seen: new Date().toISOString() }).eq("id", profile.id);
  }

  return session(email, { id: profile.id, mc_uuid: mcUuid, name: who.name, admin: !!isAdmin, test: false });
});

/** Turn a confirmed account into a session without sending any email. */
async function session(email: string, profile: Record<string, unknown>): Promise<Response> {
  const { data: link, error: le } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (le || !link?.properties?.hashed_token) return json({ error: "Couldn't sign in" }, 500);
  const { data: s, error: ve } = await anon.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "email" });
  if (ve || !s.session) return json({ error: "Couldn't sign in" }, 500);
  return json({
    access_token: s.session.access_token,
    refresh_token: s.session.refresh_token,
    expires_at: s.session.expires_at,
    profile,
  });
}

/** Make, sign in to, or delete a test profile. Only a signed-in admin (a real account) can. */
async function test(req: Request, step: string, name: string): Promise<Response> {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: u } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } };
  if (!u.user) return json({ error: "Sign in to the chat first" }, 401);
  const { data: caller } = await admin.from("profiles").select("id, admin, test").eq("id", u.user.id).maybeSingle();
  if (!caller?.admin || caller.test) return json({ error: "Only admins can use test profiles" }, 403);
  if (!/^[A-Za-z0-9_]{1,16}$/.test(name)) return json({ error: "Names use letters, numbers and _ (up to 16)" }, 400);

  const key = name.toLowerCase();
  const mcUuid = `test:${key}`;
  const email = `test-${key}@tests.mclauncher.invalid`;
  const { data: found } = await admin.from("profiles").select("id, owner").eq("mc_uuid", mcUuid).maybeSingle();
  if (found && found.owner !== caller.id) return json({ error: "Another admin already uses that test name" }, 409);

  if (step === "test-delete") {
    // Their channel messages stay (without a profile), their DMs go.
    if (found) await admin.auth.admin.deleteUser(found.id);
    return json({ ok: true });
  }

  let id = found?.id as string | undefined;
  if (!id) {
    const { data: created, error } = await admin.auth.admin.createUser({
      email, email_confirm: true, user_metadata: { mc_uuid: mcUuid, name, test: true },
    });
    if (error || !created.user) return json({ error: "Couldn't create the test account" }, 500);
    const { error: pe } = await admin.from("profiles").insert({ id: created.user.id, mc_uuid: mcUuid, name, admin: false, test: true, owner: caller.id });
    if (pe) return json({ error: "Couldn't create the test profile" }, 500);
    id = created.user.id;
  } else {
    await admin.from("profiles").update({ name, last_seen: new Date().toISOString() }).eq("id", id);
  }
  return session(email, { id, mc_uuid: mcUuid, name, admin: false, test: true });
}
