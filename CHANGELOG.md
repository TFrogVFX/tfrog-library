# Changelog

## 1.0.0
- **New numbering:** the Library starts again at **1.0.0** – the same panel as 1.18.2, nothing else changed. Updates keep coming by themselves. (Inside – e.g. in the ZXP Installer or the release tag v1.19.0 – it is called 1.19.0, so that After Effects and the update always take the newest copy.)

# Before 1.0.0

## 1.18.2
- **Updates download less:** files the panel already has, byte for byte, are not downloaded again.
- For development only: the developer's own panel can load unreleased test versions from a private repository (needs his GitHub token). Nothing changes for anyone else.

## 1.18.1
- **Hide clips:** right-click one or more clips › *Hide*, or press `H`. Hidden clips are left out of the grid, the folder counts, search and AI results – the file stays where it is. *“N hidden”* in the status bar (or right-click an empty spot in the grid) shows them dimmed for a while; right-click › *Show again* (or `H`) brings them back. Hidden is kept with the clip like its tags: it follows moved and renamed files and is part of *Save to a file*. A whole folder added to a scene pack leaves its hidden clips out.
- **AI search – the grid no longer jumps while scrolling:** a clip that came twice in the results (the same file in two AI indexes) shared one card, so the cards after it moved one place back and forth while scrolling. Every clip is in the list once now. A change in another folder no longer draws the AI results again.
- **A panel that goes white:** the panel keeps a small log of what it did last – memory, menus, searches, drags, errors (`library-log.txt` next to the settings, the session before as `library-log-previous.txt`): ⚙ › *Updates* › *Maintenance* › *Show log*. Dropping something on the panel that is not a file (a link, a picture from a web page) no longer opens it in place of the panel.

## 1.18.0
- **The library is there when the panel opens:** what the last scan found is saved next to the thumbnails, so folders and clips are on screen at once – the library folders are read behind it and what changed is corrected a moment later.
- **Thumbnails where you are come first:** after scrolling through a big folder the cards on screen get their thumbnails first (before: everything you scrolled past came first). Cards that only scrolled past go back in the queue.
- **Smoother while thumbnails are made:** the thumbnail index is saved in the background and every 15 seconds (before: every 4 seconds, and the panel waited for the disk each time).
- **Drives that come and go:** a library folder whose drive was gone for a moment is watched again (before: changes in it were no longer noticed until the panel was reloaded). Folders that can't be reached are looked for again by themselves and when you click into the panel. A library folder that is suddenly completely empty keeps its thumbnails, AI index and the places of its clips.
- **Image sequences – frame rate:** ⚙ › *After Effects* › *Sequence frame rate* and Folder settings › *Sequence fps* set the frame rate sequences get in After Effects (before: always the one from AE's preferences, 30 fps by default). `0` / empty = as before.
- **One after another with still images:** a still image gets 2 seconds (⚙ › *After Effects* › *Still images*) – before it was as long as the comp, so the next clip started at the end of the comp.
- **Updates don't wait for the scan:** the update check runs when the panel opens, not after the library was read – a scan that hangs can no longer keep an update away. The panel doesn't reload itself for an update while a tool, a scene pack or an AI install is at work, and it stops the AI worker before reloading.
- **After Effects stays smoother:** dropping clips goes through the project once instead of three times; moving the mouse over the panel only looks whether items came or went (a full look at the project at most every 20 seconds, when you click into the panel and after adding something).
- **Hover – play the clip itself:** the file is opened once the mouse rests on a card for a moment, not for every card the mouse passes.
- **Fixes:** *Sort imported items now* collects the items before it moves them (moving while going through the project list can skip items); after a drag the mouse capture is given back by the grid that took it.
- **Removed:** ⚙ › *Tidy up after drag & drop* – it belonged to the native drag helper that is gone since 1.2.2 and did nothing any more.
- **In / Out per clip:** right-click a clip › *In / Out …* – look through it, set In and Out (drag the handles, `I` / `O`, or type the times). Only that part goes onto the timeline when you add the clip to a comp (double-click, drag, one after another). The card shows ✂ and the length of the part; *Whole clip again* clears it. The file itself isn't touched – for whole episodes and long recordings.
- **Folder settings – in After Effects:** *Layer length: until the end of the comp* (shorter clips are repeated – for light leaks, grain, dust), *Repeat* (how often a clip plays in a row), *Opacity* and *Alpha* (straight / premultiplied / ignore – for clips that come in with a dark or bright edge).
- **GIF** files are clips now (thumbnail, hover, AI search, After Effects).
- **Image sequences with gaps:** Folder settings › *Image sequences: always detect* also takes numbered files with missing numbers (renders on twos, deleted frames) as one sequence – hover preview and After Effects play the frames one after another.
- **Scene packs – see every clip before importing:** the import dialog lists all clips of the pack with their pictures (before: the first 24). Click a clip to leave it out; *All* / *None* and a search box for big packs. After importing, every clip of the pack is on screen (also those in its subfolders).
- **Scene packs – only clips come out:** a pack can only bring videos, pictures and sounds; entries that name anything else (scripts, programs, projects) are left out and counted in the dialog. A file that unpacks to more than the pack says is not written, and the import checks the free space first.
- **Sound in space – Simple and Advanced:** a switch at the top (remembered). **Simple:** pick a *look* – a device, a place or a mood that sets everything at once (*Phone call*, *Speakerphone*, *Radio*, *TV*, *Walkie-talkie*, *Megaphone*, *Announcement*, *Record player* · *Next room*, *Behind a door*, *Car*, *Bathroom*, *Stairwell*, *Tunnel*, *Big hall*, *Church*, *Cave*, *Street*, *Far away*, *Underwater* · *As it is*, *Thoughts*, *Flashback*, *Dream*) – then *How strong*, *Direction*, *Distance*, *Volume*, save. **Advanced:** the plan to drag the sound around and *Record a movement*, *What plays it* (devices and *Muffled*: door, wall, water) and *Where does it play* (16 rooms, new: *Tunnel*, *Arena*) as building blocks with their strength – every single slider, keyframes and the WAV format under each section's *Details*. Keyframe tools (*Smooth / Linear*, *Delete selected*, *Delete all*) sit right under the keyframes and only when there are some.
- **Sound in space – pre-comps:** select a pre-comp layer in After Effects and click *After Effects*: its sound is mixed (every clip in it, also in comps inside it – start, in/out, time stretch, audio levels, mute and solo taken into account; time remapping and reversed layers are left out and said so) and loaded. The result goes above the pre-comp layer like for a clip, and is saved next to the AE project. A sound layer that is time-stretched now gets the same stretch for its new layer.
- **Folder settings:** *Layer length* offered *As long as the clip* twice.
- **Moved or renamed in Explorer – nothing is lost:** files and folders you move or rename inside a library folder keep their thumbnails, hover strips and AI vectors (before: all made again) and their tags, ratings, labels, favorites, In/Out and their place in My folders and scene packs (before: gone). Files that go from one library folder to another keep tags and ratings too.
- **A library folder with a new path:** right-click the folder › *Folder moved or renamed …* (or ⚙ › *Folders* › *Moved …*, also for a folder that is “not reachable”): point at where it is now – tags, ratings, favorites, My folders, scene packs, thumbnails and the AI index come along.
- **Tags and ratings as a file:** ⚙ › *Updates* › *Tags, ratings, favorites* › *Save to a file …* / *Read from a file …* – a backup, or to take them to another computer. Clips are named by their path inside the library folder.
- **Faster with big libraries:** a change in one folder only reads that folder again (before: the whole library folder) and the panel only redraws when what is on screen changed. PNG, JPG and BMP thumbnails are made by the panel itself (no ffmpeg start per picture), other pictures share an ffmpeg run like short clips do, and so do the cards on screen when there are many. Thumbnails of deleted files are removed in the background.
- **Settings in smaller files:** `library-settings.json` (settings, state of the panel – written on every click) is small now; favorites, My folders and scene packs are in `library-lists.json`, tags and ratings in `library-tags.json` (paths inside the library folders). `settings.json` and `library-meta.json` of older versions are read once and never changed again – an older version of the panel finds everything as it left it.
- **Updates come from a release:** the panel and `Install-Library.bat` / `Update-Library.bat` load the newest *release* from GitHub, not whatever is on the main branch at that moment. GitHub makes a release only after the checks passed (syntax of every script, the tests in `tools/tests`); `tools/release.py` runs the same checks first.
- **A panel that doesn't start says so:** instead of an empty grey panel it shows what went wrong and offers *Install the newest version again* (loads the newest release, checks every file).

## 1.17.6
- **No more freezing with many EXR sequences:** DWAA/DWAB EXRs are decoded in up to 4 Web Workers in the background – never on the panel's own thread (1.17.4 fell back to that when After Effects had no worker thread, which froze the panel with many sequences). EXR headers and multi-part copies are read without blocking too (network drives), size and alpha come from the header instead of an extra decode, and repeated frames of short sequences are decoded once.
- **`Update-Library.bat`** (release download): closes After Effects (asks to save first) and installs the newest panel from GitHub – for a panel that hangs and can't update itself.

## 1.17.5
- **A sequence came in as a still frame:** when its first frame was already in the project as a single picture (e.g. imported before the frames counted as a sequence), the panel reused that picture. Now only footage of the same kind is reused – a sequence is imported as a sequence, and a still of its first frame no longer gives it the green **AE** badge. (After Effects needs a restart once for the new panel script.)

## 1.17.4
- **DWAA/DWAB EXRs (Blender's lossy codec) get thumbnails:** ffmpeg can't decode these multi-layer files (black or no picture). The panel now decodes them itself – only the picked render layer, in a background thread – and gives ffmpeg a small plain copy. Thumbnail, hover strip, preview video and AI index work, so does picking a layer. Uses three.js's EXR decoder (MIT), fixed for files with many render layers and cryptomatte passes.

## 1.17.3
- **Short EXR/DPX renders are sequences:** numbered EXR or DPX files with 4+ digits (`shot_00098.exr …`) become one sequence from 3 frames on (before: 8) – 3 digits from 8 frames.
- **Why a thumbnail is missing:** the card's tooltip says *Thumbnail failed: …* with ffmpeg's message.

## 1.17.2
- **Multi-part EXRs (Blender):** files whose render passes are stored as parts showed no thumbnail and no render layers. Now every part is a layer (`ViewLayer.Combined`, `ViewLayer.Emission` …) – thumbnail, hover strip, preview and AI index show the picked one, and picking a layer in the folder settings or per file works. EXRs whose thumbnail failed before are tried once more by themselves.
- **Long menus scroll:** a right-click menu taller than the panel scrolls. With more than 6 render layers, *Preview layer: … ›* opens the layer list on its own.

## 1.17.1
- **Same size on every monitor:** on a 4K monitor the panel's text was smaller than on a Full HD one. Now the panel is scaled up there by itself so everything is as big as on the Full HD monitor (it checks which monitor it's on, also after moving it over). Fine-tune it per monitor: ⚙ › *General* › *Panel size* – remembered for that monitor; *Automatic* is the default.

## 1.17.0
- **My scene packs:** *Tools › Scene packs* shows your scene packs as cards in the grid's columns (up to four clips as the cover). Double-click one to go in and see what's in it. They're lists only in the Library, separate from the library folders – nothing is copied or moved.
- **Fill them over time:** right-click clips, a folder or one of My folders › *Add to scene pack …* › a pack (✓ = already in it) or *New scene pack …*. A clip that's in it already (or a copy of it) isn't added twice – the panel tells you. Inside a pack: right-click › *Remove from this scene pack*.
- **Export when you want to share it:** right-click a pack › *Export …* (or *⇪ Export …* at the top inside it) makes the `.scenepack` file. Tags and the last file are remembered for the next export.
- **Import:** *Also put it in my scene packs* (on by default) – the clips go into the library and the pack shows up under Tools › Scene packs; switch it off for the library only. Importing the same pack again adds to it instead of making a second one.

## 1.16.4
- **Dragging clips onto a folder changes only the Library:** drop clips on a folder in the left bar and they show up there (with that folder's settings, and they go into its folder in After Effects) – **on disk nothing moves any more**. The tooltip says where the file really is (*On disk: …*). Drop them back on their own folder – or right-click › *Back to its own folder* – to undo it. While you drag over a folder the preview says *only in Library – not on disk*.
- **Grid:** the cards are no longer measured while the panel is hidden (e.g. right after an update), which could leave the grid empty.

## 1.16.3
- **Thumbnails stay:** switching *Include subfolders* off (or a subfolder that can't be read for a moment, e.g. on a network drive) no longer deletes the thumbnails, hover strips and AI search vectors of those folders – nothing has to be made again when they're back.
- **Faster with big libraries:** a change in a library folder reads only that folder again (not every library folder), and subfolders are read side by side. The thumbnail queue's bookkeeping is about 5× cheaper with tens of thousands of waiting clips.
- **After Effects stays smooth:** the panel looks at the AE project in one pass instead of two – and not at all while the project hasn't changed (before, every time the mouse entered the panel).
- **Fixes:** an AI worker that stopped could crash the panel's background part; a download that broke off left half a file behind (now an error, and the half is removed); files being written by the tools (`….part.mov`) showed up as broken clips.
- **Security:** the remote-debugging file (`.debug`) is no longer shipped – it's removed from installed panels with this update.

## 1.16.2
- **Modern Windows file dialog:** *Choose files …* (Tools, Sound in space), *Add files …*, *Import scene pack …*, saving a scene pack and picking ffmpeg/python now open the real Explorer dialog (address bar, navigation pane, search) instead of the old Windows-95 style one – with a filter for the right file types and the last folder you used. Folder pickers stay as they are.

## 1.16.1
- **Slow motion preview fixed:** the clip showed cut in two (the video squeezed next to its own thumbnail). Now one picture fills the preview – the whole frame, with black bars where needed.

## 1.16.0
- **Slow motion** (Tools, AI): frame interpolation made for anime – 2×/4×/8× slow motion or smoother motion at a higher frame rate (24 → 60 …). *Best for anime – GMFSS Fortuna* or *Fast – RIFE 4.6*, one download the first time (≈ 100 MB, from the MIT-licensed vsgmfss_fortuna package – only its network code and weights).
  - Anime on twos/threes: repeated drawings are found and only the real changes are interpolated, with the right in-between times; holds stay still. Never across a scene cut (TransNetV2 + picture comparison).
  - In / Out in the preview (keys `I` / `O`, or type the times) – layers from AE bring the part seen in the comp. **Test 2 s** first, plays as slow as AE will.
  - ProRes 422 HQ or H.264. In After Effects: *Replace the layer* with Time Stretch – it starts on the same frame and runs on as slow motion – or *Add above the layer* (same label).
- **Scene packs:** right-click clips, a folder or one of My folders › *Create scene pack …* – one `.scenepack` file with the clips, their tags, ratings, labels, audio track names, thumbnails and (optionally) the AI search index; *Smaller* turns the videos into H.264 while packing. Drop a pack on the panel (or *Import scene pack …*): preview, then it is unpacked into a folder you pick – thumbnails and AI search ready right away. A short note about the material goes into every pack.
- **Left bar:** *+ New folder (only in Library)* and *+ Add library folder* sit right under *Recently used* – what they make is still listed below with the other folders.
- **Color correct:** the *this frame only* entry is gone – it always measures 10 frames over the visible part of the layer.

## 1.15.2
- **Label colors changed in AE › Preferences › Labels now really arrive** – AE stores them as raw bytes, which weren't read right (Library fell back to AE's default colors). They are also read again whenever you click back into the panel, so a change shows up right away.
- The **Dark + lime** look is gone – the panel always takes After Effects' own colors and font.

## 1.15.1
- **My folders stand with the library folders** in the left bar, and **library folders can go inside them** – drag e.g. your SFX library into one of them (only in Library: on disk and in After Effects nothing changes). Free space in the left bar or right-click › *Take out of …* puts a folder back in its place.

## 1.15.0
- **Colors are After Effects labels:** the panel's colors are AE's 16 label colors, with the colors and names from AE › Preferences › Labels (read every time the panel opens, or ⚙ › After Effects › *Read from AE*). A clip's label – or its folder's – becomes the layer's label in AE when it's added (also the footage in the project panel, Replace, drag & drop and Scene cut). Switch: ⚙ › After Effects › *Colors become layer labels*. The 7 old colors and folder colors move to the closest AE label.
- **My folders:** folders that exist only in Library (nothing on disk) – with subfolders, colors and their own folder settings (blend, scale, color). Drag clips onto them, drag a folder onto another to nest it. They replace the collections (which become top-level folders).
- **EXR preview layer:** multi-layer EXRs show the render layer you prefer – a list in ⚙ › Thumbnails (e.g. “C, Albedo, Combined”, first match wins), its own list per folder (the folder settings show every layer name in the folder and how often), or one picked per file (right-click › *Preview layer*). Only the panel's preview; After Effects gets the EXR as it is.

## 1.14.0
- **One folder for the audio track copies:** the copies (and WAVs) of clips with another audio track picked are all in one folder – ⚙ › Thumbnails › *Audio track copies* shows the space they take, opens the folder, lets you pick another place, and **Delete all** frees the space. The panel makes them again when such a clip is added next time.
- **Folders named after the panel:** the panel's folders are now called **Library for After Effects** – the panel in `Adobe\CEP\extensions`, the settings in `%APPDATA%`, thumbnails, AI and audio track copies in `%LOCALAPPDATA%`; folder settings are `_library.json`. The old folders move by themselves on the first start (settings, favorites, ratings, thumbnails and the AI stay); the panel copies itself into its new folder and asks for one restart of After Effects. Who made it is in ⚙ › **About**.

## 1.13.1
- **Audio track as one clip:** a clip with another audio track picked now comes into After Effects as **one layer** – a copy of the clip with that track as its first track (picture and sound copied, not re-encoded), named like the clip plus the track. Also for *Replace selected layers*, drag & drop and Scene cut (import and place). The WAV under the clip is still there as an option (⚙ › After Effects › *… comes in as*) and for files that aren't MOV/MP4. The AE badge and *Sort imported items now* treat the copies like the clip they were made from.
- **Upscale:** the upscaled layer gets its anchor point in the middle of the clip and sits in the middle of the comp (replace and add; not when anchor point or position are animated).

## 1.13.0
- **Audio track in After Effects:** After Effects plays only the first audio track of a video. Right-click a clip › *Audio track in After Effects* picks another one (name, language, channels are listed), or set a rule for all clips in ⚙ › After Effects › *Audio track* (track number, or a word in the track's name such as “dialogue” or “japanese”). When the clip is added to a comp, the panel makes a WAV of that track once, puts it right under the clip with the same timing and mutes the clip's own sound – also for Scene cut › *Put them where the scenes are* and after a drag.
- Cards with several audio tracks show **♪2/3**; the tooltip lists the tracks; the sound player and *Sound in space* use the picked track.
- Clips from earlier versions get their tracks read quietly in the background.

## 1.12.4
- **Scene cut keeps every audio track:** clips now carry all audio tracks of the video – e.g. RawPrep's AI version, the original and other languages – with their names and languages, in exact and fast mode. Before, only the first track was kept. (After Effects itself plays only the first track of a file; Premiere shows them all.)

## 1.12.3
- **Sound in space:** the exported WAV is now exactly as long as the clip (the reverb fades out at the end) – before, the reverb tail was always added, so the WAV was longer. *Length › With the reverb tail* keeps it. In AE the new sound layer gets the same in/out points as the original layer.

## 1.12.2
- **Scene cut:** after cutting, every clip's real frame count is read from the file – a clip with a single frame is deleted whatever the reason, the rest stay numbered without gaps.
- **Delete 1-frame clips …** (right-click a folder in the left bar): finds clips with only one frame in that folder and everything inside it – e.g. from earlier cuts – shows or deletes them (Recycle Bin).
- Cards of very short clips show the frames (`1f`, `3f`) instead of `0.0s`.

## 1.12.1
- **Fixed: Scene cut stopped after “Finding cuts”** (“Error opening output files: Cannot allocate memory”) with more than 100 cuts – newer ffmpeg versions reject such a long keyframe list; it is now built so every ffmpeg takes it (and falls back to a list of times).
- **Sound player:** own sliders – the blue part and the knob go exactly to both ends.

## 1.12.0
- **Scene cut – no more 1-frame clips:** cuts are made by frame number (rounded times put some cuts one frame off). Scenes that are really only one frame long are deleted (*1-frame scenes: Delete / Keep*), the clips are numbered without gaps.
- **Scene cut – progress you can follow:** steps, whole bar + this step, frame X of Y with the time in the video, clip N of M, speed and time left.
- **Scene cut – folders:** folders you chose stay in *Save clips to* and can be picked again; one subfolder per video or all clips straight in; *Then in After Effects*: import the clips or put them where the scenes are (on the layer, or one after another at the playhead).
- **Upscale:** all of AMVerge's upscalers in the list (Real-ESRGAN, ArtCNN, Anime4K too), downloaded ones marked ✓; models AMVerge already has are copied instead of downloaded. They show up in ⚙ › Updates as well.
- **AI search:** *in: …* shows the folders the way they are arranged in the left bar (folders inside folders, AE names); look-alikes such as the opening of every episode are shown once (**⧉ +N** shows the rest).
- **Sound player:** volume and position go all the way to both ends, scroll wheel and mute on the speaker; the bar stays full at the end.

## 1.11.0
- **Install AI:** one button installs everything for AI search, Upscale, Depth map and Scene cut into one folder – own Python, PyTorch for the graphics card, the AI parts and the models you pick. Independent of AMVerge; AMVerge's AI is still used if there is no own install (or if you prefer it).
- **Scene cut** (Tools): AI (TransNetV2) or simple ffmpeg detection → one clip per scene (exact or fast), or split the layer in After Effects / set markers.
- **⚙ › Updates › AI:** versions, *Check for updates*, *Update packages*, and every model on its own (download, update, re-download, remove).
- **Color correct:** black bars, black frames and burnt-in lines at the picture's edges are ignored, so the levels are stretched on the real picture.

## 1.10.0
- **Color correct (experimental):** select layers, type `color correct` (or `cc`) in the search field + Enter, or Tools › *Color correct selected layers*: a Levels (Individual Controls) moves R, G and B input black/white to where each channel starts and ends (0–100 in the RGB parade). Measured on 10 frames of the layer or *this frame only*.
- **Sound in space:** sliders can be animated (◷ next to them) – filters, compression, hiss, width, distance, air, pre-delay, reverb amount, volume – also in the exported WAV.
- **Keyframes easier to grab:** one row per animated thing, bigger diamonds, Ctrl/Shift-click and box selection, move several at once, Del / right-click deletes the selection, Ctrl+A.

## 1.9.0
- **Fixed: “one after another” (Ctrl) did nothing** – after an update the panel kept running After Effects’ old copy of its ExtendScript part until AE was restarted. It now loads the new one right away and says so if AE still runs an old one.
- **Order numbers:** with several assets selected, a small number top right shows the click order – that is the order on the timeline with Ctrl. Ctrl+double-click keeps the order.
- **Folders inside folders in the left bar:** dragging folders onto another folder now also shows them there (fold it up), not only in AE. The “AE” marks are gone.
- **Tools** (header › wand, or right-click › Tools): **Upscale** (Fallin Soft/Strong, ShuffleCUGAN) and **Depth map** (Depth Anything V2) with AMVerge’s AI tools – library clips, dropped files or the selected layers in AE; result can replace the layer (same size in the comp) or go above it.
- **Sound in space:** the 3D sound tool, now inside the panel, in English, for any space (14 rooms/places, 12 sources, 5–100 m, Doppler), **animated** with keyframes or recorded by dragging; export WAV and add it to the comp above the original.

## 1.8.0
- **One after another:** hold `Ctrl` while double-clicking, pressing Enter or dropping several assets – they are placed one after another on the timeline (from the playhead) instead of stacked. Right-click › *Add one after another*.
- **AI: Find similar scenes** (right-click a clip/image) and **search by picture** (drop a picture on the search field or paste one with `Ctrl+V`).
- **Filter buttons:** *Unused* (not in the open AE project yet) and your own buttons via **+** (length, resolution, format, sound, alpha, rating, label, tag); they combine and also filter AI results.
- **In this project:** green *AE* badge on assets that are already in the open After Effects project.
- **Ratings, color labels, tags, collections:** right-click or keys `1`–`5`/`0` and `T`; `#tag` in the search; collections in the left bar (drag assets onto them). Moving a file in the panel keeps all of it.

## 1.7.2
- Right-click › **Show in its folder** (AI results, search, favorites, recent): jumps to the clip in its folder with the neighbouring scenes around it; **← AI results** in the breadcrumb goes back.

## 1.7.1
- **Settings open instantly:** the thumbnail sizes per folder are counted in the background (tens of thousands of files blocked the panel for seconds on Windows), the AI environment is looked up after the dialog is shown and remembered for a minute; missing thumbnails are counted in one pass.
- AI search finds AMVerge 2's runtime via its `extension_sync/paths.json`; other drives are only searched if nothing was found.

## 1.7.0
- **AE names in the panel:** folders renamed for After Effects (right-click › *Name in After Effects*, or by hand in the AE project panel) show that name in the left bar, breadcrumb and search; hover shows the name on disk.
- **Several folders at once:** Ctrl/Shift-click folders in the left bar, drag them together onto another folder (AE only); *Back to library structure in AE* for all selected.
- **AMVerge pictures as thumbnails:** a picture with the same name as a clip is the clip's thumbnail (no second thumbnail is made, still not listed as asset/sequence). Same for `*.preview.jpg`.
- **Hover mode “Play the clip itself”:** plays the original file in the card, mouse position jumps in it – no strip files for clips the panel can play.

## 1.6.0
- **Drag folders in the left bar** onto another folder to rearrange them in the After Effects project only (disk unchanged); "AE" mark on folders that look different in AE, right-click › *Back to library structure in AE*.
- **AMVerge scene thumbnails are ignored:** an image with the same name as a clip in the same folder (Show_0001.mp4 + Show_0001.jpg) is no longer listed or grouped into an image sequence (⚙ › General, per folder `pairThumbs`).
- **Faster thumbnails for many short clips:** up to 8 clips under a minute per ffmpeg run (probe + thumbnail + strip), so ffmpeg – and with GPU decoding the GPU – starts once per batch instead of twice per clip.
- MKV and WebM clips are listed.

## 1.5.0
- **One thumbnail folder** (`%LOCALAPPDATA%\tfrog\Library\Thumbnails`, one subfolder per library folder) instead of hidden folders inside the libraries. Existing thumbnails move in automatically; changing the location moves them along; *Clean up* deletes leftovers of removed folders.
- **Own project structure in AE:** structure editor – create, rename (only in AE), move and delete folders; right-click a library folder › *Name in After Effects …*. Folders made by the panel are tagged, so renaming/moving them in AE itself is kept for later imports; names changed in AE show up in the editor.
- **Sound player:** ▶ on audio cards and videos with sound, Space to play/pause, player bar with seek, loop, volume; click into the waveform to jump. AIFF/M4A/video sound are converted once to a small OGG.

## 1.4.0
- **Name:** the panel is now just **Library** (Window › Extensions › Library; restart AE once after the update).
- **Thumbnails when adding a folder:** choose *Create now* (fast, all cores), *In the background* (one file, low priority) or *Later*. Progress in the status bar (done / total, time left) with pause, fast/background and stop; continue per folder via right-click › Thumbnails.
- **GPU decoding** (⚙ › Thumbnails): ffmpeg decodes H.264/HEVC/AV1 on the GPU for 4K/long clips, falls back to the CPU by itself. Long clips are no longer read completely (10 seeks). Lower process priority so AE stays responsive. Parallel jobs default to half the CPU cores.
- **EXR sequences:** previews and hover strips (linear → sRGB, also with newer ffmpeg builds without -apply_trc); only 11 frames of a sequence are decoded; unpadded numbering (render.1.exr …) is detected; multi-layer EXRs fall back to the C/rgba/beauty layer.
- **Settings** in tabs (General, Folders, Thumbnails, AI search, After Effects, Updates); every option explains itself on hover.
- **Removing a library folder deletes its thumbnails**, strips, preview videos and AI index (never the files).
- **Subfolders per folder:** *Include subfolders* per library folder; the *Subfolders* switch is remembered per folder and inherited by subfolders.
- **Own project structure in AE:** presets or a pattern with {root} {folder} {top} {type} {ext}; *Sort imported items now* re-sorts everything already imported.
- **AI search in several folders:** “in: …” above the results – everything or any set of folders.
- **Install from GitHub + updates inside AE:** `Install-Library.bat` / one-line installer; updates install automatically when the panel opens and the panel reloads itself. Write-protected ZXP installs are moved to the user folder on their first update; older duplicate copies are removed.

## 1.3.0
- **AI search** (like Scene Scout in AMVerge): ✦ AI in the search field, describe a scene, Enter. SigLIP 2 on the GPU; uses AMVerge's Scene Scout environment automatically (or your own Python). Index is built in the background and saved next to the thumbnails; model unloads when idle.
- **Big libraries (7000+ clips):** virtual grid – only visible cards exist; low-res thumbnails (small/medium/large); hover scrubs through a 10-frame strip made in the same ffmpeg run as the thumbnail (no video decoding while hovering). Up to 8 parallel jobs.
- **Thumbnail folder:** ⚙ › Thumbnail folder – one folder of your choice for all thumbnails, strips, previews and the AI index (default: hidden folder inside each library).
- **Columns instead of the size slider:** − Grid: N cols + (1–12), also Ctrl + mouse wheel.
- Existing thumbnails are rebuilt once (to add the frame strips).

## 1.2.3
- Signed `tfrog-library.zxp` for the aescripts ZXP/UXP Installer – built automatically for every version (GitHub Releases).
- Updates for ZXP installs: in a protected folder the update button downloads the new .zxp; otherwise the panel updates in place and switches to unsigned mode (PlayerDebugMode).

## 1.2.2
- Dragging a card no longer shows the red 🚫 cursor over After Effects: the panel now handles the drag itself (copy cursor, preview of the card inside the panel). Let go outside the panel = add to the active comp; let go on a folder = move; Esc cancels.
- Removed the experimental native drag helper.

## 1.2.1
- Drag & drop works again: the native drag helper is now experimental and off by default (it didn't take over the drag on some systems, so cards couldn't be grabbed). If it's switched on and Windows doesn't hand the drag over, the panel stops it and falls back automatically.
- New default look "After Effects": AE's own panel color, highlight color and font (follows AE's brightness setting), compact AE-like spacing. "tfrog" look still selectable.

## 1.2.0
- Real drag & drop on Windows: a small helper starts a native file drag (thumbnail under the cursor), so After Effects places the layer itself – between other layers, at the time under the mouse, or at the mouse position in the comp viewer.
- Dropped image sequences are turned into sequences after the drop (AE only receives the first frame).
- Fallback (presets, helper not available): let go outside the panel = add to the active comp.
- Setting: ⚙ › Native drag & drop (with status).

## 1.1.2
- Fix: dropped/double-clicked assets were imported but not added to the timeline ("AVItem is undefined" – After Effects doesn't expose that class to scripts).

## 1.1.1
- Fix: drag & drop showed "ExtendScript error (tfLib_dropped)" – the host script used `native`, a reserved word in ExtendScript, so it didn't load.
- ffmpeg download: if no ffmpeg is found, the panel offers to download it (BtbN static build, checksum-verified).
- JPG thumbnails with correct black levels; works with old and new ffmpeg versions.
- Clearer error when the panel script isn't loaded; "Open cache folder" in the settings.
- `tools/release.py` checks the ExtendScript files for ES3 problems.

## 1.1.0
- Drag & drop into After Effects works: letting go outside the panel adds the assets to the active comp (AE doesn't accept file drops from extension panels). Presets can be dragged too.
- English interface.
- Updates from GitHub: the panel checks this repo and installs new versions itself (⬆ badge at the bottom right).
- One-line web installer (`install.ps1`).

## 1.0.0
- First version: folder-based library, thumbnails and hover previews via ffmpeg, image-sequence detection, folder settings (`_tfrog.json`), favorites, recent, insert / replace / import, presets, file drop into the panel.
