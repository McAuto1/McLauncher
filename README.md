# McLauncher

The launcher for **La Gran Serie**, a Christmas SMP between friends (Minecraft 26.3, Fabric, Paper).

| Folder | What it is |
|---|---|
| `launcher/` | Electron app. Microsoft sign-in, downloads Java + Minecraft + Fabric, locks the modpack, gets a join ticket from the server, launches straight into the server. Advent cases, Wardrobe, friends' profile cards, dev tools for YesDrip. |
| `companion-mod/` | Fabric client mod. On join it sends the ticket plus a report (mod ids, SHA-1 of every mod jar, selected resource packs, Java agents). Draws everyone's McLauncher capes, hats and name colors in game. Blocks the resource pack screen. Adds the **La Gran Serie** button to the title screen and paints the menus in the launcher's colors. |
| `server-plugin/` | Paper plugin "McLauncherGuard". Checks the join report and kicks bad clients. Runs McLauncher's web API on the Minecraft port (web requests are told apart from players by their first bytes): sign-in, tickets, advent cases, items, cards. Sends cosmetics to players and draws trails. |
| `supabase/` | McLauncher's chat on Supabase (free plan, project "McLauncher"): database tables and rules (`migrations/`) and the `mc-auth` sign-in function. Works while the Minecraft server is off. |
| `server-local/` | Run the server on this PC for testing: `start.bat` gets Paper 26.3, copies the plugin, makes a secret. Data stays in `server-local/data` (not committed). Moving to a real host: `MIGRATION.md`. |
| `server-setup/` | Free Oracle Cloud server: step-by-step guide (`ORACLE.md`) and `oracle-setup.sh` (Java, Paper, plugin, secret, firewall, service, backups). |
| `modpack/` | `manifest.json` (the allowed files), `content.json` (advent events, news, friends, launcher layout), `files/`, `cosmetics/` (item catalog, cape and hat art), and `fabric/`: a copy of Fabric Loader 0.20.1 and its libraries (`make-fabric-mirror.mjs`), used when Fabric's servers can't be reached (Spain blocks some Cloudflare IPs during football matches). |

## Whitelist

Minecraft 26.3 turns the whitelist on by default, so only listed players can join, even with McLauncher. Add each friend once in the server console: `whitelist add NAME` (and `op NAME` for admins).

## How the check works

1. Player presses **Play**. McLauncher empties the game folder's `mods/`, `resourcepacks/` and `shaderpacks/` (the game folder is McLauncher's own, never `.minecraft`, so extra files there are just deleted and listed in the log). The modpack itself lives outside the game folder, in `%APPDATA%\.mclauncher\pack`, and Fabric loads it from there (`-Dfabric.addMods`). McLauncher also turns off any resource pack loaded from a file and rewrites the Fabric version file so nobody can add JVM arguments.
2. McLauncher asks the plugin's API for a **join ticket**. The API only gives one after Mojang confirms the account (same handshake a Minecraft server uses), and signs it with a secret only the server knows.
3. The companion mod sends the ticket and its report when the player joins.
4. McLauncherGuard checks the signature, UUID, age, modpack version, that every mod jar matches the manifest byte for byte, that no resource pack comes from a file, and that no Java agent is attached. No message within a few seconds = kick.

### Paused accounts

These count as tampering, and **pause the account** until an admin unpauses it:

- A file in McLauncher's `pack` folder that McLauncher didn't download, or one changed after it did.
- A file added, changed or removed in `mods/`, `resourcepacks/`, `shaderpacks/` or `pack/` while the game runs (McLauncher also closes the game).
- Joining with a valid ticket but other mods, file resource packs or Java agents (the game was started by McLauncher, then changed).

A paused player can't get a join ticket and gets kicked on join. McLauncher shows **PAUSED** with the reason. Unpause from McLauncher's dev tools (**Paused accounts**) or the server console: `mclauncher paused` lists them, `mclauncher unpause NAME` clears one. Turn it off with `pause-on-tamper: false` in the plugin's config.

**Limits, honestly:** a determined cheater can rebuild the companion mod to lie in its report. These checks stop the normal ways (dropping in a hacked client, an x-ray pack, an injector). Keep server-side protection too:

- `config/paper-world-defaults.yml` -> `anticheat.anti-xray.enabled: true`, `engine-mode: 2` (stops x-ray mods *and* packs)
- An anticheat plugin such as Grim for movement/combat hacks
- `server.properties` -> `require-resource-pack=true` if you have a server pack

## Advent cases and items

- 28 doors, 4 weeks from Dec 14 to Jan 10 (Supabase table `settings`: `season_year`, `advent_start`, `advent_days`). Each door shows the present it holds. One case per door: **Aurora** on Dec 24, 25, 31 and Jan 1, **Star** on Sundays, **Frost** on Saturdays, **Snow** on other days. Missed doors stay open. Doors unlock at midnight in `settings.timezone`.
- **Works without the Minecraft server.** Cases, items, the wardrobe, friends' cards and join tickets come from the Supabase function `mcl-api` (`supabase/functions/mcl-api`), which rolls every case and saves it in the `players` table. The launcher only shows the animation. Join tickets are signed with `settings.ticket_secret`, which must equal `ticket-secret` in McLauncherGuard's config.
- Not yet: the plugin still reads in-game looks (everyone's capes and hats) from its own `players/` folder, so looks equipped in McLauncher reach the game only after the plugin learns to read Supabase.
- Items: capes, hats, name colors, particle trails, profile cards. All in `modpack/cosmetics/catalog.json`.
- **Your own capes (5 empty slots, `cape_custom_1` to `cape_custom_5`):** draw on `modpack/cosmetics/capes/TEMPLATE.png` (512x256, the 64x32 cape layout at 8x), save as `capes/custom-1.png` etc., then in `catalog.json` set the item's `name`, `texture` and `"enabled": true`.
- Regenerate the built-in art: `cd launcher; npx electron scripts/cosmetics/make.cjs --force`

## In the game

- **La Gran Serie button**, at the top of the title screen. Joins the server straight away. McLauncher writes the address to `config/mclauncher-server.json` on every Play, so it never shows on screen or in the server list (a player who digs through the game folder can still find it). Started without McLauncher, the button is greyed out. The game opens on the title screen; it no longer joins on its own.
- **Menus in the launcher's colors**: midnight blue buttons, lantern gold outline on hover, creeper green ticks, darker blue menu backgrounds. Same pixel style as Minecraft. The art is drawn by `companion-mod/scripts/make-gui.py` (run it again after changing colors, then rebuild the mod).
- **Advent toast**: when a door is ready (or older ones are still shut), a toast with a present pops up once the game has loaded, and again after midnight if a new door opens while you play. McLauncher writes the calendar and your opened doors to `config/mclauncher-advent.json` on Play and after every door, so the toast stops once you open them. Midnight is the server's time zone.
- **Countdown** above the title screen logo: days to Christmas, then to New Year, with hours and minutes on Christmas Eve and New Year's Eve. From November 1 to January 1, on the player's own clock.
- Advancement, system and "now playing" toasts use the launcher's colors too. Texts are in English and Spanish (`companion-mod/src/main/resources/assets/mclauncher/lang`), picked from the game's language.
- **Your own look, even offline**: McLauncher also writes your base skin and equipped items to `config/mclauncher-cosmetics.json`, so you see your cape and hat in third person and in the inventory before the server sends everyone's looks.

## Chat

The speech bubble in the left rail. Channels everyone reads (**News** for admins only, **General**, **Builds**, **Trades**, **Help**) and private messages. A red number on the bubble = unread private messages, a gold dot = new channel messages. Click a name in a channel to message that player; `@name` highlights the message for them.

- **Lives on Supabase**, not on the Minecraft server, so it works when the server is off. Sign-in is the same Mojang check as joining a server (the `mc-auth` function): no extra password, the Minecraft token never leaves the player's PC.
- **Rules live in the database** (row level security), not in McLauncher: only signed-in players read anything, private messages only reach the two people in them, News is admins only (`admin_names` table; YesDrip by default).
- **No spamming**: at most 5 messages in 10 seconds (8 for private messages), no sending the same thing twice within 30 seconds, 500 characters per message.
- **Word filter**: words in the `banned_words` table become `****`. Add or remove words in the Supabase dashboard (Table editor). It starts with common English and Spanish insults.
- **Game chat bridge**: while the server is on, McLauncherGuard sends game chat to **#General** (marked *in game*) and shows #General messages in game as `[McLauncher] Name: text`. Set it in the plugin config under `chat-bridge`; `secret` is the value in the `bridge_secrets` table. Empty secret = no bridge.
- **Test profiles** (YesDrip only, in dev tools): made-up players that are real chat accounts with a **Test** tag. Made by `mc-auth` (`step: "test"`) for an admin; `profiles.test` marks them.

## Admin website

`admin-site/index.html`, on Vercel (project `mclauncher-admin`, https://mclauncher-admin.vercel.app). Sign in with a name and password from the `site_users` table (bcrypt hashes; 8 wrong tries lock that name for 15 minutes). It lists everyone McLauncher knows and can make a player an admin (the `admin_names` table: News posts, give cases and items), mute them in the chat for an hour or a day, or unpause them. Add a website user in the Supabase SQL editor:

```sql
insert into public.site_users values ('<name>', extensions.crypt('<password>', extensions.gen_salt('bf', 10)));
```

Redeploy after changing the page: upload `admin-site/` to the Vercel project (no build step).

## Music

No music files ship with McLauncher. Everything comes from Minecraft's own game files, the same ones Mojang's servers give every player.

- **Launcher:** McLauncher's own Christmas song plays first: "Jingle Bells" (1857, public domain) as an original music-box arrangement, synthesized by `launcher/scripts/music/make-christmas.cjs` into `launcher/resources/music/`. Then Sweden, Wet Hands, Subwoofer Lullaby and Moog City 2, from Minecraft's own game files (`LAUNCHER_SONGS` in `launcher/src/shared/config.ts`). On the very first launch those download from Mojang into McLauncher's normal assets folder, or get reused from the official launcher's folder.
- **In game:** the companion mod replaces the music lists in `companion-mod/src/main/resources/assets/minecraft/sounds.json`. Every Overworld biome plays the same rotation, with every song from the list: Minecraft, Sweden, Subwoofer Lullaby, Living Mice, Haggstrom, Danny, Aria Math, Blind Spots, Dreiton, Wet Hands, Mice on Venus, Biome Fest, Haunt Muskie, Taswell, Fireflies, Lilypad, Yakusoku, Below and Above, Infinite Amethyst, Memories, Puzzlebox and Moog City 2. The Nether plays Concrete Halls, Dead Voxel, Warmth, Chrysopoeia, Rubedo and So Below. Underwater plays Axolotl and Dragon Fish. The End, Boss and Alpha (credits) stay where vanilla puts them. The title screen plays Moog City 2. The original "Moog City" isn't in the game files.
- Extra songs you own the rights to can go in `launcher/resources/music/`.

## Dev tools (YesDrip only)

The wrench in the left rail. Hide scene pieces, show/hide/reorder tabs, give cases or items to anyone, preview a case opening, fire the easter eggs, unpause accounts. **Test profiles**: several made-up players you switch between (here or from the pop-up on your name). Each owns every item and keeps its looks and doors on this PC, and is a real chat account with a Test tag. **Test friends** adds made-up players to the Friends tab and the tree. **Copy UI settings** puts `{"ui": {...}}` on the clipboard: paste it into `modpack/content.json` to make it everyone's default. Admins for the give buttons are the ones set on the admin website. Only YesDrip sees dev tools (`DEV_NAMES` in `launcher/src/renderer/devtools.ts`).

## Before you ship

1. **Server.** For now the server runs on this PC (`server-local\start.bat`, McLauncher points at `localhost`). When moving to PebbleHost, follow `MIGRATION.md`. On the host: upload `mclauncher-guard-1.2.0.jar` to `plugins/`, start once, then put a long random string in `plugins/McLauncherGuard/config.yml` -> `ticket-secret` (it never goes in git or the launcher). The API shares the Minecraft port, so no extra port is needed. (`server-setup/` has a free Oracle Cloud option for later.)
2. **Server address.** Put the server's address in `serverAddress` and `apiUrl` (`http://ADDRESS:25565`, same port as the game) in `launcher/src/shared/config.ts`.
3. **GitHub repo.** Push this folder to `McAuto1/McLauncher` (public, branch `main`). All URLs already point there.
4. **Time zone.** `Europe/Madrid` (plugin `config.yml` -> `timezone`).
5. **Azure app.** Register an app in Azure (personal Microsoft accounts, redirect `https://login.microsoftonline.com/common/oauth2/nativeclient`), then submit its client ID to Mojang's review form (https://aka.ms/mce-reviewappid). Put the approved ID in `azureClientId`. Approval can take a while, so do this first.
6. **Mods.** Put the jars in `modpack/files/mods/` (plus the built companion mod), run `node modpack/make-manifest.mjs 2026.12.5`, and add each mod id to `allowed-mods` in the plugin config.

## Build

Needs Node 24+ and **JDK 25** (for the mod and plugin).

```powershell
cd launcher; npm install; npm run dev      # try it
cd launcher; npm run dist                  # Windows installer in launcher/dist
cd companion-mod; .\gradlew.bat build      # jar in companion-mod/build/libs
cd server-plugin; .\gradlew.bat build      # jar in server-plugin/build/libs (runs the tests)
```

If Gradle fails with `PKIX path building failed`, Java doesn't trust a certificate that Windows does. Run this first in the same terminal: `$env:JAVA_TOOL_OPTIONS = "-Djavax.net.ssl.trustStoreType=Windows-ROOT"`

**Release a launcher update:** bump `version` in `launcher/package.json`, then `npm run release` with a `GH_TOKEN` set (or build with `npm run dist` and upload `McLauncher-Setup-<version>.exe`, its `.blockmap` and `latest.yml` to a new GitHub release by hand). **Every new release is required:** open launchers check every 10 minutes, download it in the background, and Play turns into an Update button until it's installed (it never closes a running game). The API also refuses join tickets to older versions, so an old launcher can't join the server. News, advent events, the mod list and items refresh every 10 minutes without a restart.
