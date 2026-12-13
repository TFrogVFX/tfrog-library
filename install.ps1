# Library for After Effects - web installer / updater (Windows)
#   irm https://raw.githubusercontent.com/TFrogVFX/tfrog-library/main/install.ps1 | iex
# Loads the newest release of the panel from GitHub, checks every file (sha256) and installs it for the current user.

$ErrorActionPreference = 'Stop'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}

$repo = 'TFrogVFX/tfrog-library'
$ua = @{ 'User-Agent' = 'tfrog-library' }
$dst = Join-Path $env:APPDATA 'Adobe\CEP\extensions\Library for After Effects'

Write-Host ''
Write-Host '  Library for After Effects - install / update from GitHub' -ForegroundColor Green
Write-Host ''

# The newest release (tag "v1.2.3" - the number people see): its files belong together and passed the checks.
# Without GitHub's API (rate limit) the version on the main branch names the release (releases made before 1.2.1
# are tagged with the number inside, e.g. v2.2.0); only if that one does not exist yet, main itself.
$raw = "https://raw.githubusercontent.com/$repo/"
$tag = ''
try {
    $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/releases/latest" -Headers @{ 'User-Agent' = 'tfrog-library'; 'Accept' = 'application/vnd.github+json' }
    if ([string]$rel.tag_name -match '^v\d+\.\d+\.\d+$') { $tag = [string]$rel.tag_name }
} catch {}
if (-not $tag) {
    try {
        $main = Invoke-RestMethod -Uri ($raw + 'main/version.json') -Headers $ua
        if ([string]$main.version -match '^\d+\.\d+\.\d+$') {
            foreach ($cand in @(('v' + [string]$main.shown), ('v' + [string]$main.version))) {
                if (-not ($cand -match '^v\d+\.\d+\.\d+$')) { continue }
                try {
                    $t = Invoke-RestMethod -Uri ($raw + $cand + '/version.json') -Headers $ua
                    if ([string]$t.version -eq [string]$main.version) { $tag = $cand; break }
                } catch {}
            }
        }
    } catch {}
}
$base = if ($tag) { $raw + $tag + '/' } else { $raw + 'main/' }

$info = Invoke-RestMethod -Uri ($base + 'version.json') -Headers $ua
if (-not $info.version -or -not $info.files) { throw 'version.json on GitHub is invalid.' }
# the number people see (since 1.0.0 it differs from the one inside, e.g. 1.0.0 = 1.19.0)
$shown = if ($info.shown) { [string]$info.shown } else { [string]$info.version }
Write-Host "  Version $shown  ->  $dst"

if (Test-Path $dst) {
    $item = Get-Item $dst -Force
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "$dst is a link to another folder (developer setup). Update that folder with git pull instead."
    }
}

$tmp = Join-Path $env:TEMP ('aelib-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
try {
    $files = @($info.files)
    $i = 0
    foreach ($f in $files) {
        $i++
        $rel = [string]$f.path
        if ($rel -match '\.\.' -or $rel -match '^[\\/]' -or $rel -match ':') { throw "Bad path in version.json: $rel" }
        Write-Progress -Activity "Library $shown" -Status $rel -PercentComplete ([int]($i * 100 / $files.Count))
        $out = Join-Path $tmp ($rel -replace '/', '\')
        New-Item -ItemType Directory -Force -Path (Split-Path $out -Parent) | Out-Null
        $enc = ($rel -split '/' | ForEach-Object { [Uri]::EscapeDataString($_) }) -join '/'
        Invoke-WebRequest -Uri ($base + 'tfrog.library/' + $enc) -OutFile $out -UseBasicParsing -Headers $ua
        # every file is checked against its checksum - a list without one is not installed
        if (-not ([string]$f.sha256 -match '^[0-9a-f]{64}$')) { throw "version.json has no checksum for $rel - nothing was installed." }
        $h = (Get-FileHash -Algorithm SHA256 -Path $out).Hash.ToLower()
        if ($h -ne [string]$f.sha256) { throw "Checksum mismatch: $rel - try again in a minute." }
    }
    Write-Progress -Activity "Library $shown" -Completed

    if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
    New-Item -ItemType Directory -Force -Path (Split-Path $dst -Parent) | Out-Null
    Copy-Item -Recurse -Force $tmp $dst
} finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}

# other copies of the same panel in the user folder (the old "tfrog.library" folder, the ZXP Installer's) would compete
# with this one -> remove them
$extRoot = Split-Path $dst -Parent
Get-ChildItem -Path $extRoot -Directory -ErrorAction SilentlyContinue | Where-Object { $_.FullName -ne $dst } | ForEach-Object {
    $m = Join-Path $_.FullName 'CSXS\manifest.xml'
    if (-not (Test-Path $m)) { $m = Join-Path $_.FullName 'CSXS\manifest.xml.moved' }
    if ((Test-Path $m) -and ((Get-Content -Raw $m) -match 'ExtensionBundleId="de\.tfrog\.library"')) {
        Write-Host "  Removing older copy: $($_.FullName)"
        Remove-Item -Recurse -Force $_.FullName -ErrorAction SilentlyContinue
    }
}
# copies in the protected system folder can't be removed without admin rights - After Effects uses the newer version anyway
foreach ($sys in @("$env:ProgramFiles\Common Files\Adobe\CEP\extensions", "${env:ProgramFiles(x86)}\Common Files\Adobe\CEP\extensions")) {
    if (-not $sys -or -not (Test-Path $sys)) { continue }
    Get-ChildItem -Path $sys -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        $m = Join-Path $_.FullName 'CSXS\manifest.xml'
        if ((Test-Path $m) -and ((Get-Content -Raw $m) -match 'ExtensionBundleId="de\.tfrog\.library"')) {
            Write-Host "  Note: an older copy is in $($_.FullName) (ZXP Installer). After Effects uses the newer one; remove the old one in the ZXP Installer if you like." -ForegroundColor Yellow
        }
    }
}

# allow unsigned extensions (CEP 9 to 16)
foreach ($v in 9..16) {
    $k = "HKCU:\Software\Adobe\CSXS.$v"
    if (-not (Test-Path $k)) { New-Item -Path $k -Force | Out-Null }
    New-ItemProperty -Path $k -Name 'PlayerDebugMode' -Value '1' -PropertyType String -Force | Out-Null
}

Write-Host ''
Write-Host "  Done - Library $shown is installed." -ForegroundColor Green
Write-Host '  (Re)start After Effects > Window > Extensions > Library'
Write-Host '  Updates install themselves from GitHub when the panel opens (Settings > Updates).'
Write-Host ''
