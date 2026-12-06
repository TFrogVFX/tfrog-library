# tfrog Library - web installer / updater for After Effects (Windows)
#   irm https://raw.githubusercontent.com/TFrogVFX/tfrog-library/main/install.ps1 | iex
# Loads the newest panel from GitHub, checks every file (sha256) and installs it for the current user.

$ErrorActionPreference = 'Stop'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}

$repo = 'TFrogVFX/tfrog-library'
$ua = @{ 'User-Agent' = 'tfrog-library' }
$dst = Join-Path $env:APPDATA 'Adobe\CEP\extensions\tfrog.library'

Write-Host ''
Write-Host '  tfrog Library - install / update' -ForegroundColor Green
Write-Host ''

# pin to the newest commit (raw 'main' can be cached for a few minutes)
$base = "https://raw.githubusercontent.com/$repo/main/"
try {
    $sha = [string](Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/commits/main" -Headers @{ 'User-Agent' = 'tfrog-library'; 'Accept' = 'application/vnd.github.sha' })
    $sha = $sha.Trim()
    if ($sha -match '^[0-9a-f]{40}$') { $base = "https://raw.githubusercontent.com/$repo/$sha/" }
} catch {}

$info = Invoke-RestMethod -Uri ($base + 'version.json') -Headers $ua
if (-not $info.version -or -not $info.files) { throw 'version.json on GitHub is invalid.' }
Write-Host "  Version $($info.version)  ->  $dst"

if (Test-Path $dst) {
    $item = Get-Item $dst -Force
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "$dst is a link to another folder (developer setup). Update that folder with git pull instead."
    }
}

$tmp = Join-Path $env:TEMP ('tfrog-library-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
try {
    $files = @($info.files)
    $i = 0
    foreach ($f in $files) {
        $i++
        $rel = [string]$f.path
        if ($rel -match '\.\.' -or $rel -match '^[\\/]' -or $rel -match ':') { throw "Bad path in version.json: $rel" }
        Write-Progress -Activity "tfrog Library $($info.version)" -Status $rel -PercentComplete ([int]($i * 100 / $files.Count))
        $out = Join-Path $tmp ($rel -replace '/', '\')
        New-Item -ItemType Directory -Force -Path (Split-Path $out -Parent) | Out-Null
        $enc = ($rel -split '/' | ForEach-Object { [Uri]::EscapeDataString($_) }) -join '/'
        Invoke-WebRequest -Uri ($base + 'tfrog.library/' + $enc) -OutFile $out -UseBasicParsing -Headers $ua
        if ($f.sha256) {
            $h = (Get-FileHash -Algorithm SHA256 -Path $out).Hash.ToLower()
            if ($h -ne [string]$f.sha256) { throw "Checksum mismatch: $rel - try again in a minute." }
        }
    }
    Write-Progress -Activity "tfrog Library $($info.version)" -Completed

    if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
    New-Item -ItemType Directory -Force -Path (Split-Path $dst -Parent) | Out-Null
    Copy-Item -Recurse -Force $tmp $dst
} finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}

# allow unsigned extensions (CEP 9 to 16)
foreach ($v in 9..16) {
    $k = "HKCU:\Software\Adobe\CSXS.$v"
    if (-not (Test-Path $k)) { New-Item -Path $k -Force | Out-Null }
    New-ItemProperty -Path $k -Name 'PlayerDebugMode' -Value '1' -PropertyType String -Force | Out-Null
}

Write-Host ''
Write-Host "  Done - tfrog Library $($info.version) is installed." -ForegroundColor Green
Write-Host '  (Re)start After Effects > Window > Extensions > tfrog Library'
Write-Host '  Later updates: the panel offers them itself (badge at the bottom right).'
Write-Host ''
