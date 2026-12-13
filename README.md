# Library – asset browser for After Effects

A panel for After Effects that turns a folder structure into a browsable library: overlays, images, green screens, image sequences (also EXR), audio, AEP projects and FFX presets – with thumbnails, frame scrubbing on hover, AI search, favorites. Double-click or drag an asset into After Effects to add it to the active comp.

## Install (from GitHub)

**Easiest (Windows):** download [`Install-Library.bat`](https://github.com/TFrogVFX/tfrog-library/releases/latest/download/Install-Library.bat) and double-click it. It loads the newest version straight from this repository, checks every file (sha256) and installs it for your user.

**Or as one line:** press Start, type `PowerShell`, press Enter, paste this and press Enter:

```powershell
irm https://raw.githubusercontent.com/TFrogVFX/tfrog-library/main/install.ps1 | iex
```

Then start After Effects → **Window › Extensions › Library** → **Choose library folder**. Needs After Effects 18.4 (2021) or newer.

**Update by hand** (e.g. the panel hangs and can't update itself): [`Update-Library.bat`](https://github.com/TFrogVFX/tfrog-library/releases/latest/download/Update-Library.bat) – closes After Effects (save first, it asks) and installs the newest panel from GitHub.

**ZXP Installer (Windows & macOS)** still works: [`tfrog-library.zxp`](https://github.com/TFrogVFX/tfrog-library/releases/latest/download/tfrog-library.zxp) into the [aescripts ZXP/UXP Installer](https://aescripts.com/learn/zxp-installer/). If it put the panel into a write-protected folder, the first update moves it into your user folder – from then on it updates itself like the GitHub install.

**ffmpeg** makes the thumbnails. The panel looks for it in the PATH, WinGet, Scoop, Chocolatey and `C:\ffmpeg\bin`; if there is none it offers to download it once (one fixed static build from [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds), ≈ 200 MB – its checksum is written in the panel, another file is not installed).

## Updates – inside After Effects

When the panel opens it looks for a newer **release** of this repository (at most once an hour). A new version is **downloaded, checked and installed right away, and the panel reloads itself** – no new installation, library folders, favorites and settings stay. Only when the manifest changed (e.g. the panel name) After Effects has to be restarted once; the status bar says so. ⚙ › *Updates*: install automatically / only notify / off, *Check now*.

## Building your library

Nothing at hand yet? **Make a starter library** (on the empty panel, or `Ctrl+K` › *Make a starter library*) makes a few overlays on your computer with ffmpeg – light leaks, film grain, dust, a flash, a vignette, letterbox bars, about 15 MB in `Documents/Library for After Effects/Starter library` – in folders that are set up for them. Nothing is downloaded.

Folders become categories:

```
Library/
├─ Overlays/
│  ├─ _library.json           ← optional: {"blendMode": "screen"}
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
- **Drag assets onto a folder on the left** to put them there – **only in Library**: on disk the files stay where they are. In the panel they show up in that folder (with its folder settings) and are imported into its folder in AE; the tooltip says *On disk: …*. Drop them back on their own folder – or right-click › *Back to its own folder* – to undo it.
- New files in the library folders are picked up automatically (folder watching), F5 rescans.

### Folder settings (`_library.json`)
Right-click a folder › **Folder settings**. They apply to the folder and all subfolders:

| Key         | Values                                                                 |
|-------------|------------------------------------------------------------------------|
| `blendMode` | `screen`, `add`, `multiply`, `overlay`, `soft_light`, `lighten`, …     |
| `fit`       | `none`, `contain`, `cover`, `width`, `height`                          |
| `label`     | `1`–`16` – an After Effects label: colored dot in the folder bar, and layers from here get that label in AE (older `color` values become the closest label) |
| `sequences` | `true` = always detect image sequences, `false` = never                |
| `fps`       | e.g. `24` – the frame rate image sequences from here get in After Effects (see below) |
| `fill`      | `true` – *Layer length: until the end of the comp*: the layer lasts from where it starts to the comp's end, a shorter clip is repeated until there (light leaks, grain, dust) · `"layer"` – *as long as the selected layer*: over the layer(s) selected in the comp, from where they start to where they end |
| `fx`        | *Effect* every layer from here gets: `"key"` – Keylight with its Screen Colour set to the green / blue found in the clip · a preset file, e.g. `"presets/My key.ffx"` (a path inside the folder, or a whole path) – any animation preset saved in After Effects · `"none"` |
| `loop`      | e.g. `3` – *Repeat*: how often a clip plays in a row (Interpret Footage › Loop) |
| `opacity`   | `0`–`100` – the layer's opacity                                        |
| `alpha`     | `straight`, `premul`, `ignore` – how After Effects reads the alpha channel (Interpret Footage › Alpha), for clips that come in with a dark or bright edge |
| `exrLayers` | e.g. `"albedo, C"` – EXR preview layers for this folder (see below)    |

### Image sequences (PNG, TIF, DPX, EXR …)
Numbered images (`name_0001.png …`) become one sequence asset: 4+ digits from 8 frames (EXR/DPX renders: from 3 frames), 3 digits from 24 frames (EXR/DPX: 8), unpadded numbers (`render.1.exr … render.240.exr`) from 8 EXR / 24 other frames. Numbered single textures like `Grunge_01.jpg` stay single. Force it per folder with `sequences` – *always detect* also takes numbered files with **gaps** (renders on twos, deleted frames) as one sequence; the hover preview and After Effects then play the frames one after another, without placeholders for the missing numbers.

**Frame rate:** by itself After Effects gives an imported sequence the frame rate from its own preferences (*Preferences › Import › Sequence Footage* – 30 fps unless you changed it). ⚙ › *After Effects* › *Sequence frame rate* sets another one for every sequence the panel imports (e.g. `24`), Folder settings › *Sequence fps* one for a folder and its subfolders. `0` / empty = After Effects' own. Sequences that are in the project already keep theirs.

**EXR** (also from Houdini/Karma, Nuke, Blender …) is shown converted from linear to sRGB. For a sequence only 11 frames are read (thumbnail + hover strip), so even long 4K EXR sequences are quick. 

**EXR preview layer** – multi-layer EXRs (Karma, Blender, Redshift …) show the render layer you prefer, **only in the panel** (thumbnail, hover strip, AI search); After Effects gets the EXR as it is.
- ⚙ › *Thumbnails* › *EXR preview layer*: a list like `C, Albedo, Combined` – the first name a file has wins. `Combined` also finds `ViewLayer.Combined`; `RGBA` is the plain R/G/B. None found: the plain RGBA, else the first layer.
- **Per folder** (Folder settings › *EXR preview layer*): its own list for the folder and its subfolders. The dialog shows **every layer name in the folder and how many files have it** – click one to put it first.
- **Per file**: right-click › *Preview layer* lists the file's layers (with many layers: *Preview layer: … ›* opens the list); *Automatic* goes back to the lists.
- **DWAA / DWAB EXRs** (Blender's lossy EXR codec): ffmpeg can't decode them, so the panel decodes them itself – only the picked render layer, in up to 4 background workers (never on the panel's own thread, so it can't freeze) – and hands ffmpeg a small plain copy for the thumbnail and hover strip. EXR headers are read in the background too (network drives). The decoder is three.js's EXRLoader (MIT), adapted for multi-layer files.
- **Multi-part EXRs** (Blender writes its render passes as parts): the parts are the layers, named like the part (`ViewLayer.Combined`). For the preview only that part's data is copied into a temporary file for ffmpeg – nothing is decoded twice, your file isn't touched.
- Cards of multi-layer EXRs show the layer they show (e.g. **albedo**). Changing a list makes only the previews that change again.

### Scene thumbnails of cutters (AMVerge …)
Scene cutters like AMVerge save a picture next to every clip (`Show_0001.mp4` + `Show_0001.jpg`). Such a picture – same name as a clip in the same folder – is **used as the clip's thumbnail**: it is not listed as an asset or image sequence, and the panel makes no second thumbnail (saves disk space; thumbnails show up at once). ⚙ › *General* › *Pictures named like a clip are its thumbnail* switches it off; per folder `"pairThumbs": false` in `_library.json`.

### Own previews
`<name>.preview.jpg|png|webp|gif` next to an asset replaces its thumbnail, `<name>.preview.webm|mp4` its hover preview. Inside a sequence folder `preview.png` / `_preview.png` works too.

## Using it

| Action                                   | Result                                                                                  |
|------------------------------------------|-----------------------------------------------------------------------------------------|
| **Double-click** / **Enter**             | Adds the asset to the active comp – at the playhead, above the selected layer, with the folder's blend/fit |
| **Drag** a card out of the panel and let go over After Effects | Added to the active comp at the playhead (same as double-click) |
| **`Shift+Enter`** (right-click › *Add over the selected layer*) | Over the layer(s) selected in the comp: from where they start to where they end, right above them – a shorter clip repeats. For overlays on one cut. |
| Several assets + hold **`Ctrl`** (double-click, Enter or drag) | One after another on the timeline instead of stacked – each starts where the previous ends, in the order you clicked them (the small numbers top right on the cards). A still image gets 2 seconds (⚙ › *After Effects* › *Still images*) |
| Right-click                              | Add with Screen/Add/Multiply/…, replace selected layers, import only, favorite, show in Explorer |
| Hover                                    | Scrub through 10 frames of the clip with the mouse (or play a preview video – ⚙ › *General*) |
| `Ctrl+F` or `/`                          | Search (names and folders)                                                              |
| **✦ AI** in the search field             | AI search: describe a scene (“girl crying in the rain”) and press Enter                 |
| `−` / `+` (Grid: N cols), `Ctrl` + mouse wheel | Number of columns (1–12)                                                       |
| Arrows, `Ctrl+A`, `Shift`/`Ctrl`-click   | Selection                                                                               |
| `F`                                      | Toggle favorite                                                                         |
| `1`–`5` / `0`                            | Star rating / remove rating                                                             |
| `T`                                      | Tags of the selected assets                                                             |
| `H`                                      | Hide the selected clips / show them again                                               |
| Right-click › **Audio track**            | Which audio track of the clip After Effects gets (it plays only the first one by itself) |
| `F5`                                     | Rescan                                                                                  |
| FFX preset: double-click or drag into AE | Applied to the selected layers                                                          |

### Project structure in After Effects
⚙ › *After Effects* › *Project folders*: where imported files go in the project panel. Presets (library folders rebuilt, by type, one folder, project root) or your own pattern, e.g. `Footage/{type}/{root}`:

| Placeholder | Becomes |
|---|---|
| `{root}` | name of the library folder |
| `{folder}` | its subfolders (as several folders) |
| `{top}` | only the first subfolder |
| `{type}` | Videos / Images / Sequences / Audio / Projects / Presets |
| `{ext}` | file type (MOV, EXR …) |

**Names only for AE:** right-click a folder › *Name in After Effects …* – the new name shows in the left bar, the breadcrumb and the search too (hover it to see the name on disk). Folders renamed directly in the AE project panel show up the same way as soon as you go back to the panel.

**Drag folders in the left bar** (several with `Ctrl`/`Shift`-click) onto another folder to put them there – in the left bar and **in After Effects**; on disk nothing changes (hover a folder: *On disk: …*). So you can make a folder “Your Lie in April”, drag all episodes in and fold it up. Drag one back onto its old place, or right-click › *Back to library structure in AE*, to undo it.

**Own structure:** *Edit structure …* (or right-click a library folder › *Name in After Effects …*) shows the folder tree of the project panel. Create folders, rename them, drag them around, delete them – names here are **only for After Effects**, the folders on disk keep their names. Each folder shows which library folder fills it (`← 030_Grunge/010_blackWhiteGrunge`). New library folders appear in it by themselves.

Folders the panel creates in AE carry a small tag in their comment (`[lib:…]`). So you can also rename or move them directly in the project panel – the next import still goes into the same folder instead of making a new one.

*Sort imported items now* moves everything already imported from the library into the current structure (one undo step); empty folders left behind are removed. Files that are already in the project are reused, not imported again.

### Subfolders
- Right-click a library folder › **Include subfolders** (or in ⚙ › *Folders*): off = only the files directly in that folder.
- The **Subfolders** switch above the grid (show the content of subfolders too) is remembered per folder; subfolders take over the setting of their parent unless you set them differently.

> **How drag works:** After Effects doesn't accept drags from extension panels. So the panel doesn't use the browser's drag & drop (that would show a 🚫 cursor over AE): it keeps the mouse while you hold the button, shows a small preview of the card inside the panel and a copy cursor everywhere. Let go outside the panel = add to the active comp at the playhead. Let go on a folder in the left bar = show the clips there (only in Library, nothing moves on disk). `Esc` cancels.

### Ratings, labels, tags, My folders

- Right-click an asset: **Rating** (★1–5, keys `1`–`5`, `0` removes), **Label**, **Tags …** (`T`) and **Add to My folders …**. All work on several selected assets at once.
- **Labels are After Effects' 16 label colors** – with the colors and names set in AE › Preferences › Labels (read when the panel opens and again whenever you click back into it – so changes there show up right away; ⚙ › *After Effects* › *Read from AE* does it by hand). A clip's label – or its folder's (Folder settings › *Color*) – becomes the **layer's label in AE** when you add it, and the footage's in the project panel (switch: ⚙ › *After Effects* › *Colors become layer labels*). Labels of older versions moved to the closest AE label.
- **Tags** are found by the normal search; `#fire` shows only assets with a tag that starts with “fire”.
- **My folders**: folders that exist **only in Library** – nothing is created or moved on disk or in AE. They stand with the library folders in the left bar (**+ New folder (only in Library)** and **+ Add library folder** sit right under *Recently used*; what they make is listed below with the other folders). Drag clips onto them, drag **library folders** into them (a whole library like *SFX* too), drag one of them onto another to nest it; right-click › *New subfolder …*. Dropping a library folder on free space in the left bar – or right-click › *Take out of …* – puts it back in its place. A folder shows its clips, its subfolders' and those of the library folders inside. Right-click › *Folder settings* – blend mode, scale and color used when you add clips while the folder is open (inside it, a library folder's own settings come first). A clip can be in many of them.
- **In / Out:** right-click a clip › **In / Out …** – look through the clip, set In and Out (drag the two handles, `I` / `O` at the playhead, `←` / `→` step a frame, or type the times). Only that part goes onto the timeline when you add the clip to a comp – double-click, drag, *one after another*. The card shows **✂** with the length of the part; *Whole clip again* clears it. The file itself is not touched (whole episodes, long recordings).
- **Hide:** right-click › **Hide** (or `H`) takes clips you never want to see out of the grid, the counts, search and AI results – the file stays where it is. **“N hidden”** in the status bar (or right-click an empty spot in the grid) shows them dimmed; right-click › **Show again** (or `H`) brings one back. Hidden is kept with the clip like its tags.
- Kept in `%APPDATA%\Library for After Effects\` (`library-tags.json`, `library-lists.json`) – not in the files, with the clips' paths *inside* their library folder.
- **Moving and renaming keeps all of it** – in the panel and in Explorer: a file or folder that is moved or renamed inside a library folder (or goes to another library folder) keeps rating, label, tags, favorite, In/Out, its place in My folders and scene packs – and its thumbnail, hover strip and AI vectors are kept instead of made again. The panel recognises a file by name, size and time (renamed: by size and time, when nothing else looks the same).
- **A library folder that lies somewhere else now** (moved, renamed, another drive letter): right-click it › **Folder moved or renamed …** (or ⚙ › *Folders* › *Moved …*) and point at where it is – everything above comes along, thumbnails and the AI index too.
- **As a file:** ⚙ › *Updates* › *Tags, ratings, favorites* › **Save to a file …** writes tags, ratings, labels, In/Out and favorites of all clips into one file (a backup, or for another computer); **Read from a file …** takes them over – tags are added, ratings and labels from the file replace. A folder of the file goes to the library folder with the same path, else the same name.

### Filter buttons

Next to *All / Video / Image …*:
- **Unused** – only what is not in the open After Effects project yet. Assets that are already in the project have a green **AE** badge (updated when you come back to the panel and after adding).
- **+** makes your own filter button: type, length (min/max seconds), resolution (720p … 4K), landscape/portrait/square, with/without sound, with/without alpha, rating, label, tag. Right-click a button to edit or delete it. Several buttons can be on at once – then everything has to match; they also filter AI results.

## AI search

Like *Scene Scout* in AMVerge: click **✦ AI** in the search field, describe what you're looking for and press Enter – clips and images are sorted by how well they match. It uses Google's **SigLIP 2** (`google/siglip2-so400m-patch16-naflex`) on your graphics card and looks at the thumbnail plus the 10 frames of the hover strip of every clip.

- **Install AI** (⚙ › Updates › *Install own AI …*, or the button wherever AI is missing): one click puts everything into **one folder** (`%LOCALAPPDATA%\Library for After Effects\AI`, or one you pick) – its own Python 3.12, PyTorch for your graphics card (CUDA version picked from the NVIDIA driver, CPU without NVIDIA) and the AI parts for AI search, Upscale, Depth map and Scene cut, plus the models you tick (≈ 8 GB with SigLIP 2). Independent of AMVerge and of any other Python; nothing outside that folder is changed. *Remove* deletes the folder again.
- **With AMVerge:** without an own install the panel uses AMVerge 2's environment (Python + models) automatically. Once installed, the own one is used – tick *Prefer AMVerge's AI* to switch back.
- Any other Python: ⚙ › *AI search* › *Python* – with `torch`, `transformers`, `pillow` and `numpy` (and `amverge` for the tools).
- The index is built in the background after the thumbnails (status bar: *AI index · N*) and stored next to the thumbnails (`ai/`). Only new or changed files are indexed again.
- **Starts in a moment, little memory:** the model loads in two parts, only when needed – *words* for a text search (a few seconds), *pictures* for indexing and search by picture (unloaded again 2 minutes after). Characters, *Find similar scenes* and words you searched before need no model at all – their results come straight from the index. The index is read from disk as needed (float16, memory-mapped) instead of being copied into RAM. After 15 minutes without a search everything is freed (⚙ › *Unload after*), so VRAM and RAM are free for After Effects.

**Scenes around a hit:** right-click a result › **Show in its folder** jumps to the clip in its folder (e.g. the episode), selected in the middle of the panel with its neighbouring scenes around it. **← AI results** in the breadcrumb goes back to the search. Works from favorites, recent and the normal search too.

**Characters – order and series:** above the characters, *By series* | *All* switches between a line per series (anime) and every character side by side; *Sort: … ▾* orders them by name, scenes found, clips, newest or **My own order** (drag a character onto another to put it before or after it). A series normally comes from the folder a character's clips share; **+ New series …** makes one of your own – drag characters onto its line or right-click a character › *Series …*. Right-click the line of a series to rename or delete it.

**The same clip in several sizes:** `leak_01_1080p.mov` and `leak_01_4K.mov` in one folder (same length, same shape, the sizes their names say) show as one card with a badge like *4K · 1080p*. Added to a comp, After Effects gets the smallest one that doesn't have to be scaled up there (following the folder's *Scale*). Click the badge to see every size as its own clip, right-click to add one size on purpose. ⚙ › *After Effects* › *One card for the sizes of a clip* switches it off.

**Similar scenes:** right-click a clip or image › **Find similar scenes** – all clips that look like it, best first (the clip has to be in the AI index).

**Search by picture:** drop a picture from Explorer onto the search field, or copy one (screenshot, browser …) and paste it into the search field with `Ctrl+V`.

**Search in several folders:** with ✦ AI on, click **in: all folders ▾** above the results and tick the folders (or *Everything*). The list looks like the left bar – folders you put inside other folders are there too, with their After Effects names; a ticked folder includes everything shown inside it.

**Look-alikes:** the same scene several times – the opening or ending of every episode, a recap – shows up only once in AI results, the best match. **⧉ +3** on its card shows the others, *⧉ N look-alikes hidden* above the results shows all of them. ⚙ › *AI search* › *Look-alikes*: show all, hide only identical ones, look-alikes (default) or very similar ones too.

## Tools: Upscale, Depth map, Scene cut, Slow motion, Sound in space

**Tools** in the header (the wand), or right-click assets › *Tools*. Sources: the library selection, files dropped onto the tools window, or **Selected in After Effects** (the selected layers of the active comp, else footage selected in the Project panel).

**Pre-comps** (Upscale, Depth map, Slow motion): a selected pre-comp layer works like a clip. It has no file, so After Effects renders it first with its render queue – only the part of the layer you see – into a temporary file that is deleted afterwards; the result comes back onto the same frames (*Replace the layer* / *Add above*) and is saved next to the project. Output › *Pre-comp* picks the output module template (*Automatic*: “High Quality” or “Lossless”, else After Effects' default; *Other templates …* lists yours). While it renders After Effects is busy, and what waits in your render queue is not rendered along. “Lossless” files are big (1080p: about 9 GB a minute).

- **Upscale** – every upscaler AMVerge has (Fallin Soft / Fallin Strong / ShuffleCUGAN, Real-ESRGAN, ArtCNN, Anime4K); **✓** = downloaded, the others are downloaded the first time (or copied from AMVerge if it already has them). 2× or 4× (what the model can), file quality and a size limit. Videos, pictures and image sequences.
- **Depth map** – Depth Anything V2 (Small / Base / Large), grayscale (white = near) or colors, detail.
- Both run AMVerge's open AI tools (`python -m amverge …`) on your graphics card – in the panel's own AI install (see *AI search › Install AI*) or AMVerge 2's.
- Results go into a subfolder next to the file (*Upscaled*, *Depth maps*), next to it, or a folder you choose. **Then in After Effects:** *Replace the layer* (upscale: the picked layer gets the new file and is scaled so it stays the same size in the comp; its anchor point goes to the middle of the clip and the clip to the middle of the comp – unless they are animated), *Add above the layer* (depth map: same timing and position), *Import into the project* or nothing.

**Scene cut** – finds the cuts in a video and splits it into its scenes, like AMVerge: **AI (TransNetV2)** or **Simple** (ffmpeg's scene change detection – works without the AI). Sensitivity, very short scenes merged into the one before. Everything is cut by frame number, so every clip starts exactly on its first frame.
- **1-frame scenes** (a flash, a frame left over at a cut): *Delete them* (default – no clip for it, in AE the piece is removed) or *Keep them*.
- *Clips*: one file per scene (`name_0001.mp4` … numbered without gaps) – into a folder `<name> scenes` next to the video, next to it, or a folder you choose. **Folders you chose stay in the list** and can be picked again; *In that folder*: one subfolder per video or all clips straight into it. **Exact cuts** (new H.264, frame-exact) or **fast** (no re-encode, cuts on the nearest keyframe). **All audio tracks** of the video are kept, with their names and languages (After Effects plays only the first one; Premiere shows them all). Clips of an earlier cut of the same video are replaced (the panel asks first). They show up in the library right away.
- *Then in After Effects* (clips): **Import into the project** (into their library folder, else a bin `<name> scenes`) or **Put them where the scenes are** – for a layer from AE every clip lands exactly where its scene is (the original layer is switched off), a library video goes in one after another from the playhead.
- *In After Effects* instead of clips: **Split the layer** at every cut (one layer per scene, like `Ctrl+Shift+D`) or only **markers** (“Scene 1, 2 …”) – for the selected layers, or a library clip is added at the playhead and split there.
- Every clip is checked after cutting (frame count from the file itself): a clip that ended up with a single frame is deleted. For older cuts: right-click a folder in the left bar › **Delete 1-frame clips …** – finds them in that folder and everything inside it, *Select them* shows them, *Delete* moves them to the Recycle Bin (the other clips keep their names, so nothing breaks in AE). Very short clips show their frame count on the card (`1f`, `3f`) instead of `0.0s`.
- **Progress:** the steps (finding cuts › cutting clips › into After Effects), the whole bar and this step, frame X of Y with the time in the video, clip N of M, how fast (× real time) and about how long it still takes.

**Slow motion** – AI frame interpolation made for anime: real slow motion (2×, 4×, 8× slower) or smoother motion at a higher frame rate (24 → 30/48/50/60/120 fps; 23.976 becomes 59.94).
- **Models:** *Best for anime – GMFSS Fortuna* (cleanest lines, fewest warped faces, slower) or *Fast – RIFE 4.6*. Both come in one download the first time (≈ 100 MB, also in ⚙ › Updates › AI and in *Install AI*). They are taken from the [vsgmfss_fortuna](https://github.com/HolyWu/vs-gmfss_fortuna) package (MIT) – only the network code and weights, no VapourSynth, no CuPy – and run in the panel's own AI install or AMVerge 2's PyTorch.
- **Anime is drawn on twos or threes:** a drawing stays for 2–3 frames, so interpolating the video as it is keeps the stutter. *Repeated drawings › Skip them* (default) finds the repeats, interpolates only between the real drawings with the right in-between times and then makes the new frame rate. A drawing that stays longer (a hold) stays still and only moves in the last steps before the next drawing. *Grainy video* for film grain or noise that changes every frame; *Off* treats every frame as new.
- **Never across a cut:** scene changes are found with TransNetV2 (when the AI has it – the same as Scene cut) plus a picture comparison; at a cut the last drawing simply stays.
- **Only a part:** the preview plays the clip – **In** / **Out** (or keys `I` / `O`, or type the times) render only that part. Layers from After Effects bring the part that is seen in the comp by themselves (plus a few frames for the last drawings).
- **Test 2 s** renders two seconds from In (or from where the clip stands) and plays them – in slow motion as slow as After Effects will play them. Fast moves, smears and impact frames can show artifacts – that's how the technique works, so check the test first.
- **The model stays loaded** between clips (a queue, several tests in a row) – only the first one waits for RIFE / GMFSS to load. It is freed 3 minutes after the last job.
- **File:** ProRes 422 HQ (`.mov`, best for editing) or H.264 (`.mp4`), into *Slow motion* next to the file, next to it or a folder you choose. Slow motion files have the same length as the original with 2–8× the frames (e.g. 95.9 fps) and no sound; *smoother* files keep the sound.
- **Then in After Effects:** **Replace the layer** – the layer gets the new clip with **Time Stretch** 200–800 %: it starts where the layer starts, on the same frame, and runs on as slow motion (*smoother*: same timing; the comp needs the higher frame rate to show it – the panel says so). **Add above the layer** does the same with a new layer (same label). Or import it, or nothing.
- **Speed (RTX 3090, roughly):** RIFE in 1080p about real time to a few seconds per second of clip, GMFSS clearly slower – minutes per clip. *Motion detail › Lower* for 4K or when the graphics card runs out of memory. Without an NVIDIA card it runs on the CPU (very slow).

**Sound in space** – makes a sound come from somewhere in the scene. *Simple* or *Advanced* at the top (remembered); both work on the same sound, so you can start simple and fine-tune in Advanced.
- **The sound:** the library selection, the selected layer in After Effects, or a file. **Pre-comps** work too: select the pre-comp layer and click *After Effects* – the panel mixes its sound (every clip in it and in comps inside it, with start, in/out, time stretch, audio levels, mute and solo; time remapping, reversed layers and audio effects are left out and named). *Play*, loop, *Original* to compare.
- **Simple:** pick a *look* – **Device** (phone call, speakerphone, radio, TV, walkie-talkie, megaphone, announcement, record player), **Place** (next room, behind a door, car, bathroom, stairwell, tunnel, big hall, church, cave, street, far away, underwater) or **Mood** (as it is, thoughts, flashback, dream). Hover one to see what it is. Then *How strong* (0 % the sound as it is … 100 % the full look), *Direction* (in front, left, right, behind), *Distance*, *Volume* – and save.
- **Advanced:** the plan from above (you in the middle, looking up – drag the speaker, the bar on the right is the height, 5–100 m), *Record a movement* (it plays – drag the speaker and it moves like that), *Far away sounds quieter and duller*, speakers or headphones (3D). **What plays it** – a device or what muffles it (door, wall, water) with *How strong*; **Where does it play** – 16 rooms with *How much room you hear*. Each section has **Details** with every single slider (filters, distortion, compression, hiss, stereo width, room time, damping, size, Doppler) and the WAV format (16/24 bit, length).
- **Keyframes** (Advanced): the **◷** next to a slider animates it like the stopwatch in AE, `K` sets a position keyframe at the playhead. Keyframes sit in one row per animated thing under the waveform – click selects, `Ctrl`/`Shift`-click adds, drag a box around several, drag to move them, `Del` or right-click deletes, `Ctrl+A` selects all; *Smooth / Linear* and *Delete* sit right under them.
- **Length:** *Same as the clip* (default) – the WAV is exactly as long as the sound it was made from, the room fades out at the end; or *With the room ringing out* (longer). In AE the new layer gets the same in/out points and time stretch as the original (plus the tail if kept).
- **Export WAV** – with *Then in AE: Add to the comp*, the new sound goes above the original layer (or pre-comp) and the original's sound is muted. The sound of a pre-comp is saved next to the AE project.

## Scene packs – share clips

A **scene pack** is one file (`Violet Evergarden S1.scenepack`, a ZIP inside) with clips and everything the panel knows about them: tags, ratings, labels, the names of the audio tracks (and which one was picked), thumbnails and hover strips – optionally the **AI search index** too, so AI search finds the clips right away for whoever imports it, without indexing them again.

- **My scene packs** (**Tools › Scene packs**): your packs as cards (up to four clips as the cover), in the same columns as the clips. Double-click one to go in and see its clips – they work like everywhere else (drag into AE, preview …). They're lists **only in Library**, separate from your library folders: nothing is copied or moved.
- **Fill them over time:** right-click clips (several selected), a folder in the left bar or one of My folders › **Add to scene pack …** › a pack (✓ = already in it) or *New scene pack …*. A clip that's in the pack already – or a copy of it (same name, size and time) – isn't added twice; the panel says so. In a pack: right-click › *Remove from this scene pack* (the file stays).
- **Export:** right-click a pack › **Export …** (or *⇪ Export …* at the top inside it) – name, made by, tags, where to save. A pack started from a folder keeps that folder's subfolders and folder settings (blend mode, color …) in the file. Clips that aren't in the library right now are left out (*⚠ not found* at the top – click to take them out).
- **Size:** *Original files* (exact copies – videos hardly get smaller in a ZIP) or *Smaller*: the videos become H.264 while packing (all audio tracks stay) – a smaller file, a bit lower quality.
- **Import:** drop the `.scenepack` file onto the panel (onto a folder in the left bar: that folder is offered first), or right-click a folder › **Import scene pack …** (also in Tools). The panel shows the pack first – who made it, how big, and **every clip with its picture**: click a clip to leave it out (*All* / *None*, and a search box in big packs) – and unpacks the rest into a folder you pick (a new subfolder named after the pack by default). Only videos, pictures and sounds come out of a pack; anything else in it stays out. Tags, ratings, labels and the picked audio tracks come along, the thumbnails are used straight away (nothing to make), the AI index goes into the folder's index (same AI model only). A folder that isn't in the library yet becomes a library folder. Clips that are already there (same size) are not unpacked again. With *Also put it in my scene packs* (on by default) it also shows up under Tools › Scene packs – switch it off to get the clips only into the library. Imported again: the same pack gets the new clips, no second one.
- **Sharing** is the file itself – Discord, Google Drive, a USB stick. Every pack carries a short note (`READ ME.txt`): the clips are excerpts of other people's work, shared for editing practice – they belong to their owners, not to sell.

## Color correct (experimental)

Select footage layers in the comp, then type **`color correct`** (or `cc`) into the search field and press Enter – or Tools › *Color correct selected layers*. The panel looks at the layer's file (10 frames over the visible part of the layer), finds where red, green and blue really start and end and puts a **Levels (Individual Controls)** first on the layer with each channel's input black/white there – in Lumetri's RGB parade every channel then reaches from 0 to 100. A few stray pixels are ignored, and so are **black bars** (letterbox/pillarbox), black frames and thin burnt-in lines at the edges – only the real picture counts. Running it again updates the same effect (*Color correct (Library)*).

## Listening to sounds

Audio files (WAV, MP3, AIFF, M4A …) and videos with sound get a **▶** on their card (videos: on hover). Click it – or select the card and press **Space** – and it plays in the bar at the bottom: pause, seek, loop, volume (drag all the way to 0 or 100, scroll over it, click the speaker to mute). At the end the bar stays full; ▶ plays it again from the start. On a playing audio card, click into the waveform to jump there. WAV/MP3 play directly; AIFF/M4A and the sound of videos are converted once by ffmpeg into a small OGG next to the thumbnails.

## Audio tracks (RawPrep, several languages)

After Effects plays only the **first audio track** of a video – a clip from RawPrep with *No music + Original*, or a Blu-ray with Japanese and German, would always sound like track 1. Library can give After Effects another track:

- **Right-click a clip › Audio track in After Effects** – every track with its name, language and channels (*2 · Japanese · Original · stereo*). Pick one; **Automatic** follows the rule below. Works on several selected clips at once.
- **⚙ › After Effects › Audio track** – the rule for all clips: *First track* (as After Effects does), *Track number …* (e.g. always 2), or *Track whose name contains …* – the first track whose name or language contains one of the words (comma-separated, e.g. `dialogue, japanese`).
- Cards with several tracks show **♪2/3** (the track After Effects gets / how many there are); the tooltip lists them all. The sound player (▶ / Space) plays that track, so you hear what you get.
- **Adding to the comp** (double-click, Enter, drag, one after another, *Replace selected layers*): for any track but the first, the clip comes in as **one layer** – a copy of the clip with the picked track as its first track (picture and sound copied, not re-encoded: a few seconds, and the clip's size on disk). It is named like the clip plus the track (*ep01.mov · Japanese · Original*). MOV and MP4 – other files get the WAV below.
- **⚙ › After Effects › … comes in as › The clip + a WAV of the track under it** instead puts a WAV of the track right under the clip (same timing) and mutes the clip's own sound – saves disk space with long episodes.
- **Scene cut** (*Import into the project* / *Put them where the scenes are*) does the same for every clip. With the WAV setting: if the source layer's sound was already off (e.g. a track below it plays), the clips stay silent too.
- **Sound in space** reads the picked track as well.
- The copies and WAVs are all kept in **one folder** – `%LOCALAPPDATA%\Library for After Effects\Audio track copies`. **⚙ › Thumbnails › Audio track copies** shows how much space they take, opens the folder, lets you pick another one, and **Delete all** frees the space (projects that use them show them as missing until you add the clips again – the panel makes them again then). The green **AE** badge and *Sort imported items now* treat them like the clip they were made from.

Clips cut by Scene cut keep **all** audio tracks of the video (with names and languages), so the choice works on them too. Premiere shows every track of a file anyway.

## Thumbnails & big libraries

When you add a folder you choose:
- **Create now** – all thumbnails right away, several files at once (⚙ › *Parallel jobs*, automatic = half your CPU cores)
- **In the background** – one file at a time with low process priority, you can keep working in AE
- **Later** – only the thumbnails you scroll to; start the rest any time (right-click the folder › *Thumbnails*)

**Short clips are done in batches:** up to 8 clips under a minute go through one ffmpeg run (probe + thumbnail + hover strip) instead of two runs per clip – starting ffmpeg costs more than decoding a few seconds of video. Broken files are retried on their own.

The status bar shows the progress (`Thumbnails 2.679 / 7.000 · 5 min`) with **❚❚ pause**, **Fast/Background** and **✕ stop**. ⚙ › *GPU decoding* lets ffmpeg decode H.264/HEVC/AV1 on the graphics card – *Automatic* for 4K and long clips, *Always* also for short clips (the GPU starts once per batch of 8), with automatic fallback to the CPU. Encoding the small JPGs and scaling stay on the CPU – they take only milliseconds.

**Same size on every monitor:** on a monitor with more pixels (4K) the panel is scaled up by itself so text is as big as on your Full HD monitor – it notices when you move it to the other monitor. If it isn't quite right: ⚙ › *General* › *Panel size* sets the size for the monitor the panel is on right now (remembered per monitor).

**Save disk space:** ⚙ › *General* › *Hover on videos* › *Play the clip itself* plays the original file in the card instead of using a frame strip – no extra files for H.264/VP9/AV1 clips (ProRes, HEVC or clips with alpha still get a strip). Together with AMVerge's pictures as thumbnails, a cut AMVerge folder needs almost nothing in the thumbnail folder.

Folders with thousands of clips stay fast: only the visible cards exist in the panel (virtual grid), thumbnails are small JPGs (⚙ › *Size*: 192 / 320 / 480 px), and hovering shows a strip of 10 frames instead of a video. Long clips are not read completely – ffmpeg jumps to 10 points.

**The library is there when the panel opens:** what the last scan found is saved next to the thumbnails (`scan.json`), so the panel shows your folders and clips at once and reads the library folders behind it – what changed meanwhile is corrected a moment later. Thumbnails that are still missing are made for the cards on screen first; cards you only scrolled past go back in the queue.

**Drives that come and go:** a library folder that can't be reached (network drive, external disk) is looked for again by itself – after 30 seconds, then less often, and whenever you click into the panel – and read as soon as it is back. A folder that is suddenly completely empty (the drive is mounted before its content is there) keeps its thumbnails, AI index and the places of its clips.

**Removing a library folder** (right-click › *Remove from library*) deletes its thumbnails, strips, preview videos and AI index – never your files.

## Look

The panel takes After Effects' own panel color, highlight color and UI font – including the brightness set in AE's Preferences › Appearance – and uses AE-like compact spacing.

## Where things are

- Panel: `%APPDATA%\Adobe\CEP\extensions\Library for After Effects`
- Settings, filter buttons, the state of the panel: `%APPDATA%\Library for After Effects\library-settings.json`
- Favorites, recently used, My folders, scene packs: `…\library-lists.json` · ratings, labels, tags, In/Out: `…\library-tags.json` (clips are named by their path inside the library folder)
- Each of these three files has a **`.bak`** next to it – its last good state, made again every 10 minutes at most. A file that can't be read when the panel opens (cut off or empty after a power cut or a full disk) is put aside as `<name>.damaged-…` and the backup is loaded; the panel never saves over a file it could not read
- `settings.json` and `library-meta.json` in the same folder are from versions before 1.18: read once, never changed again (an older panel finds everything as it left it)
- Downloaded ffmpeg: `%APPDATA%\Library for After Effects\ffmpeg`
- Copies / WAVs of picked audio tracks: `%LOCALAPPDATA%\Library for After Effects\Audio track copies`
- Own AI install: `%LOCALAPPDATA%\Library for After Effects\AI` (`venv/` Python + packages, `hf/` and `amverge/` models, `vfi/` the slow motion models). ⚙ › *Updates* › *AI*: what is installed, *Check for updates*, *Update packages* (PyTorch, amverge, transformers …), *Open folder*, *Remove*, and every model on its own – *Download*, *Update* (when a newer one is online), *Re-download*, ×, or *Copy from AMVerge* when AMVerge 2 already downloaded it.
- Thumbnails: **one thumbnail folder** – `%LOCALAPPDATA%\Library for After Effects\Thumbnails` – with one subfolder per library folder (`030_Grunge-1a2b3c4d/` with `thumbs/`, `strips/`, `audio/`, `previews/`, `ai/`, `index.json`). ⚙ › *Thumbnails*: another place (e.g. a fast SSD), *Open*, *Clean up* (deletes thumbnails of folders no longer in the library), or *Inside each library folder* (hidden `.library_thumbnails`, travels with the library). Switching moves the existing thumbnails – nothing is made twice. Thumbnails from older versions (inside the library folders) are moved into the thumbnail folder automatically.

## Troubleshooting

- **Panel missing in Window › Extensions:** run the installer again, restart After Effects completely.
- **"Library did not start":** a file of the panel is damaged or a script stopped with an error – the panel says which, and *Install the newest version again* loads the newest release (every file checked). `Update-Library.bat` does the same from outside After Effects.
- **An update made things worse:** Settings › System › *Go back to it …* puts the version before the last update in place again (it stays on the computer); the *Library did not start* screen has **Go back to version …** too. The version you left is not installed again by itself.
- **"Node.js is not enabled":** broken install – run the installer again.
- **"Panel script isn't loaded"** or **"still runs the panel script of an older version":** restart After Effects once. (Before 1.9 the panel could keep running the AE-side script of the version After Effects was started with after an update – that's why *one after another* did nothing.)
- **Nothing happens when dropping:** After Effects needs an active comp (click into the timeline or comp viewer once).
- **Debugging** (git checkout only – the `.debug` file isn't part of installed panels): with the panel open, open `http://localhost:8099` in Chrome.
- **Uninstall:** `uninstall.bat` (or remove it in the ZXP Installer).

## Folders and names

All of the panel's folders are named **Library for After Effects** – the panel itself in `Adobe\CEP\extensions`, the settings in `%APPDATA%`, thumbnails / AI / audio track copies in `%LOCALAPPDATA%`; folder settings are `_library.json`, thumbnails inside a library folder `.library_thumbnails`. Versions before 1.14 used folders named after tfrog: the panel moves them once by itself (a folder that is in use stays and keeps working until the next start), copies itself into the new panel folder and asks for one restart of After Effects. **⚙ › About** says who made it.

## Development

```
tfrog.library/          the CEP extension (this folder is what gets installed)
  CSXS/manifest.xml     version lives here (ExtensionBundleVersion)
  index.html, css/, fonts/
  js/boot.js            loaded first and on its own: shows why the panel did not start, can install the newest release again
  js/core.js            Node side: scan, cache, ffmpeg, settings, file ops, updater
  js/core/              parts of core.js in their own files (zip, net, pictures) – each a <script> before core.js in index.html
  js/app.js             panel UI (also: scene packs)
  js/exr.js, exrtool.js EXR decoder for DWAA/DWAB (three.js EXRLoader, MIT) + small plain copies for ffmpeg
  js/tools.js           tools window: upscale, depth map, scene cut, slow motion, sound in space
  ai/library_interp.py  slow motion: anime-aware frame interpolation (GMFSS Fortuna / RIFE)
  jsx/host.jsx          ExtendScript: import / insert / replace / presets
version.json            version + sha256 of every panel file – read by the updater
version.json.sig        signature of version.json – there once a release key is set (see below)
tools/release.py        checks the panel (syntax, tests), bumps the version, writes and signs version.json  (--check: only the checks)
tools/sign.js           makes the release key, signs and verifies (used by release.py)
tools/tests/            checks for core.js and boot.js, run with Node (no After Effects needed)
install.ps1 / .bat      installers
```

Checks for the Node side (saved scan, thumbnail queue and index, watchers, folders that come and go, partial scans, moved files, the saved lists and tags, a library folder with a new path, scene pack limits, the update check, the boot screen's reinstall) – they make small libraries in the temp folder and take about a minute:

```
python tools/release.py --check        (syntax of every script + all tests)
node tools/tests/test_core.js
node tools/tests/test_library.js
node tools/tests/test_panel.js         (starts the whole panel in a made-up page: views, settings, keys, characters)
node tools/tests/test_oldest.js        (does the panel use anything the oldest After Effects in the manifest doesn't have?)
node tools/tests/test_snap_win.js
```

Releasing a new version:

```
python tools/release.py 1.2.0 "What changed"
git add -A
git commit -m "v1.2.0"
git push
```

`release.py` runs the checks first (needs Node.js; without it only the ExtendScript check runs) and refuses ES3-incompatible code in `jsx/` (ExtendScript breaks on reserved words like `native` or `class`, arrow functions, template strings). GitHub then runs the same checks, builds the ZXP and makes the release `v1.2.0` – **installed panels update from that release**, so a version whose checks fail reaches nobody (see *Actions* in the repository when an update doesn't arrive). Run it **after** the last change – the updater checks every file against its sha256 and refuses mismatches. Installed panels only update to a higher version number.

**Signed updates:** `python tools/release.py --make-key` (once) makes a release key: the private part goes to `~/.library-for-after-effects/release-key.pem` (or the file `LIBRARY_RELEASE_KEY` names) and **never into the repository – keep a copy somewhere safe**; the public part is written into `js/core.js` and `js/boot.js` (`UPDATE_KEYS`). From then on `release.py` signs `version.json` (`version.json.sig`) and installed panels that have the key take only a release with a valid signature. A panel learns the key with the update that brings it, so the first signed release protects everything after it. To change the key later, ship one release that lists the old and the new public key (add the new one by hand to `UPDATE_KEYS` in both files – `node tools/sign.js public <keyfile>` prints it) and is still signed with the old one; the release after that can be signed with the new key. Without a key everything works as before, unsigned.

**Fixed downloads:** the ffmpeg build and the uv version the panel downloads stand in `js/core.js` (`FFMPEG_PIN`, `UV_PIN`) with their sha256. A newer one is a new tag / version together with its checksums; `release.py --check` says when the ffmpeg build gets old (BtbN keeps month-end builds for about two years).

For live development, link the repo instead of copying it (the in-panel updater is switched off for linked installs – use `git pull`):

```
mklink /J "%APPDATA%\Adobe\CEP\extensions\Library for After Effects" "C:\path\to\tfrog-library\tfrog.library"
```

Font: JetBrains Mono (SIL Open Font License, see `tfrog.library/fonts`).
