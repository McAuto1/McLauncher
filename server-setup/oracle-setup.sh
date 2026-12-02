#!/usr/bin/env bash
# Sets up the La Gran Serie Paper server on a fresh Oracle Cloud Ubuntu VM (ARM, Always Free).
# Run as the default "ubuntu" user:  bash oracle-setup.sh /path/to/mclauncher-guard.jar
# Safe to run again: it updates Paper and the plugin and keeps the world and the secret.
set -euo pipefail

PLUGIN_JAR="${1:?Usage: bash oracle-setup.sh /path/to/mclauncher-guard.jar}"
MC_VERSION="26.3"
DIR=/opt/minecraft
GAME_PORT=25565
API_PORT=25566
# Leave ~4 GB for Linux. 24 GB VM -> 18G heap.
HEAP="${HEAP:-18G}"

echo "== Packages"
sudo apt-get update -y
sudo apt-get install -y wget gpg jq tmux unzip curl netfilter-persistent iptables-persistent
if ! command -v java >/dev/null || ! java -version 2>&1 | grep -q '"25'; then
  wget -qO- https://packages.adoptium.net/artifactory/api/gpg/key/public | sudo gpg --dearmor --yes -o /usr/share/keyrings/adoptium.gpg
  echo "deb [signed-by=/usr/share/keyrings/adoptium.gpg] https://packages.adoptium.net/artifactory/deb $(. /etc/os-release && echo "$VERSION_CODENAME") main" |
    sudo tee /etc/apt/sources.list.d/adoptium.list >/dev/null
  sudo apt-get update -y
  sudo apt-get install -y temurin-25-jre
fi

echo "== User and folder"
id minecraft >/dev/null 2>&1 || sudo useradd -r -m -d "$DIR" -s /bin/bash minecraft
sudo mkdir -p "$DIR/plugins/McLauncherGuard" "$DIR/backups"

echo "== Paper $MC_VERSION"
BUILD_JSON=$(curl -fsSL -A "mclauncher-setup" "https://fill.papermc.io/v3/projects/paper/versions/$MC_VERSION/builds/latest")
URL=$(echo "$BUILD_JSON" | jq -r '.downloads["server:default"].url')
SHA=$(echo "$BUILD_JSON" | jq -r '.downloads["server:default"].checksums.sha256')
curl -fsSL -A "mclauncher-setup" -o /tmp/paper.jar "$URL"
echo "$SHA  /tmp/paper.jar" | sha256sum -c -
sudo mv /tmp/paper.jar "$DIR/paper.jar"

echo "== McLauncherGuard plugin"
sudo cp "$PLUGIN_JAR" "$DIR/plugins/mclauncher-guard.jar"
CFG="$DIR/plugins/McLauncherGuard/config.yml"
if ! sudo test -f "$CFG"; then
  unzip -p "$PLUGIN_JAR" config.yml | sudo tee "$CFG" >/dev/null
fi
# The ticket secret is made here and never leaves this server.
if sudo grep -q 'change-me-to-a-long-random-string' "$CFG"; then
  SECRET=$(openssl rand -hex 32)
  sudo sed -i "s/change-me-to-a-long-random-string/$SECRET/" "$CFG"
  echo "   new ticket-secret written to $CFG"
fi
sudo sed -i "s/^  port: .*/  port: $API_PORT/" "$CFG"

echo "== Server files"
echo "eula=true" | sudo tee "$DIR/eula.txt" >/dev/null
if ! sudo test -f "$DIR/server.properties"; then
  sudo tee "$DIR/server.properties" >/dev/null <<EOF
server-port=$GAME_PORT
online-mode=true
enforce-secure-profile=true
motd=La Gran Serie
max-players=20
view-distance=10
simulation-distance=8
white-list=false
EOF
fi
sudo tee "$DIR/start.sh" >/dev/null <<EOF
#!/usr/bin/env bash
cd $DIR
exec java -Xms4G -Xmx$HEAP -XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20 -XX:InitiatingHeapOccupancyPercent=15 -jar paper.jar --nogui
EOF
sudo tee "$DIR/backup.sh" >/dev/null <<EOF
#!/usr/bin/env bash
# Daily world backup, keeps the last 7.
cd $DIR
tar -czf backups/world-\$(date +%F).tar.gz world world_nether world_the_end plugins/McLauncherGuard/players 2>/dev/null || true
ls -1t backups/world-*.tar.gz | tail -n +8 | xargs -r rm --
EOF
sudo chmod +x "$DIR/start.sh" "$DIR/backup.sh"
sudo chown -R minecraft:minecraft "$DIR"
echo "15 5 * * * $DIR/backup.sh" | sudo crontab -u minecraft -

echo "== Service (console: sudo -u minecraft tmux attach -t mc, leave with Ctrl+B then D)"
sudo tee /etc/systemd/system/minecraft.service >/dev/null <<EOF
[Unit]
Description=La Gran Serie (Paper)
After=network-online.target
Wants=network-online.target

[Service]
User=minecraft
WorkingDirectory=$DIR
Type=forking
ExecStart=/usr/bin/tmux new-session -d -s mc $DIR/start.sh
ExecStop=/usr/bin/tmux send-keys -t mc "stop" Enter
ExecStop=/bin/bash -c 'while tmux has-session -t mc 2>/dev/null; do sleep 1; done'
TimeoutStopSec=90
Restart=on-failure
RestartSec=15

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable minecraft >/dev/null

echo "== Firewall (Oracle's Ubuntu image blocks everything but SSH)"
for p in $GAME_PORT $API_PORT; do
  sudo iptables -C INPUT -p tcp --dport "$p" -m state --state NEW -j ACCEPT 2>/dev/null ||
    sudo iptables -I INPUT 5 -p tcp --dport "$p" -m state --state NEW -j ACCEPT
done
sudo netfilter-persistent save >/dev/null

sudo systemctl restart minecraft
echo
echo "Done. Paper $MC_VERSION is starting. Logs: sudo -u minecraft tmux attach -t mc"
echo "Public IP: $(curl -fsS https://ifconfig.me || echo '?')"
