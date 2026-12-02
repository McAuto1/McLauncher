# Free server on Oracle Cloud

> Not in use: La Gran Serie runs on PebbleHost. Kept in case the server moves later. McLauncher's API shares the game port now, so the 25566 rule below is only needed with `api.share-minecraft-port: false`.

La Gran Serie runs on an Oracle Cloud **Always Free** VM: ARM, 4 CPU, 24 GB RAM. No monthly bill, and any port you want (the game on 25565, McLauncher's API on 25566).

## Part 1: you (about 20 minutes)

1. **Account.** Sign up at cloud.oracle.com.
   - **Home region: Spain Central (Madrid).** It can't be changed later, and Always Free ARM VMs only run in the home region.
   - It asks for a card to check you are a real person. Always Free does not charge it. Stay on the free plan.
2. **Make the VM.** Menu → Compute → Instances → **Create instance**.
   - Name: `lagranserie`
   - Image: **Canonical Ubuntu 24.04** (not "Minimal").
   - Shape: **Ampere → VM.Standard.A1.Flex**, **4 OCPUs**, **24 GB** memory.
   - Networking: create a new virtual cloud network with a **public subnet**, and tick **Assign a public IPv4 address**.
   - SSH keys: **Paste public key** and paste the key McLauncher made for you (it's in `C:\Users\<you>\.ssh\mclauncher_oracle.pub`, or ask Claude for it again).
   - Boot volume: the default (about 47 GB) is fine. Up to 200 GB is free.
   - Press **Create**. If it says **"Out of capacity"**, try another availability domain, or try again later. It's normal: free ARM VMs are popular.
3. **Open the ports.** On the instance page → the subnet link → **Security Lists** → Default Security List → **Add Ingress Rules**, twice:
   - Source CIDR `0.0.0.0/0`, protocol TCP, destination port `25565` (the game)
   - Source CIDR `0.0.0.0/0`, protocol TCP, destination port `25566` (McLauncher API)
4. **Keep the address.** Networking → IP Management → **Reserved public IPs** → reserve one, then attach it to the VM's network card (instance → Attached VNICs → IPv4 addresses → edit). Now the IP never changes, even if the VM gets rebuilt.
5. **Send Claude the public IP.** That's all Claude needs. The private key never leaves your PC.

## Part 2: Claude (over SSH)

1. Copy `mclauncher-guard-1.2.0.jar` and `oracle-setup.sh` to the VM.
2. Run `bash oracle-setup.sh mclauncher-guard-1.2.0.jar`. The script:
   - installs Java 25 and the newest Paper 26.3 (checksum checked),
   - makes a random `ticket-secret` **on the server only** (it never goes in git or the launcher),
   - opens 25565 and 25566 in the VM firewall too (Oracle's Ubuntu blocks them by default),
   - starts the server as a service (restarts after a crash or reboot),
   - backs up the world every day at 05:15 and keeps 7 days.
3. Put the IP in `launcher/src/shared/config.ts` (`serverAddress`, `apiUrl`), build McLauncher, test a join.

## Every day

| What | Command (SSH in first: `ssh -i ~/.ssh/mclauncher_oracle ubuntu@IP`) |
|---|---|
| Server console | `sudo -u minecraft tmux attach -t mc` (leave with **Ctrl+B**, then **D**) |
| Restart | `sudo systemctl restart minecraft` |
| Stop / start | `sudo systemctl stop minecraft` / `sudo systemctl start minecraft` |
| Update Paper or the plugin | run `oracle-setup.sh` again with the new plugin jar |
| Backups | `/opt/minecraft/backups/` |

## Good to know

- **Idle VMs get reclaimed.** Oracle may take back a free VM that sits idle for 7 days. A running Minecraft server uses enough memory that it doesn't count as idle. Don't stop it for a week.
- **ARM is fine.** Java and Paper run natively on ARM. Every Paper plugin works.
- **A domain name is optional.** Friends can join by IP. A free name (e.g. DuckDNS) can point at the reserved IP later.
