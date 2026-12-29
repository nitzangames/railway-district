# Visual quality backlog

Judged from the fixed views in `src/cameras.js` (`hero track macro high left right far`)
plus close orbits. Each entry names the system at fault, because that is where the fix has to go.

## Open

- The phone version (2026-12-29) has only been tried in Chrome on a computer that imitates a phone, without the optional graphics features phones may lack. Speed, heat and memory on real phones are unknown; Safari has not been tried at all.

| # | Weakness | Seen in | Cause | Plan |
|---|---|---|---|---|
| 1 | In play at 1440p on the RTX 3060 Ti the card needs 13 to 15 ms of the 16.7 ms a 60 Hz screen allows, so there is little to spare; 1 to 4 % of frames come more than 3 ms late, hardly any is dropped | game | About 8 million triangles a frame over all passes; the two scene passes are limited by them, not by pixels (`tools/passes.mjs`) | Coarser person (7), fewer triangles in buildings close by; measure on the target machine first |
| 2 | Fine detail softens in motion: hero keeps 48 % of its still contrast at 2 m/s | hero, right | Resampling history every frame at 0.75 scale | Compare at scale 1 on the target card |
| 3 | Shop goods are plain coloured blocks when seen close up | orbit 250 | Material (interior mapping) | Fine for the running line; revisit if the camera gets nearer |
| 4 | The world ends behind the start camera | review scene only | Composition | Not in the game, whose line has no ends |
| 5 | Trees change leaf size between detail levels, spread over several metres | game, close to the walls | Models | Same leaves at every level, as the small plants have now |
| 6 | Bay numbers on the roller shutters bridge the slats | orbit 100 | Geometry | `ribbed_text` for horizontal ribs |
| 7 | One resolution of person for every distance (462,000 triangles, about 2 ms) | follow cameras | Level of detail | Coarser body and clothes for the running camera |
| 8 | Eyes, brows and mouth move, the rest of the face hardly does: no wrinkles on the forehead, cheeks stay smooth; faces are symmetrical | movement studio, close shots | Eight shapes for the whole face | Creases as a second normal map, faded in with the shape; left and right halves apart |
| 9 | Hoodie moves only with body and thighs, no swing of its own | movement studio, sprint | Animation | Springs for the hem like those for hood and cords |
| 10 | Looking back along the platform shows where the world ends | review scene, follow camera `ahead` | Composition | Not in the game |
| 11 | A few bright single pixels along the overhead wires while moving | review scene | Upscaler | Wires as lines of constant width on screen. The game has none over the tracks any more |
| 12 | Loading takes 20 to 25 s, most of it building shaders | game | Three.js builds 440 shader pairs in script | Fewer material variants |
| 13 | Only nine different stretches; attentive players will recognise them | game, after a few minutes | Content | More stretches, or parts swapped by seed (each needs its own light bake) |
| 14 | The low bar covers the runner's head for a moment while they slide under it | game | Camera | Higher camera since the rebuild; fade the bar if it still bothers |
| 15 | The balance of the sounds was set by measuring. The player likes it ("sounds great"); single sounds may still want changing | game | Set without ears | Balance after listening: `MIX` in `src/game/sound.js`; voice in `tools/gen/sound.py` |
| 24 | No music | game | Not asked for so far | The trailer's calculated music could be a start |
| 19 | The boards above shops may change colour between detail levels | game | `city_building` draws random numbers for letters only at the finest level, which shifts the ones after | Own random stream for the letters |
| 20 | Scores are reported by the browser and can be faked | leaderboard | Same as on all PlaySDK boards | Send seed and key presses along and replay the run on the server; the simulation repeats exactly |
| 17 | The published version takes about 36 s to load on a first visit here: 153 MB, then the shaders | nitzan.games, PlayHarmony | Size of the light and texture files | Smaller light volumes; load distant stretches while playing |
| 18 | The published version was tried on one PC only. Weaker cards get a smaller picture (`src/game/fit.js`), which is tested by numbers, not on such a card | published version | No other hardware here | Collect reports; a setting for picture size |
| 21 | The courier's foot hesitates for about 0.02 s before touchdown at a jog (4.8 to 5.5 m/s) | movement studio only | A shorter body with the same stride reaches the ground with a nearly straight leg | Stride length by leg length in `src/character/gait.js` |
| 22 | Kicked-up stones cast no shadow, and dust ignores the shadows of the two people | close side views | Left out for speed | One shadow draw for the stones if it shows in play |
| 23 | In one kind of jump (17 m/s, only at 200 pictures a second) the watchman's foot hesitates for 5 ms before touchdown | nowhere so far, `check-jumps.mjs --name=watchman` | Predicted and real landing differ by one simulation step | Hand the time over from the simulation's own step |

## Fixed

- **Nobody saw the faces in play** (2026-12-29): the camera stayed behind both people, also when the runner was caught. Now it runs on past them and turns round to the front in 1.35 s (`goRound` in `src/game/camera.js`), along half an ellipse chosen beforehand so that nothing stands in the way; where the front is blocked it stops at the side. `tools/check-caught.mjs`, 603 catches: in front of them in 96 %, never inside anything, fastest turn 7.1 degrees in a frame; 2 catches end the swing with a jolt (between two wagons, where the runner comes to rest somewhere else than foreseen).
  - *The line behind the runner* is put down again while the camera looks across it, one stretch a frame (`putBehind` in `src/world/line.js`), and closed off by a tunnel before the first stretch. Live at 1440p: 58 to 60 pictures a second while it turns, at most three of them late, no shader built.
  - *Held off the track*: caught between two tracks, the runner stopped there and the watchman grasped at nothing in 40 of 669 catches. They now finish the step across: 3 of 669. Caught at the edge of a roof they fall instead of sinking.
  - *Trains drove through the two of them* in 19 of 413 catches. What comes on their track now pulls up 6 m short (`haltTraffic`); 1 of 413 left, a trolley already on top of them.
- **Faces had one expression and never blinked** (2026-12-29). Eight shapes made in `tools/gen/human/express.py`, moods in `src/character/moods.js`, behaviour in `faceLogic.js`, tested by `tools/check-face.mjs`:
  - *Lids* turn about the eyeball instead of sliding over it. Seen from the front 188 mm² of the eye show at rest, 218 wide open, nothing when shut, and the ball comes through nowhere on the way. Every blink closes the eye; 28 a minute in play.
  - *The mouth* is cut open along the line of the lips, with teeth, gums and tongue behind. A smile looked like a snarl at first: the teeth were grey and lay too far back, the upper lip hardly rose.
  - *A strand of lip across the open mouth* (watchman and courier): a point on the cut that did not belong to the opening counted as upper lip in the middle of the lower one. The test now looks for skin that is drawn out.
  - *Stubble broke up into dark dots* where skin stretches. Finer and softer.
  - *In the game the watchman did not open their mouth to shout*, although the studio showed it: they are put in their place in the same moment, which cleared their face. `check-play.mjs` now looks at the mouth in the game itself.
  - Cost: about .3 ms of script a frame; 66 to 67 pictures a second at 2560 x 1440, 67 to 68 with the old people (alternating, seed 9). The two people in play grew from 14.3 to 21.9 MB, the packed game stays at 159 MB.
- **The game was silent** (2026-12-29). `tools/gen/sound.py` calculates 44 sounds in 96 versions (9.7 MB, 7.2 MB packed), `src/game/sound.js` plays them by what bodies, events and trains do:
  - Whole runs through the real mixer (`tools/check-sound.mjs`): -18 to -21 LUFS while running, -32 to -34 when only the place is heard, highest point .92, at most 12 of 28 channels in use, every event and every step heard.
  - Frames: 16.68 ms with and without at 1600 x 900, none late. Setting it up takes 67 ms and is done behind the loading screen.
  - Long rows of coins hammered one very high note; now they climb a scale and then play softly around its end.
  - Found on the way: a jump pressed just before landing happens within one picture (2,413 of 2,666 when pressing eagerly) and had no sound and *no dust*. Both look for it now (`again` in `sound.js` and `dust.js`).
- **Seven complaints about the trailer, all of them about the game too** (2026-12-29, seen by the player):
  - *The watchman teleports in* (0:13): the shot put them on the spot 9 m away in mid-picture. They now come running from 15 m behind the camera (`shout` in `tools/trailer/shots.js`).
  - *They run on the rail*: `CHASE.beside` was .74 m from the middle of the track, the rail is at .72 to .79. Now .50, boots inside the rail. So that they do not cover the runner, the camera moves up to .95 m to the other side as far as trains alongside leave room (`free` in `src/game/camera.js`). `check-camera.mjs`: covered in 0 % of frames, as before; in the stumbling test (`--clumsy`) 9.3 %, before 2.9 %.
  - *The runner looks like a coarse level of detail* (0:26): there is only one level in play, but it is a simplified model, and the shot's focus wandered off the runner. Films now use the full model (`?full`) and hold the focus.
  - *Flicker at the top of the jump* (0:39) and *broken jumps with spring boots* (0:45): the body's sideways speed changed sign at every step of the simulation once it had arrived in its lane, which shook the legs; the time of landing was guessed from the ground under the runner, not from the ground they were going to land on; legs stood still in long flights; hips dropped at landing. Now watched by `tools/check-jumps.mjs`.
  - *Coins vanish instead of being collected*: they now fly round the runner and shrink into their chest in a third of a second (`popAt` in `src/game/coins.js`).
  - *Faces* (0:51): the real cause was the attachment, not the model: the head was bound to its bones by height alone, so mouth and chin belonged to the neck (0 to 60 % head) and were dragged across the face whenever the head turned. The studio looks straight ahead, which is why it never showed there. Face and jaw now turn with the skull (`held` in `face_parts`, `tools/gen/human/assemble.py`). Also modelled anew: jaw, chin, cheeks, brow, lids with a crease, almond eyes, nose, ears, lips with real edges, folds beside the mouth, denser brows. Runner, watchman and courier differ (`gaunt`, `eyes`, `lines` in `people.json`). Skin less bumpy, eyes less white.
- **Black hole at a bent knee** (2026-12-29, found while looking into the above): the cloth's fold shape was shaded as if the leg were straight, where stretched cloth overlaps itself and faces inwards. Its shading is now worked out in the pose it was made for (`facing` in `tools/gen/human/finish.py`; the pose bends that one joint only, see `bends`), and `unfold()` keeps cloth from turning inside out.
- **Torn armpits with raised arms** (2026-12-29, found in the grab shot): the elbow's fold shape reached up to the shoulder. It now fades out along the upper arm.
- **Magnet flashed white in the hand** (2026-12-29, found in the slide shot): its paint mirrored the low sun at a grazing angle. Layered materials can now be given less shine (`shine`, needs three's physical material; the standard one ignores the setting).
- **Gold lines on the wall behind a turning coin** (2026-12-29, found in the coins shot; only with a resting camera): every position of the coin's edge stayed behind, because the upscaler took a spot the coin had just left for the wall it had always seen. It now looks whether the nearer thing was on that very spot, is gone, and whether something moving is close by (`left`, `passing`, `tinged` in `src/render/upscale.js`). Flicker with a resting camera stays at 0 % (`tools/flicker.mjs hero high`).
- **Trousers through the hoodie's hem when sprinting** (2026-12-29, was no. 16): the hem's shape was made for a thigh at 55 degrees and stretched beyond. There is a second one for 92 degrees, reached step by step so that the hem stays on the right side of the thigh: at 60 to 91 degrees at most 13 of 1,876 hem points are inside the thigh, before up to 201. Above 95 degrees (slides) some still are.
- **Feet left the ground untouched** (2026-12-28, asked for by the player: "dust / rocks when the player and watchman hit the ground"): `src/game/dust.js` now kicks up stones, grit and dust for both on steps, push-offs, landings, slides, stumbles, vaults and crashes; rust flakes and thinner dust on roofs. Dust drawn into the scene was averaged away by the upscaler, so it is laid over the finished picture (`air` in `src/render/pipeline.js`). Frame rate live at 1440p: 65 a second with, 66 without.
- **Steps stuttered** (2026-12-28, seen by the player in the trailer's slow motion, left leg at 8 s; the same in play): as the foot left the ground the knee bent, straightened by up to 10 degrees and bent again, and half way through the swing the foot lost up to all of its forward speed. Causes: a leg path stitched from pieces with different accelerations, push-off up to the very end of the leg's reach, and a ground clearance that switched on and off. Now one smooth curve per joint, an earlier heel, eased clearance and new knee timing. `tools/check-steps.mjs` fails with the old legs at every speed and passes for the runner and the watchman.
- **Shop signs on top of each other** (2026-12-28, seen while filming the trailer): at 7 of 35 joins between stretches, buildings stood inside each other. Moved apart, light of three stretches baked again, `tools/check-joins.mjs` watches it.
- **Coins counted again on every frame after a run, and a quick restart lost the run** (2026-12-28): `finish()` in `src/game/main.js` now runs once per run.

| Weakness | Cause found | Fix |
|---|---|---|
| Legs crossed in the run, seen from behind (reported by the player) | Feet were planted 1.4 cm beside the middle line, and the turning hips swung the folded shin behind the other leg: ankles overlapped by up to 9 cm | Feet 6 cm beside the line; `apart` in `motion.js` keeps knee and ankle of the leg in the air on their own side. At least 12 cm between the ankles at every speed; `check-motion.mjs` watches it |
| Hard to tell that a power-up is on, and when it ends (reported by the player) | A small bar in the corner, nothing on the runner | Spring boots and magnet are worn (`src/game/gear.js`); round timers with pictures at the top, blinking for the last 2 s |
| Coins, magnet, boots and 2x sign looked like plain game tokens next to the scene (reported by the player) | Few shapes, one flat glowing material each | Struck coin with relief and patina, forged magnet with chipped paint and filings, real shoes on steel coils, enamel sign with rust at the chips (`emblems.py`, `pickups.py`); no glow |
| Buildings and trains still popped up in the distance (reported by the player) | A new stretch was put down 288 m ahead, where haze hid only about half of a tall building. `pops.mjs` could not see it, as both its films share that moment | Everything dissolves between 226 and 284 m; haze reaches higher there; `tools/seams.mjs` checks it |
| Lettering, rails, door gear and weeds appeared as one came near; the magnet turned from grey to red | Coarse levels left them out, or thinned out the points that carry the wear | Kept at every level where they are large enough to see; small plants are the same plant leaf for leaf |
| A bright band and swirls on the track that travelled ahead of the runner | Beyond the modelled stones the flat bed sent back sunlight like a smooth wet surface; sleepers a few pixels apart made moire | Matched to the modelled stones (within 5 %); sleepers and stones take on their common tone with distance |
| One flash every 1,800 m | All picture history was dropped when the drawn world jumped back | History is carried over (`src/render/shift.js`) |
| 11 % of frames came late in play (reported by the player) | 9 million triangles a frame, and nearly 200 draws recorded again in each | Third level for ballast, coarse far ground, shorter distances for the finest levels, stones and small things recorded in groups of their own |
| Coins and signs smeared at speed | 1/170 s exposure | 1/280 s |
| Constant flicker in play (reported by the player). An earlier check at four places had called the switches invisible, which was wrong | Detail levels changed for a whole 12 m group in one frame; bridges, tunnel mouths and walls vanished altogether beyond 70 m; levels differed in shading by up to 40 % and in random details (stones, window panes) | Levels dissolve into each other over the last quarter of their distance; only stones, grass and litter may end; shading of coarse levels taken from the finest one (under 10 % apart); same random choices at every level |
| Dotted traces of the overhead wires across buildings while running | Lines thinner than a pixel in the upscaler | High gantries without wires over the tracks in the game, which the roofs need anyway |
| Camera dropped within one frame when the runner left a roof | It was held above the roof until that ended | Damped spring with limited pull in every direction, `tools/check-camera.mjs` |
| Played like an obstacle walk: no way onto the trains, nothing to collect | Design | Three tracks, ramps, roofs, leaps between trains, coins, power-ups, faster and quicker on their feet |
| Everything went soft at speed; limbs see-through inside a hard outline | three's motion blur averages only along each pixel's own motion, and takes vertical motion upside down, so streaks ran across the direction of travel | Own blur in `src/render/blur.js`: tiles with the fastest motion, near things laid over far ones, 1/100 s exposure |
| Outlines of signs and wires repeated across the sky while the camera travels | The sky does not move on screen then, so its history counted as "at rest" and was kept | Sky history is only trusted while the camera stands still (`travel` in `src/render/upscale.js`) |
| White dashes on the platform, like rain | Single reflection rays that hit a lamp, streaked by the motion blur | Reflections are limited to what their surroundings also see |
| Grainy shading on moving clothes | Ambient occlusion averaged over few frames | Smoothed over its noise pattern within a surface |
| Trousers came through the hoodie's hem (242 of 3,286 points in a running pose) | Hem and trousers followed different bone weights; bone weights alone fold the ribbing inside | Hem takes the trousers' weights in front and hangs from the hips behind, plus four pose-driven shapes made by sliding the cloth over the turned thigh (`over_thigh` in `human/assemble.py`) |
| Vaulting hand hovered 35 to 45 cm above the barrier | Flight path too high for the arm to reach | Lower path, body tipped over the hand, trailing leg tucked |
| Forearm looked cobbled | Knit texture ten times too large: the sleeve was unwrapped as a closed tube | Sleeve cut along its underarm seam |
| Bat-wing under the arm | Border between arm and body weights ran through the sleeve | Border through the armpit, spare cloth held near the body |
| Flat, milky light everywhere | No indirect light data | Path-traced probe volume (`tools/gen/gi.py`) |
| Yard almost never saw the sun (5 % of probes) | Composition: tall blocks across the sun's path | Low blocks on the sun side, now 21 % |
| Brown cast and washed-out sun side | Grade, haze density | White balance, thinner haze, weaker sun in-scatter |
| Black smudges round train windows | Panel vertices hidden under gaskets bake to zero occlusion and bleed outward | Occlusion floor for broad panels (`FLAT` in `kit/export.py`) |
| Bare grey wedges beside doors and between windows | Narrow strips triangulate rim to rim, so edge distance is 0 and they shade as chipped | Seed points until interpolated edge distance matches the true one |
| Containers and fluted skirts inside out | Open profiles ran the wrong way | Reversed point order |
| Bright strip at the horizon | Track ended in open, sunlit ground | Tunnel portal and land under the city |
| Sign lettering painted over windows and cut by pilasters | Placement | Moved to the parapet |
| Letter A read as O | Glyph shape | Redrawn |
| Grey veil over backlit views | Haze density, bloom (isolated by switching each off, checked against the Cycles reference) | Haze 0.0034 to 0.0015, bloom 0.055 to 0.034, saturation 1.12 |
| Black piers between city windows | Four-vertex faces with every corner under trim | Occlusion floor for wall materials |
| Lit windows full of pixel noise | Interpolated instance seed jitters, the hash amplifies it | Seed quantised in the shader |
| Stone looked like wood grain | No coursing, stains too fine | Running-bond blocks with mortar joints, broader stains |
| City windows one flat orange | One lamp colour and level | Rooms follow the real window grid; blinds, curtains, varied lamps |
| Shops were empty lit boxes | No shopfront geometry | Fascias with names, mullions, transoms, stocked shelves |
| Tank ends blank | Geometry | Petal welds, hazard panel, stencils, own weathering |
| No trace of people | Content | Spray-paint generator: layered pieces, tags, drips |
| Everything past about 100 m fully sunlit, tunnel floor white | Shadow maps end there | Baked sun visibility takes over beyond the last cascade; probe grid extended into the bore |
| Street visible through the tunnel walls | Lining wound inside out | Direction reversed |
| Ballast turned lighter where the modelled stones end | Flat bed has no gaps between stones to shade it | Bed tone matched by measurement (`tools/mean.mjs`); in shade within a few levels, in direct sun still somewhat lighter |
| No switches | Content | Crossover with planed blades, frogs, wing and check rails, point machine |
| Surfaces flickering through each other (55 pairs, 116,241 px over 31 views) | Coplanar faces in the generators, plus too little depth precision at range | Parts given real offsets, reversed float depth; 2 pairs and 121 px left (`tools/zfight.mjs`) |
| Textures and fine detail went soft or crawled when the camera moved | The upscaler re-read its history with a bilinear filter every frame; no mip bias for the 0.75 scale; hard shader thresholds | Own resolve in `src/render/upscale.js`, mip bias, anisotropy 16, thresholds widened by pixel footprint, sharpening |
| Motion blur grew when the frame rate dropped | Shutter tied to the frame, not to time | Fixed 1/150 s exposure |
| Rectangular dark patch at the right and bottom of some views | Reflection history ran at screen size but read depth at scene size; reversed depth exposed it | Those stages run at scene size (`atSceneScale` in `src/render/pipeline.js`) |
| Hard edge, and popping, where modelled stones end | Whole chunks swapped at once | Dithered dissolve between levels |
| Look controls inverted | Sign | Drag right looks right, drag down looks down |
| White, glittering lines between the storeys of the office towers | Glass stopped 11 cm short of the panel above: a slit right through the building | Glass tucks in behind both panels (`city_building` in `arch.py`) |
| Containers, sleepers and train sides boiled in the middle of the screen, even standing still | Ridges of one or two pixels look different under every jitter, and the upscaler clipped its history to each single frame | History is kept while the camera rests, and on far surfaces whose distance matches |
| Signs fell apart while moving | One frame can miss a thin stroke with all nine samples; clipping history to those erased it | Same fix. Settings made no difference because a tolerance times zero contrast is zero |
| Black and white specks in the ballast | The dissolve repeated every 8 frames, the camera jitter every 32, so each pixel always saw the same phase | Golden-ratio dither |
| Small lamps and lit letters blinked | Averaged as raw light, one bright sample outweighs all others | Averaged in compressed brightness |
| Sun shadow grid shifted every frame; one bias for both shadow maps | Fitted to the jittered projection | `src/render/sun.js` |
| Train nose plain | Geometry | Lamp surrounds, jumper cables, hoses, horns, wipers, handrails, steps, stripe |
| Graffiti and names floated over the container ribs | Flat strokes in front of a folded sheet | `fold` in `kit/parts.py` cuts them at each crease and lays them on the sheet |
| No shed, little pipework, empty ground before the tunnel | Composition | Wagon workshop, steam main along the ironworks, walled cutting with the street on top |
| Spiky stones on the sleepers | No limit on their proportions | Needle-shaped stones rejected in `rock_library` |
| Hopper load looked like snow with black dots | Its base used the material meant for single stones | Own `stoneload` material with the ballast texture |
| Ticket machines were a flat blue rectangle, buffer stop a bare frame | Geometry | Fare screen, header, reader, keypad; gussets, bolts, chain, stop lamp |
| Distant lettering broke into shards | The automatic detail levels merged its strokes | Lettering stays whole until its strokes are under half a pixel, then goes |
| White rim round objects on the inspection stage | The first frame after compiling used up the history restart | Restart again after compiling |
| Dotted dark edge round the runner | Running forward uncovers a new strip round the outline in every frame; one frame's samples went through a sharpening filter | Newly uncovered pixels are spread softly over their own surface first (`soft` in `src/render/upscale.js`) |
| Fans of repeated wires on walls while running | History trusted by distance alone where a wire had just passed | Not trusted where something nearer was a frame ago (`wentBy`) |
| Holes beside three bridges, with nothing behind | Walls stopped half a metre short of the abutments | Brick piers close the joints; all nine stretches photographed to both sides afterwards |
| Open gap and black panel between passenger cars | Coupled 1.4 m apart, the bellows are made for 0.4 m | Coupled at 20 m between centres |
| Foreground too blurred while running | 1/100 s exposure | 1/170 s |
| Errors and a frozen picture after resizing the window | Recorded draw lists held on to images of the old size | Recorded anew after a change of size |
| Loading bar stood still for 16 s | Every shader was built in one step | A few materials at a time, then stretch by stretch |
| Cones stood still when run over | Nothing happened in the picture | They fly, land and slide |
| Black page for several seconds at the start | No loading screen | `src/loading.js`, with real progress and a message when WebGPU is missing |

## Reference comparison

`blender -b --factory-startup --python tools/gen/gi.py -- ref hero 64` renders the same layout in Cycles with plain diffuse
albedos. Use it to judge light levels, shadow depth and colour bleed, not surface detail: it has no textures or gloss.

## Performance

Measured on an RTX 3060 Ti and i7-7700K, 1600x900 output, 0.75 internal scale, hero view. The target card is an RTX 5070 Ti at 1440p,
which has not been tested.

| State | JS per frame | Wall clock per frame |
|---|---|---|
| Before freezing static meshes | 32.5 ms | 41.3 ms |
| After | 18.0 ms | 26.5 ms |

Frozen and unfrozen images differ by less than two unfrozen runs differ from each other (0.26 against 0.38 of 255).

Finished Phase 1 scene at 2560x1440, 0.75 internal scale, same machine (median of 40 frames; includes CPU gaps between submissions):

| View | Frame | Draws | Triangles |
|---|---|---|---|
| hero | 30.1 ms | 2,439 | 16.0 M |
| track | 30.8 ms | 2,199 | 15.8 M |
| macro | 24.9 ms | 1,223 | 14.2 M |
| high | 30.1 ms | 2,448 | 15.4 M |
| left | 25.7 ms | 1,633 | 15.1 M |
| right | 23.9 ms | 1,302 | 14.6 M |
| far | 26.7 ms | 1,258 | 15.9 M |

The upscaler, sharpening, anisotropy and ballast dissolve together cost about 1 ms (2.9 ms in `far`) over the previous build.

After Phase 2, with the workshop, cutting, pipes and new wagons in place:

| View | Frame | Draws | Triangles |
|---|---|---|---|
| hero | 32.4 ms | 2,793 | 17.3 M |
| track | 32.9 ms | 2,528 | 17.1 M |
| macro | 25.5 ms | 1,359 | 15.1 M |
| high | 32.4 ms | 2,805 | 16.8 M |
| left | 27.3 ms | 1,891 | 16.2 M |
| right | 24.5 ms | 1,378 | 14.8 M |
| far (camera moved 3.5 m on) | 27.7 ms | 1,348 | 16.0 M |

After Phase 3, with the new motion blur, smoothed occlusion and reflection clean-up (about 1 ms), and the runner (about 2 ms where in view):

| View | Frame | Draws | Triangles |
|---|---|---|---|
| hero | 33.5 ms | 2,797 | 17.3 M |
| track | 34.1 ms | 2,532 | 17.1 M |
| macro | 26.6 ms | 1,363 | 15.1 M |
| high | 33.8 ms | 2,809 | 16.8 M |
| left | 28.5 ms | 1,895 | 16.2 M |
| right | 25.1 ms | 1,382 | 14.8 M |
| far | 28.3 ms | 1,352 | 16.0 M |
| behind the runner (`ride:chase,6.5`) | 35.1 ms | 2,383 | 19.4 M |
| beside the runner (`ride:beside,6.6`) | 30.2 ms | 1,347 | 17.9 M |

Phase 6 started from there: views with more draws cost more, which pointed at submission first. What was done, in order of effect:

- Recorded draw lists (render bundles) per 12 m of line, one merged shadow shape for each.
- Stretches beyond 72 m drawn from one merged mesh per material; everything has its lowest detail there anyway.
- All models in one set of buffers and draws ordered by material: 9,000 buffer changes a frame instead of 17,000 to 19,000.
- Shadow settings shared by all materials instead of uploaded once for each: 330 to 470 uploads a frame instead of 680 to 870.
- Reflections skipped where a surface is too rough to show any: 22.3 to 13.6 ms of card time at 150 m, 24.8 to 17.0 ms at 560 m.
- Finer detail groups and lower levels for ballast, sleepers and moss: 10.4 M triangles per pass down to 5.4 M.
- Matrices of standing things no longer recalculated: 23 to 13 ms of script.

| View, 2560x1440 | After Phase 3 | After Phase 6 |
|---|---|---|
| hero | 33.5 ms | 17.0 ms |
| track | 34.1 ms | 17.4 ms |
| macro | 26.6 ms | 15.3 ms |
| high | 33.8 ms | 17.0 ms |
| left | 28.5 ms | 17.3 ms |
| right | 25.1 ms | 16.1 ms |
| far | 28.3 ms | 16.8 ms |

The game, live, 2560x1440 (`node tools/profile.mjs --live`):

| State | Pictures a second | Median | 95 % | Worst |
|---|---|---|---|---|
| Before merging the distance | 44 | 22.0 ms | 31.5 ms | 73.8 ms |
| Now, 25 s, seed 3 | 62 | 15.7 ms | 33.2 ms | 36.0 ms |
| Now, 60 s, seed 7 | 57 | 17.1 ms | 34.4 ms | 36.3 ms |

A lower internal resolution or 1080p did not make it faster before the last steps: the processor side sets the pace on this machine.
The target card has not been tested.

After the rebuild of the game (more trains, coins, dissolving detail levels), live, 2560x1440, seed 3:

| State | Pictures a second | Median | 95 % | Worst |
|---|---|---|---|---|
| Rebuilt | 52 | 19.0 ms | 34.0 ms | 36.5 ms |
| Light worked out only for what the first pass found in front (`once` in `src/render/pipeline.js`), lighter middle level of ballast | 60 | 16.0 ms | 33.8 ms | 60.9 ms |
| The same, 22 s each, with the light baked again: seed 3 / seed 7 | 59 / 58 | 16.5 / 16.9 ms | 33.9 / 34.3 ms | 35.8 / 36.1 ms |

## Refactoring to data-oriented design

`main` holds the original, `refactor/dod` the refactored version (2026-12-28). Same machine as above, nothing else running, versions in alternating order.

| | Original | Refactored |
|---|---|---|
| Rules of the game, per frame (Node, 21,600 frames, three rounds) | 11.6 µs | 4.8 µs |
| Memory allocated by the rules, per frame | 2.8 KB | 0.16 KB |
| Movement of one person, per frame | 19.0 µs | 15.7 µs |
| Script per frame at 200 m, seed 3 (1280x720, waiting for the card after each frame; median of 240 frames, two rounds) | 12.4 / 12.6 ms | 9.0 / 8.7 ms |
| Script per frame at 800 m, seed 5 | 11.5 / 11.1 ms | 7.5 / 7.5 ms |
| Live, 1280x720: seed 3 / seed 7 | 70.9 / 72.0 pictures a second | 76.2 / 77.2 |
| Live, 2560x1440: seed 3 (two rounds) / seed 7 | 68.0, 65.2 / 55.8 pictures a second | 68.8, 65.9 / 56.6 |

- Rules and movement were never what cost time: about 0.05 of 12 ms. What is saved per frame comes from applying the same ideas to submission
  (`src/render/submit.js`): lists of the draws that need something, one block's draws sharing one matrix, each source evaluated once per pass, the
  skyline as one block instead of over 100 moving draws.
- At 2560x1440 the live rate stays the same: the script then waits for the browser's graphics process and the card, which have the same draws to do.
- With the finer play models of 2026-12-29 (runner 93,000 triangles instead of 72,000), live, 2560x1440: seed 3 at 67.0 and 66.0 pictures a second (the code before that day, same models: 67.0, 67.0), seed 5 at 66, seed 7 at 64 and 65, seed 11 at 63.
  Going faster there takes fewer draws or cheaper pictures, not faster script.
- The result is the same game: 76 runs of the rules and three people's movement compared number by number, none different; positions of everything
  on screen in 16 moments identical apart from the merged skyline, whose pictures differ by 0.25 of 255.

## On a phone

An imitated phone of 393 x 852 points held upright (645 x 1398 pixels drawn), 2026-12-29. The numbers of the graphics card add up everything the page asks for.

| | Full game, same shape of picture | Phone version |
|---|---|---|
| Graphics memory | 1272 MB | 589 MB (492 MB where compressed textures of computers can be used) |
| Memory of the page once running | 1548 MB | 481 MB, up to 800 MB while loading |
| Triangles a frame | 5.2 to 6.0 million | 1.4 to 1.9 million |
| Download | 159 MB | 72 MB |

- Work for an RTX 3060 Ti in live play: 5.9 million cycles a frame, against 27.1 for 2560x1440 on a computer. Script takes 6.6 ms a frame on an i7-7700K.
- White specks around leaves and jagged edges came from the slimmer first pass: three keeps track of where things were a frame ago only for an output
  called `velocity`, and the sky painted its colour where movement was expected.
