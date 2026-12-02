# Moving La Gran Serie from this PC to a real host

Right now the server runs on this PC (`server-local\start.bat`) and McLauncher points at `localhost`. Only you can join this way. Do the steps below when you move it to PebbleHost (or any other host).

## 1. Buy the host

PebbleHost plan: **Europe (Coventry)** location, **Paper 26.3**, monthly billing, pay with PayPal.

- **RAM:** 1 GB is enough to test. Use 6 GB when the server goes live (4 GB for a small group).
- **Premium** includes daily backups. **Budget** lists none.
- **Upgrade early:** do it a few days before launch, so there's time to test with full RAM.

## 2. Move the server files

Stop the local server first: type `stop` in its window.

| From `server-local\data\` | To the host | Why |
|---|---|---|
| `plugins\mclauncher-guard-*.jar` (or the newest `server-plugin\build\libs` jar) | `plugins/` | the plugin |
| `plugins\McLauncherGuard\config.yml` | `plugins/McLauncherGuard/` | keeps the same `ticket-secret` and admins |
| `plugins\McLauncherGuard\players\` | `plugins/McLauncherGuard/players/` | everyone's advent doors, items, equipped looks and paused accounts |
| `whitelist.json`, `ops.json` | server root | who may join, who is admin |
| `world*` folders | same names | only to keep the test world. For a fresh world, skip them |

Use the host's file manager or FTP. Never put `config.yml` with the real secret in git.

On the host, also set:

- `server.properties`: `online-mode=true`, `enforce-secure-profile=true` and `white-list=true` (Minecraft 26.3 has it on by default)
- `config/paper-world-defaults.yml`: `anticheat.anti-xray.enabled: true` and `engine-mode: 2`

## 3. Point McLauncher at the host

In `launcher/src/shared/config.ts`:

- `serverAddress`: the host's address (for example `something.my.pebble.host` or an IP)
- `serverPort`: the game port the host gives you
- `apiUrl`: `http://<same address>:<same game port>`. The API shares the Minecraft port.

Then bump `version` in `launcher/package.json` and run `npm run release` (needs `GH_TOKEN`). Every open McLauncher updates itself within 10 minutes.

## 4. Test

1. Press Play in McLauncher. Sign-in, the advent calendar and the friends list should load. That proves the API works through the game port.
2. Join. You should get in without a kick, and your cape should show.

**If the API doesn't answer** (for example, the host's DDoS filter only lets Minecraft traffic through the game port):

1. Add an extra port in the PebbleHost panel (one click).
2. In `plugins/McLauncherGuard/config.yml`, set `api.share-minecraft-port: false` and `api.port: <that port>`.
3. Set `apiUrl` to `http://<address>:<that port>`, then release again.

## Always needed (local or hosted)

The repo must be **pushed to GitHub** (`McAuto1/McLauncher`, public, branch `main`). McLauncher downloads the mod list, news and item art from there, so Play fails until it's pushed.
