# Runs the La Gran Serie server on this PC for testing (Paper 26.3 + McLauncherGuard).
# Double-click start.bat, or:  powershell -File server-local\start.ps1 [-Update] [-PrepareOnly] [-Ram 4G]
# Everything lives in server-local\data (world, secret, logs). That folder is never committed.
param(
  [switch]$Update,       # get the newest Paper 26.3 build
  [switch]$PrepareOnly,  # set everything up but don't start
  [string]$Ram = '4G'
)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$McVersion = '26.3'
$Root = Split-Path -Parent $PSScriptRoot
$Data = Join-Path $PSScriptRoot 'data'
$Utf8 = New-Object Text.UTF8Encoding $false
New-Item -ItemType Directory -Force (Join-Path $Data 'plugins\McLauncherGuard') | Out-Null

# ---- Java 25
$Java = 'C:\Program Files\Eclipse Adoptium\jdk-25.0.5.10002-hotspot\bin\java.exe'
if (-not (Test-Path $Java)) {
  $found = Get-ChildItem 'C:\Program Files\Eclipse Adoptium' -Filter 'jdk-25*' -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
  $Java = if ($found) { Join-Path $found.FullName 'bin\java.exe' } else { 'java' }
}

# ---- Paper
$Paper = Join-Path $Data 'paper.jar'
if ($Update -or -not (Test-Path $Paper)) {
  Write-Host "Getting the newest Paper $McVersion..."
  $build = Invoke-RestMethod -UserAgent 'mclauncher-local' "https://fill.papermc.io/v3/projects/paper/versions/$McVersion/builds/latest"
  $dl = $build.downloads.'server:default'
  $tmp = "$Paper.part"
  Invoke-WebRequest -UseBasicParsing -UserAgent 'mclauncher-local' $dl.url -OutFile $tmp
  if ((Get-FileHash $tmp -Algorithm SHA256).Hash -ne $dl.checksums.sha256.ToUpper()) { Remove-Item $tmp; throw 'Paper download is damaged (checksum mismatch).' }
  Move-Item -Force $tmp $Paper
  Write-Host "  $($dl.name)"
}

# ---- McLauncherGuard: always the newest local build
$built = Get-ChildItem (Join-Path $Root 'server-plugin\build\libs') -Filter 'mclauncher-guard-*.jar' -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $built) { throw 'Build the plugin first: cd server-plugin; .\gradlew.bat build' }
Get-ChildItem (Join-Path $Data 'plugins') -Filter 'mclauncher-guard-*.jar' | Remove-Item
Copy-Item $built.FullName (Join-Path $Data 'plugins')
Write-Host "Plugin: $($built.Name)"

# ---- Plugin config with a fresh secret (made here, stays here)
$Cfg = Join-Path $Data 'plugins\McLauncherGuard\config.yml'
if (-not (Test-Path $Cfg)) {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [IO.Compression.ZipFile]::OpenRead($built.FullName)
  try {
    $reader = New-Object IO.StreamReader($zip.GetEntry('config.yml').Open())
    $text = $reader.ReadToEnd(); $reader.Close()
  } finally { $zip.Dispose() }
  $bytes = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $secret = -join ($bytes | ForEach-Object { $_.ToString('x2') })
  [IO.File]::WriteAllText($Cfg, $text.Replace('change-me-to-a-long-random-string', $secret), $Utf8)
  Write-Host 'New ticket-secret written to data\plugins\McLauncherGuard\config.yml'
}

# ---- server.properties (only the first time)
$Props = Join-Path $Data 'server.properties'
if (-not (Test-Path $Props)) {
  [IO.File]::WriteAllText($Props, "server-port=25565`nonline-mode=true`nenforce-secure-profile=true`nmotd=La Gran Serie (local test)`nmax-players=20`nview-distance=10`nsimulation-distance=8`n", $Utf8)
}

if ($PrepareOnly) { Write-Host 'Ready. Run start.bat to start the server.'; return }

# ---- Minecraft EULA: you accept it yourself, once
$Eula = Join-Path $Data 'eula.txt'
if (-not ((Test-Path $Eula) -and (Select-String -Quiet -Path $Eula -Pattern '^eula=true'))) {
  Write-Host ''
  Write-Host 'Running a Minecraft server needs the Minecraft EULA: https://aka.ms/MinecraftEULA'
  $answer = Read-Host 'Type yes to accept it'
  if ($answer -ne 'yes') { Write-Host 'Not accepted. Stopping.'; return }
  [IO.File]::WriteAllText($Eula, "eula=true`n", $Utf8)
}

Write-Host ''
Write-Host "Starting La Gran Serie on localhost:25565 with $Ram RAM. Type 'stop' to stop it."
Push-Location $Data
try {
  # Windows-ROOT: trust the same certificates as Windows (antivirus HTTPS scanning, like Avast, breaks Java's own list).
  & $Java "-Djavax.net.ssl.trustStoreType=Windows-ROOT" "-Xms2G" "-Xmx$Ram" -XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -jar paper.jar --nogui
} finally { Pop-Location }
