# McLauncher

The launcher for **La Gran Serie**, a Christmas SMP between friends (Minecraft 26.3, Fabric, Paper).

| Folder | What it is |
|---|---|
| `launcher/` | Electron app. Microsoft sign-in, downloads Java + Minecraft + Fabric, locks the modpack, gets a join ticket from the server, launches straight into the server. Advent cases, Wardrobe, friends' profile cards, dev tools for YesDrip. |
| `companion-mod/` | Fabric client mod. On join it sends the ticket plus a report (mod ids, SHA-1 of every mod jar, selected resource packs, Java agents). Draws everyone's McLauncher capes, hats and name colors in game. Blocks the resource pack screen. |
| `server-plugin/` | Paper plugin "McLauncherGuard". Checks the join report and kicks bad clients. Runs McLauncher's web API on the Minecraft port (web requests are told apart from players by their first bytes): sign-in, tickets, advent cases, items, cards. Sends cosmetics to players and draws trails. |
| `server-local/` | Run the server on this PC for testing: `start.bat` gets Paper 26.3, copies the plugin, makes a secret. Data stays in `server-local/data` (not committed). Moving to a real host: `MIGRATION.md`. |
| `server-setup/` | Free Oracle Cloud server: step-by-step guide (`ORACLE.md`) and `oracle-setup.sh` (Java, Paper, plugin, secret, firewall, service, backups). |
| `modpack/` | `manifest.json` (the allowed files), `content.json` (advent events, news, friends, launcher layout), `files/`, `cosmetics/` (item catalog, cape and hat art), and `fabric/`: a copy of Fabric Loader 0.20.1 and its libraries (`make-fabric-mirror.mjs`), used when Fabric's servers can't be reached (Spain blocks some Cloudflare IPs during football matches). |

## How the check works

1. Player presses **Play**. McLauncher makes `mods/`, `resourcepacks/` and `shaderpacks/` match `manifest.json` exactly (extra files get deleted), turns off any resource pack loaded from a file, and rewrites the Fabric version file so nobody can add JVM arguments.
2. McLauncher asks the plugin's API for a **join ticket**. The API only gives one after Mojang confirms the account (same handshake a Minecraft server uses), and signs it with a secret only the server knows.
3. The companion mod sends the ticket and its report when the player joins.
4. McLauncherGuard checks the signature, UUID, age, modpack version, that every mod jar matches the manifest byte for byte, that no resource pack comes from a file, and that no Java agent is attached. No message within a few seconds = kick.

**Limits, honestly:** a determined cheater can rebuild the companion mod to lie in its report. These checks stop the normal ways (dropping in a hacked client, an x-ray pack, an injector). Keep server-side protection too:

- `config/paper-world-defaults.yml` -> `anticheat.anti-xray.enabled: true`, `engine-mode: 2` (stops x-ray mods *and* packs)
- An anticheat plugin such as Grim for movement/combat hacks
- `server.properties` -> `require-resource-pack=true` if you have a server pack

## Advent cases and items

- 32 doors, Dec 1 to Jan 1. One case per door: **Aurora** (best) on Dec 24, 25, 31 and Jan 1, **Star** on Sundays, **Frost** on Saturdays, **Snow** on other days. Missed doors stay open. Doors unlock at midnight in the plugin's `timezone`.
- The server rolls every case and saves the result in `plugins/McLauncherGuard/players/`. The launcher only shows the animation.
- Items: capes, hats, name colors, particle trails, profile cards. All in `modpack/cosmetics/catalog.json`.
- **Your own capes (5 empty slots, `cape_custom_1` to `cape_custom_5`):** draw on `modpack/cosmetics/capes/TEMPLATE.png` (512x256, the 64x32 cape layout at 8x), save as `capes/custom-1.png` etc., then in `catalog.json` set the item's `name`, `texture` and `"enabled": true`.
- Regenerate the built-in art: `cd launcher; npx electron scripts/cosmetics/make.cjs --force`

## Music

No music files ship with McLauncher. Everything comes from Minecraft's own game files, the same ones Mojang's servers give every player.

- **Launcher:** McLauncher's own Christmas song plays first: "Jingle Bells" (1857, public domain) as an original music-box arrangement, synthesized by `launcher/scripts/music/make-christmas.cjs` into `launcher/resources/music/`. Then Sweden, Wet Hands, Subwoofer Lullaby and Moog City 2, from Minecraft's own game files (`LAUNCHER_SONGS` in `launcher/src/shared/config.ts`). On the very first launch those download from Mojang into McLauncher's normal assets folder, or get reused from the official launcher's folder.
- **In game:** the companion mod replaces the music lists in `companion-mod/src/main/resources/assets/minecraft/sounds.json`. Every Overworld biome plays the same rotation, with every song from the list: Minecraft, Sweden, Subwoofer Lullaby, Living Mice, Haggstrom, Danny, Aria Math, Blind Spots, Dreiton, Wet Hands, Mice on Venus, Biome Fest, Haunt Muskie, Taswell, Fireflies, Lilypad, Yakusoku, Below and Above, Infinite Amethyst, Memories, Puzzlebox and Moog City 2. The Nether plays Concrete Halls, Dead Voxel, Warmth, Chrysopoeia, Rubedo and So Below. Underwater plays Axolotl and Dragon Fish. The End, Boss and Alpha (credits) stay where vanilla puts them. The title screen plays Moog City 2. The original "Moog City" isn't in the game files.
- Extra songs you own the rights to can go in `launcher/resources/music/`.

## Dev tools (YesDrip only)

The wrench in the left rail. Hide scene pieces, show/hide/reorder tabs, give cases or items to anyone, preview a case opening, fire the easter eggs. **Copy UI settings** puts `{"ui": {...}}` on the clipboard: paste it into `modpack/content.json` to make it everyone's default. Admins for the give buttons are the plugin's `admins` list.

## Before you ship

1. **Server.** For now the server runs on this PC (`server-local\start.bat`, McLauncher points at `localhost`). When moving to PebbleHost, follow `MIGRATION.md`. On the host: upload `mclauncher-guard-1.2.0.jar` to `plugins/`, start once, then put a long random string in `plugins/McLauncherGuard/config.yml` -> `ticket-secret` (it never goes in git or the launcher). The API shares the Minecraft port, so no extra port is needed. (`server-setup/` has a free Oracle Cloud option for later.)
2. **Server address.** Put the server's address in `serverAddress` and `apiUrl` (`http://ADDRESS:25565`, same port as the game) in `launcher/src/shared/config.ts`.
3. **GitHub repo.** Push this folder to `McAuto1/McLauncher` (public, branch `main`). All URLs already point there.
4. **Time zone.** `Europe/Madrid` (plugin `config.yml` -> `timezone`).
5. **Azure app.** Register an app in Azure (personal Microsoft accounts, redirect `https://login.microsoftonline.com/common/oauth2/nativeclient`), then submit its client ID to Mojang's review form (https://aka.ms/mce-reviewappid). Put the approved ID in `azureClientId`. Approval can take a while, so do this first.
6. **Mods.** Put the jars in `modpack/files/mods/` (plus the built companion mod), run `node modpack/make-manifest.mjs 2026.12.4`, and add each mod id to `allowed-mods` in the plugin config.

## Build

Needs Node 24+ and **JDK 25** (for the mod and plugin).

```powershell
cd launcher; npm install; npm run dev      # try it
cd launcher; npm run dist                  # Windows installer in launcher/dist
cd companion-mod; .\gradlew.bat build      # jar in companion-mod/build/libs
cd server-plugin; .\gradlew.bat build      # jar in server-plugin/build/libs (runs the tests)
```

If Gradle fails with `PKIX path building failed`, Java doesn't trust a certificate that Windows does. Run this first in the same terminal: `$env:JAVA_TOOL_OPTIONS = "-Djavax.net.ssl.trustStoreType=Windows-ROOT"`

**Release a launcher update:** bump `version` in `launcher/package.json`, then `npm run release` with a `GH_TOKEN` set. Open launchers check every 10 minutes, download it in the background and show "Restart to update". They never restart while Minecraft is running. News, advent events, the mod list and items also refresh every 10 minutes without a restart.
