# tfrog Library – asset browser for After Effects

A panel for After Effects that turns a folder structure into a browsable library: overlays, images, green screens, image sequences, audio, AEP projects and FFX presets – with thumbnails, hover video previews (alpha shown on a checkerboard), search and favorites. Double-click or drag an asset into After Effects to add it to the active comp.

## Install

**With the ZXP Installer (Windows & macOS):** download [`tfrog-library.zxp`](https://github.com/TFrogVFX/tfrog-library/releases/latest/download/tfrog-library.zxp) and drop it into the free [aescripts ZXP/UXP Installer](https://aescripts.com/learn/zxp-installer/).

**One line (Windows):** press Start, type `PowerShell`, press Enter, paste this and press Enter:

```powershell
irm https://raw.githubusercontent.com/TFrogVFX/tfrog-library/main/install.ps1 | iex
```

**Or by hand (Windows):** *Code → Download ZIP*, unpack it, double-click `install.bat`.

Use only one of these – two installs of the same panel get in each other's way (`uninstall.bat` removes the hand/one-line install).

Then start After Effects → **Window › Extensions › tfrog Library** → **Choose library folder**.

**ffmpeg** makes the thumbnails of MOV/MP4/EXR/TIF/PSD/audio and the hover previews. The panel looks for it in the PATH, WinGet, Scoop, Chocolatey and `C:\ffmpeg\bin`. If there is none, it offers to download it once (static build from [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds), ≈ 200 MB, checksum-verified) into `%APPDATA%\tfrog\library\ffmpeg` – or you pick your own `ffmpeg.exe` (⚙ › *ffmpeg path*).

## Updates

The panel checks this repository when it opens (at most every 3 hours). A newer version shows up as **⬆ Update x.y.z** at the bottom right – click it, *Install update*, done. The panel reloads itself. Only if the manifest changed it asks you to restart After Effects. Manual check: ⚙ › *Check for updates*.

Installed with the ZXP Installer into a protected folder, the panel can't replace its own files – the update button then downloads the new `.zxp` for the ZXP Installer. Every version gets its signed `.zxp` automatically (GitHub Actions, `.github/workflows/zxp.yml`, Adobe's ZXPSignCmd with a self-signed certificate) under [Releases](https://github.com/TFrogVFX/tfrog-library/releases).

Library folders, favorites and settings are kept. Re-running the one-line installer or `install.bat` also updates.

## Building your library

Folders become categories:

```
Library/
├─ Overlays/
│  ├─ _tfrog.json             ← optional: {"blendMode": "screen"}
│  ├─ LightLeaks/
│  │  ├─ leak_01.mov
│  │  └─ leak_01.preview.webm ← optional: your own hover preview
│  └─ Dust/
├─ Greenscreen/
│  ├─ actor_wave.mp4
│  └─ Explosion_A/            ← a folder holding only one image sequence = ONE asset
│     ├─ explosion_0001.png
│     └─ …
├─ Textures/
└─ Presets/
   └─ glow.ffx
```

Adding things:
- **Drop files or folders from Explorer onto the panel** – they're copied into the current folder (or onto the folder you drop them on in the left bar).
- **+** › *Add files* / *New folder*
- **Drag assets onto a folder on the left** to move them (sidecar previews and sequences move along).
- New files in the library folders are picked up automatically (folder watching), F5 rescans.

### Folder settings (`_tfrog.json`)
Right-click a folder › **Folder settings**. They apply to the folder and all subfolders:

| Key         | Values                                                                 |
|-------------|------------------------------------------------------------------------|
| `blendMode` | `screen`, `add`, `multiply`, `overlay`, `soft_light`, `lighten`, …     |
| `fit`       | `none`, `contain`, `cover`, `width`, `height`                          |
| `color`     | e.g. `"#c4f240"` – colored dot in the folder bar                       |
| `sequences` | `true` = always detect image sequences, `false` = never                |

### Image sequences
Numbered images (`name_0001.png …`) become one sequence asset: 4+ digits from 8 frames, 3 digits from 24 frames. Numbered single textures like `Grunge_01.jpg` stay single. Force it per folder with `sequences`.

### Own previews
`<name>.preview.jpg|png|webp|gif` next to an asset replaces its thumbnail, `<name>.preview.webm|mp4` its hover preview. Inside a sequence folder `preview.png` / `_preview.png` works too.

## Using it

| Action                                   | Result                                                                                  |
|------------------------------------------|-----------------------------------------------------------------------------------------|
| **Double-click** / **Enter**             | Adds the asset to the active comp – at the playhead, above the selected layer, with the folder's blend/fit |
| **Drag** a card out of the panel and let go over After Effects | Added to the active comp at the playhead (same as double-click) |
| Right-click                              | Add with Screen/Add/Multiply/…, replace selected layers, import only, favorite, show in Explorer |
| Hover                                    | Video / sequence preview                                                                |
| `Ctrl+F` or `/`                          | Search (names and folders)                                                              |
| Arrows, `Ctrl+A`, `Shift`/`Ctrl`-click   | Selection                                                                               |
| `F`                                      | Toggle favorite                                                                         |
| `F5`                                     | Rescan                                                                                  |
| FFX preset: double-click or drag into AE | Applied to the selected layers                                                          |

Imports go into the project folder **"tfrog Library"**, with the library's folder structure rebuilt inside. Files that are already in the project are reused, not imported again. All of this can be changed under ⚙ › *Adding to After Effects*.

> **How drag works:** After Effects doesn't accept drags from extension panels. So the panel doesn't use the browser's drag & drop (that would show a 🚫 cursor over AE): it keeps the mouse while you hold the button, shows a small preview of the card inside the panel and a copy cursor everywhere. Let go outside the panel = add to the active comp at the playhead. Let go on a folder in the left bar = move the files there. `Esc` cancels.

## Look

⚙ › *Theme*: **After Effects** (default) takes AE's panel color, highlight color and UI font – including the brightness set in AE's Preferences › Appearance – and uses AE-like compact spacing. **tfrog** is the dark/lime look.

## Where things are

- Panel: `%APPDATA%\Adobe\CEP\extensions\tfrog.library`
- Settings & favorites: `%APPDATA%\tfrog\library\settings.json`
- Downloaded ffmpeg: `%APPDATA%\tfrog\library\ffmpeg`
- Thumbnail/preview cache: hidden `.tfrog_library` folder inside each library folder (`thumbs/`, `previews/`, `index.json`). It travels with the library, is rebuilt automatically when files change or go missing and can be deleted any time (⚙ › *Clear cache* / *Open cache folder*). If a library folder is read-only the cache goes to `%APPDATA%\tfrog\library\cache`.

## Troubleshooting

- **Panel missing in Window › Extensions:** run the installer again, restart After Effects completely.
- **"Node.js is not enabled":** broken install – run the installer again.
- **"Panel script isn't loaded":** ⚙ › *Reload panel*, or restart After Effects.
- **Nothing happens when dropping:** After Effects needs an active comp (click into the timeline or comp viewer once).
- **Debugging:** with the panel open, open `http://localhost:8099` in Chrome.
- **Uninstall:** `uninstall.bat`.

## Development

```
tfrog.library/          the CEP extension (this folder is what gets installed)
  CSXS/manifest.xml     version lives here (ExtensionBundleVersion)
  index.html, css/, fonts/
  js/core.js            Node side: scan, cache, ffmpeg, settings, file ops, updater
  js/app.js             panel UI
  jsx/host.jsx          ExtendScript: import / insert / replace / presets
version.json            version + sha256 of every panel file – read by the updater
tools/release.py        bumps the version and writes version.json
install.ps1 / .bat      installers
```

Releasing a new version:

```
python tools/release.py 1.2.0 "What changed"
git add -A
git commit -m "v1.2.0"
git push
```

`release.py` also refuses ES3-incompatible code in `jsx/` (ExtendScript breaks on reserved words like `native` or `class`, arrow functions, template strings). Run it **after** the last change – the updater checks every file against its sha256 and refuses mismatches. Installed panels only update to a higher version number.

For live development, link the repo instead of copying it (the in-panel updater is switched off for linked installs – use `git pull`):

```
mklink /J "%APPDATA%\Adobe\CEP\extensions\tfrog.library" "C:\path\to\tfrog-library\tfrog.library"
```

Fonts: Space Grotesk and JetBrains Mono (SIL Open Font License, see `tfrog.library/fonts`).
