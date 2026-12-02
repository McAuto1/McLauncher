# McLauncher

The launcher for **La Gran Serie**, a Christmas SMP between friends (Minecraft 26.3, Fabric, Paper).

| Folder | What it is |
|---|---|
| `launcher/` | Electron app. Microsoft sign-in, downloads Java + Minecraft + Fabric, syncs the modpack, writes a join ticket, launches straight into the server. |
| `companion-mod/` | Tiny Fabric client mod. On join it sends the ticket and the list of loaded mods on channel `mclauncher:ticket`. |
| `server-plugin/` | Paper plugin "McLauncherGuard". Kicks anyone without a valid ticket or with mods not on the list. |
| `modpack/` | `manifest.json` (the allowed files), `content.json` (advent calendar, news, friends), and the files themselves. |

## How the check works

1. Player presses **Play**. McLauncher makes `mods/`, `resourcepacks/` and `shaderpacks/` match `manifest.json` exactly (extra files get deleted).
2. McLauncher writes `config/mclauncher-ticket.json`, signed with HMAC-SHA256 (player UUID + time + modpack version).
3. The companion mod sends the ticket and mod list to the server when the player joins.
4. McLauncherGuard checks the signature, the UUID, the age, and the mod list. No message within a few seconds = kick.

This needs no extra port, so it works on PebbleHost.

**Be honest with yourself about limits:** the secret ships inside the launcher, so someone determined can copy it or fake the message. This stops casual cheating (dropping a hacked client or x-ray pack in). The real protection is server-side:

- `config/paper-world-defaults.yml` -> `anticheat.anti-xray.enabled: true`, `engine-mode: 2` (stops x-ray mods *and* packs)
- An anticheat plugin such as Grim for movement/combat hacks
- `server.properties` -> `require-resource-pack=true` if you have a server pack

## Before you ship

1. **Pick a secret.** Same long random string in `launcher/src/shared/config.ts` (`ticketSecret`) and the plugin's `config.yml` (`ticket-secret`).
2. **Server address.** `serverAddress` / `serverPort` in `launcher/src/shared/config.ts`.
3. **GitHub repo.** Push this folder to a GitHub repo, then replace `CHANGE_ME` in `config.ts` (`manifestUrl`, `contentUrl`) and in `launcher/package.json` (`build.publish.owner`).
4. **Azure app.** Register an app in Azure (personal Microsoft accounts, redirect `https://login.microsoftonline.com/common/oauth2/nativeclient`), then submit its client ID to Mojang's review form (https://aka.ms/mce-reviewappid). Put the approved ID in `azureClientId`. Approval can take a while, so do this first.
5. **Choose mods.** Put the jars in `modpack/files/mods/` (plus the built companion mod), run `node modpack/make-manifest.mjs 2026.12.1`, and add each mod id to `allowed-mods` in the plugin config.

## Build

Needs Node 24+ and **JDK 25** (for the mod and plugin).

```powershell
cd launcher; npm install; npm run dev      # try it
cd launcher; npm run dist                  # Windows installer in launcher/dist
cd companion-mod; .\gradlew.bat build      # jar in companion-mod/build/libs
cd server-plugin; .\gradlew.bat build      # jar in server-plugin/build/libs (runs the ticket tests)
```

If Gradle fails with `PKIX path building failed`, Java doesn't trust a certificate that Windows does. Run this first in the same terminal: `$env:JAVA_TOOL_OPTIONS = "-Djavax.net.ssl.trustStoreType=Windows-ROOT"`

Release a launcher update: bump `version` in `launcher/package.json`, then `npm run release` with a `GH_TOKEN` set. Installed launchers update themselves.
