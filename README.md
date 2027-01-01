# Railway District

![The runner on the roof of a train in Railway District](release/roofs.jpg)

An endless runner through an industrial railway district, drawn in real time in the browser with Three.js and WebGPU.
Every mesh, texture, sky, movement and light value comes from code in this repository. There are no downloaded models, textures, photos or
animations in it, and nothing from an AI image or model generator.

**[Play it](https://nitzan.games/railway-district)** · **[Trailer, and every prompt behind it](https://nitzan.games/blog/railway-district)**

The code was written with [Claude Code](https://claude.com/claude-code). The article shows the prompts and what went wrong along the way.

## Get started

The generated files are not in the repository: about 730 MB that your computer makes from the code. You need

- Windows. It was only built and tested there; elsewhere, set `BLENDER` to the Blender program and `BLENDER_PY` to the Python in its folder, and expect a few rough edges.
- [Node.js](https://nodejs.org) (built with version 26)
- [Blender 5.3](https://www.blender.org/download/) in its usual folder
- a recent graphics card, and Chrome or Edge for playing. With an NVIDIA card, driver 580 or newer lets Blender work out the light on it.

```powershell
git clone https://github.com/nitzangames/railway-district.git
cd railway-district
npm install
npm run setup
npm run dev
```

`npm run setup` makes everything: surfaces and sky, sounds, models, people with their clothes, and the light. That takes about 25 minutes on an i7-7700K with an RTX 3060 Ti, 20 of them for draping the clothes of three people.
A step that failed can be run again on its own, for example `npm run setup -- light` (the others are `surfaces`, `sound`, `assets` and `people`).

Then open `http://localhost:5199/`. The first start takes about half a minute.

| Address | What it is |
|---|---|
| `http://localhost:5199/` | The game |
| `http://localhost:5199/scene.html` | The review scene of phase 1, with a free camera |
| `http://localhost:5199/inspect.html` | Asset inspection |
| `http://localhost:5199/character.html` | Movement studio |

## Play

| Key | Does |
|---|---|
| `←` `→` or `A` `D` | Change track. There are three; on the roofs it carries across to the train alongside |
| `↑`, `W` or `Space` | Jump; pressed just in front of a barrier, vault over it |
| `↓` or `S` | Slide under low bars; in the air, come down at once |
| `Esc` or `P` | Pause |
| `M`, or the button at the bottom right | Sound on or off |

Swiping and gamepads work too. Loading ramps lead up to the roofs of standing trains; from there it goes on over the gaps, across to the next train, and
down again. Coins show a way that works. Three things help for a while: a magnet (coins come flying), spring boots (much higher jumps) and double points.

Points come from distance, coins and obstacles; eight obstacles in a row raise the multiplier, up to five times. Stumbling loses it, and a second
stumble within five seconds ends the run, as does running into something head-on. The best run and all coins are kept in the browser.

`?seed=3` plays one particular line again, `?pilot` lets the computer play, `?person=courier` changes the runner.

## The review scene

Drag to look, `WASD` to move, `Q`/`E` down and up, `Shift` for speed, `1` to `7` for the review views, `8` to follow the runner along the platform (again: next camera), `H` hides the help line.

URL switches (the stages also work in the game): `?cam=left`, `?scale=1` (internal resolution, default 0.75), and `ao ssr fog aa upscale sharpen bloom blur grade` set to `0` to switch a stage off.
`?mip=0` overrides the texture sharpness bias and `?rz=0` goes back to the ordinary depth buffer, for comparisons.
`?view=normal|rough|ao|ssr` shows an intermediate buffer.

## Inspect the assets

`/inspect.html` lists every asset and material. For the one you pick it shows size, triangle counts, build checks, the generator's
parameters with their sensible ranges, and the command for a variation. The bar under the picture switches between the finished look,
clay, wireframe, edge distance, baked occlusion and parts; between one, three differently worn copies, and all detail levels; and
moves the light. Materials have sliders for their weathering and print the recipe to paste into `src/render/materials.js`.
The striped pole is 2 m high, in half-metre bands.

`node tools/sheet.mjs --cols=4 family:street` saves contact sheets of the same page.

## The person

`/character.html` shows the runner at any speed and in every action, from eight sides, in slow motion or frame by frame, with bones and planted
feet drawn over the picture if wanted. Under *Face* are expressions to hold, a blink and the watchman's shouts.

| Step | Command |
|---|---|
| Rebuild the runner (about a minute; the first time, or after changing measurements, the clothes are draped again, about 4 minutes more) | `.\person` |
| Someone else, with the settings kept in `tools/gen/human/people.json` | `.\person courier` |
| Someone new; the movement studio offers everyone who has been built | `.\person tall stature=1.88 muscle=1.1 seed=9` |
| Only one piece again, after changing its generator (`small`, `hands`, `face`, `joggers`, `hoodie`; the face takes about 25 s) | `.\person runner --only=face` |
| All settings | `.\person --list` |

How it works: `tools/gen/human` builds a skeleton from measurements, a body as one smooth surface around it, sewing patterns that are cut to that
body and draped by a cloth simulation, then seams, hems, stitching, shoes, hands and a face. `src/sim/bodyLogic.js` is a runner as the game knows
them: position, speed, action. `src/character/motionLogic.js` turns that into a pose for every frame: a gait calculated from speed and leg length,
feet fixed to the ground by inverse kinematics, joint limits, balance, key poses for the actions, and springs for hood and cords.

The face has eight shapes, made in `tools/gen/human/express.py`: lids half shut and shut (they turn about the eyeball), mouth open, wide, smiling and
rounded, brows up and knit. The mouth is cut open along the line of the lips and has teeth, gums and a tongue behind it. `src/character/moods.js` says
what a mood is made of and how a shout moves the mouth, `faceLogic.js` picks moods by what the body does, breathes, looks around and blinks, and
`src/game/cries.js` is the timetable that sound and mouth share. `node tools/check-face.mjs [runner watchman courier]` tests all of it without pictures.

`node tools/check-motion.mjs [--name=courier]` tests all movement by the numbers: sliding or floating feet, joint limits, jumps between poses,
the vaulting hand. `node tools/film.mjs --speed=5.6 --do="1:jump()" --from=1 --to=1.8 --n=8 side` saves a strip of frames.

## On a phone

The same page runs on phones and tablets, best held upright: tap to start, swipe left or right to change track, up to jump, down to slide.
It needs WebGPU: Chrome on a recent Android phone, or Safari on iOS 26. `src/phone.js` decides what a phone is and holds every number that differs:
textures of a quarter of the size, models with fewer triangles and without their finest level, smaller shadow maps, no ambient occlusion pass, mirroring or
motion blur, and a picture of 900,000 pixels at first. If the phone keeps up with that, it tries twice as many, then 1.3 million, and keeps what costs no time; if not, the picture
gets smaller, and grows again once the phone has time (`src/game/fit.js`; `?pixels=` sets the number). If the graphics fail with the sharper picture, it is not tried again for a week. Everything on the graphics card is dropped from the page.
Phones also start in small steps. In Safari all graphics work happens in another process, which is cut off if it falls 15 seconds behind or runs out of memory.
So materials of one kind share a shader (about 200 instead of 533), the driver gets eight at a time, and the page waits for the graphics card after every step
(`src/render/inTurn.js`, `caughtUp` in `src/engine.js`). Small buffers are slots of a few large ones (`src/render/pool.js`), and only what the first picture shows
is got ready before the start; `src/world/nursery.js` does what is near on the title screen. If the start fails all the same, the page loads again by itself with
`?lighter=1`: smaller textures and shadows, and no sharper picture. If that fails too, it says how far it got.
A phone's first start downloads about 30 MB before it builds the scene: models, textures and the sky. The light of the first five stretches and the sound follow while
the shaders are being made, and the title screen waits for that light only. A stretch whose light is still on its way is lit like another one until it arrives
(`loadRing` in `src/render/gi.js`). `src/packed/files.js` keeps the order: the urgent files first, the biggest of them before the others, never more than ten at once. The light for
phones has six binary digits per number instead of ten, which makes it a third smaller.
In play, no more than two pictures are on their way to the graphics card (`src/render/pulse.js`). Most versions of Safari do not hold a page back that asks for more than
the phone can draw; the queue grows, and work that has waited for three seconds counts as hung and ends the graphics while the game goes on. The same file checks every few
seconds that pictures still arrive. If not, the game stops and says why, and a tap loads it again with less detail.
Phones do not use render bundles. Safari makes several objects in its graphics process for each, keeps them until the page's rubbish is collected, and checks every index of
a new one again; this game would make about seven in every frame. `src/render/tape.js` keeps the recordings in the page and plays them back as ordinary draws, which takes about 2.5 ms
per picture on a computer. `?tape=0` brings the bundles back.
iOS ends Safari's graphics process when it takes too much memory, and the page only hears that the graphics were "destroyed". So phones keep about 380 MB on the graphics card
(430 with the sharper picture) instead of 580: textures of 512 pixels, far copies of models in shorter numbers, shadow shapes without doubled corners (`src/world/world.js`), a smaller sky for reflections, and
no depth for images that need none. Draws that differ only in where their numbers are share their bind groups (`src/render/groups.js`), and everything a picture needs goes to the
graphics card in one batch (`src/render/batch.js`) instead of about seventeen. `?share=0` and `?batch=0` switch these two off.
`?phone=1` shows that version on a computer, `?phone=0` the full one on a phone. Browsers offer WebGPU only over HTTPS or on `localhost`, so a phone
cannot open the address of `npm run dev` in the local network; use a published copy, or `adb reverse tcp:5199 tcp:5199` with a cable.

## Rebuild the assets

`npm run setup` makes everything that is generated, in `public/gen`. These are the single steps, for working on something.
`.\dev`, `.\assets` and `.\person` do the same as `npm run dev`, `npm run assets --` and `node tools/person.mjs`.

| Step | Command (Git Bash) |
|---|---|
| Textures, sky and the masks for wear | `npm run setup -- surfaces` |
| Some textures | `sh tools/gen/textures.sh brick rust` |
| Every sound, in about 5 seconds | `npm run setup -- sound` |
| Every asset that is out of date | `.\assets` (all 138 take about 2 minutes on an i7-7700K) |
| Some of them | `.\assets hopper pipes_* family:street --force` |
| A variation of your own; reload the inspection page to see it, delete `public/gen/mesh/my_hopper.*` to drop it | `.\assets my_hopper=hopper_wagon load=empty "owner=NORTH QUARRY"` |
| Models for phones, about 5 seconds; `.\assets` does it too | `node tools/phone-models.mjs` |
| The people as the game and as phones use them, after changing `tools/lighter.mjs` | `node tools/lighter.mjs runner watchman` |
| Assets, then the light of the scene and of the nine stretches of the line | `sh tools/gen/scene.sh` |
| The light of the scene and of some stretches (about 10 s each) | `SKIP_ASSETS=1 SEGMENTS=".6 mill halt" sh tools/gen/scene.sh` |
| Light only (about 2 minutes on an RTX 3060 Ti; needs NVIDIA driver 580 or newer, otherwise about 3 minutes on the processor) | `SKIP_ASSETS=1 sh tools/gen/scene.sh` |
| Path-traced reference | `blender -b --factory-startup --python tools/gen/gi.py -- ref hero 48 960 540` |

Re-bake the light after moving or adding anything large.

### Add an asset

1. Write a function that returns a `Mesh` in one of the modules in `tools/gen/assets` and put `@generator(family, ...)` above it.
   The decorator holds the parameter ranges, how it is baked, and what it stands on in the inspection page. `kit/registry.py` explains it.
2. Detail levels: `lods=3` calls the function once per level; `lods=(18, 50)` derives the coarser levels for those viewing distances.
3. Name it in `tools/gen/catalog.py`, run `.\assets`, and look at it in the inspection page. The build warns about inside-out faces,
   parts without a material and levels that save too little.
4. Place it in `src/world/segments.js` (the line of the game) or `src/world/layout.js` (the review scene; detail distances are here for both).

### Add a stretch of line or an obstacle

A stretch is an entry in `SEGMENTS` in `src/world/segments.js`: 72 m of the line as a list of assets and places. Which stretch may follow which is in
`src/sim/routeLogic.js`, and its name goes into `STRETCHES` in `src/sim/balance.js`. Bake its light as above. An obstacle is a line in `THINGS` in `src/sim/balance.js` (size, how to get past it, points), a number in
`STORE` in `src/game/things.js`, and a place in `src/sim/courseLogic.js`. `node tools/check-game.mjs` then plays 60 long runs without pictures and reports
whether every one can be got through.

## Layout

| Path | Contents |
|---|---|
| `tools/gen/kit` | Modelling framework: chamfered solids, plates with holes, sweeps, lathes, lettering, booleans, subdivision, displacement, Geometry Nodes, automatic detail levels, noise, texture compression, GLB export with baked occlusion |
| `tools/gen/assets` | Generators, by subject. They know nothing about the scene or the game |
| `tools/gen/catalog.py`, `make.py`, `build.py` | Which assets exist and with which parameters; builds what is out of date |
| `tools/gen/meshdiff.py` | Tells whether a change in generator code changed what it makes |
| `tools/gen/recipes.py`, `tools/gen/emblems.py` | Height-first texture recipes; the faces of the coin and the 2x sign |
| `tools/gen/sound.py` | Everything one hears, calculated from noise and tones: steps, stones, sheet metal, coins, trains, the watchman's whistle and voice, the places and their echoes. `--sheet oi horn` draws them, `--wav folder` writes them out |
| `tools/gen/gi.py` | Path-traced light volume and reference renders |
| `src/engine.js` | What all pages share: renderer, sky, light, materials, frame loop |
| `src/inspect` | The inspection page |
| `src/sim` | The game without pictures: numbers to tune (`balance.js`), the state of a run (`gameData.js`), and functions that change it (`…Logic.js`). See below |
| `src/game` | The game page: the one loop (`main.js`), what is kept between runs (`metaData.js`), and everything seen, heard or pressed (`board.js` and what it calls). `dust.js` is what feet kick up; `?dust=0` leaves it out, `tools/kicks.mjs` films it. `sound.js` decides what is heard when, how loud (`MIX`) and from where, `speaker.js` plays it |
| `src/character` | Rig, gait, poses and movement, skin and cloth materials, the movement studio, the run along the platform (`ride.js`) |
| `tools/gen/human` | The person: skeleton, body, garments and cloth simulation, shoes, hands, face |
| `src/world` | Layouts (pure data), the endless line made from them (`line.js`), and the instanced, level-of-detail renderer (`world.js`) |
| `src/render` | Materials, frame graph, light volume, and `submit.js`, which sends the graphics card only the numbers that changed |
| `tools/shot.mjs`, `tools/diff.mjs`, `tools/crop.mjs`, `tools/check-live.mjs`, `tools/check-inspect.mjs` | Captures, image comparison, enlarged crops, interaction checks for the review scene and the inspection page |
| `tools/check-game.mjs`, `tools/check-camera.mjs`, `tools/check-play.mjs`, `tools/profile.mjs` | Rules test without pictures, the camera followed through whole runs (jolts, trains and bridges in its way, runner in view), a run through the game page as a person would play it, frame times during play (`--live` for what really arrives on screen) |
| `tools/check-jumps.mjs` | Whether legs, feet and hips move smoothly through every kind of jump and landing, at 60, 144 and 200 pictures a second (`--name=watchman`, `--only=5 --trace`) |
| `tools/check-sound.mjs` | Plays whole runs through the real mixer faster than life, writes them to `shots/sound_*.wav` and measures them: loudness, clipping, clicks in loops, whether every event and step is heard |
| `tools/check-face.mjs` | Whether lids cover the eye, the mouth closes, nothing tears in any expression, people blink often enough and shouts fit the sounds |
| `tools/check-steps.mjs`, `tools/tune-steps.mjs` | Whether every step is smooth, also in slow motion; looks for better knee and hip timing in `src/character/gait.js` |
| `tools/check-motion.mjs`, `tools/check-studio.mjs`, `tools/film.mjs` | Movement tests, interaction check for the studio and the run along the platform, film strips |
| `tools/zfight.mjs` | Finds surfaces that overlap closely enough to flicker |
| `tools/stability.mjs` | Sharpness and flicker while the camera moves, against settled stills |
| `tools/flicker.mjs` | Flicker between consecutive frames of the live page, with a heat map |
| `tools/pops.mjs` | Whether changes of detail level show: the same run filmed as it is and with everything at full detail |
| `tools/seams.mjs` | Whether the endless line shows being put together: new stretches, the jump back towards zero, merged far copies |
| `tools/levels.mjs` | Tone of each detail level of an asset at the same places, for matching them |
| `tools/check-submit.mjs` | Whether `src/render/submit.js` forgets to send anything: three.js evaluates every draw again in full and must find nothing new |
| `tools/passes.mjs` | What each render pass costs the graphics card in play |
| `tools/web/pack.mjs`, `build.mjs`, `serve.mjs`, `check.mjs`, `check-live.mjs`, `check-phone.mjs` | The published version: packs the generated files (for computers and, lighter, for phones), builds `dist/web`, serves it, compares it with the original, plays it on a site as a visitor with a computer or a phone |
| `tools/check-caught.mjs` | Gets the runner caught in hundreds of places and follows the camera round to the front of them: jolts, things in its way, faces in view, traffic that would drive through them (`--first`, `--runs` to split it) |
| `tools/check-watchman.mjs`, `tools/check-start.mjs`, `tools/check-joins.mjs` | The watchman through whole runs; late frames in the first seconds (`--cold`: like a first visit); buildings of neighbouring stretches that stand inside each other |
| `tools/web/check-board.mjs` | The leaderboard on a local copy of the site with a stand-in database. On the live site only with `--look`, which sends nothing |
| `tools/trailer/` | The trailer. `shots.js` is the shot list, `film.mjs` draws it frame by frame (`--look`: contact sheet only), `sound.py` calculates music and effects, `join.mjs` puts them together, `check.mjs` plays the result. Finished films are in `trailer/` |
| `tools/preview.mjs` | The short silent film for PlayHarmony's page, at most 1 MiB -> `release/preview.mp4` (`--look`: pictures only) |
| `docs/quality-backlog.md` | Visual review: open and fixed weaknesses, measurements |

### How the code is organised

The code is data-oriented: data in plain typed arrays, separate from the functions that work on it. Every part has one of these roles, and may only
use those to its right: **Game** → **Board** → **Logic** → **Balance** and **GameData**.

| Role | Files | Rule |
|---|---|---|
| Balance | `src/sim/balance.js` | Numbers to tune. Never changes while the game runs |
| GameData | `src/sim/gameData.js`, `src/character/motionData.js` | All state, as parallel arrays and counts, allocated once. A thing is an index, not an object |
| Logic | `src/sim/*Logic.js`, `src/character/motionLogic.js` | Functions only. The only code that changes GameData. No page, no pictures, no allocation per step; steps of 1/120 s, repeatable from a seed |
| Board | `src/game/board.js` and what it calls, `src/game/sound.js`, `src/world` | Pictures, sound and input. Reads GameData, never changes it |
| MetaData | `src/game/metaData.js` | Best run, coins and whether sound is wanted, kept between runs |
| Game | `src/game/main.js` | Owns the data and the one loop: input, logic, pictures |

The scenery follows the same pattern: blocks, slices and chunks are rows in typed arrays (`src/world/world.js`). The few classes left extend
classes of three.js, which calls them.

## Publishing

The game is on https://nitzan.games/railway-district and https://playharmony.ai/games/1473e03f/Railway-District. Both get the same files.

1. `node tools/web/build.mjs --pack` makes `dist/web`. Leave out `--pack` if nothing in `public/gen` has changed.
2. `node tools/web/serve.mjs`, then `node tools/web/check.mjs run:150,3` and `node tools/check-play.mjs --url=http://localhost:5290/`.
3. nitzan.games: the site's own repository takes `dist/web` in with `node scripts/package-railway-district.mjs`.
4. PlayHarmony: `hm upload . --make-live` in this folder. The listing is described in `hm.json`; its pictures are in `release`.

`dist/web` is plain files with relative addresses, so any web server will do for a copy of your own. The leaderboard only works on nitzan.games.

## Licence

[MIT](LICENSE). Use the code and what it generates as you like, commercially too, as long as the licence text stays with it.
