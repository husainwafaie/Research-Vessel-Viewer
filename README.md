# R/V Pelagic Horizon — Interactive Research Vessel Explorer

[![CI](https://github.com/husainwafaie/Research-Vessel-Viewer/actions/workflows/ci.yml/badge.svg)](https://github.com/husainwafaie/Research-Vessel-Viewer/actions/workflows/ci.yml)

An interactive 3D explorer for a 90-metre oceanographic research vessel — explore her deck systems from the surface, then dive beneath the hull into a fully procedural underwater world: fish schools, hull caustics, god rays, bioluminescent plankton, and a dune-rippled seafloor 150 metres down.

**Live demo: [research-vessel-viewer.vercel.app](https://research-vessel-viewer.vercel.app/)**

![From the surface down through the waterline, past a fish school drifting through jellyfish, to a hydrothermal vent streaming bubbles, the ROV's lamps and silt clouds on the bottom, and a multibeam survey painting the seafloor as a contoured chart](docs/demo.webp)

| On the surface | At the waterline |
|---|---|
| ![The research vessel riding a rolling swell, with whitecaps and spray at the bow](public/og-image.jpg) | ![A half-above, half-below view: the hull's red fading under water beneath a wavy meniscus](docs/waterline.jpg) |
| **Beneath the hull** | **Looking up** |
| ![A school of fish passing the hull's silhouette against Snell's window, under refracted god rays](docs/underwater.jpg) | ![The keel silhouetted against Snell's window, its edge bulging with the swell overhead](docs/snells-window.jpg) |
| **On the seafloor** | **Very rough sea** |
| ![A boulder on rippled sand 150 m down, both laced with drifting caustic light, a fish passing overhead](docs/seafloor.jpg) | ![The vessel pitching among steep swells breaking into whitecaps](docs/rough-sea.jpg) |
| **Multibeam survey** | **ROV dive** |
| ![The sonar's acoustic fan reaching down from the keel while the seafloor below is painted as a hillshaded, contoured bathymetric chart](docs/sonar-survey.jpg) | ![The yellow ROV on its umbilical, lamps throwing beams and a warm pool of light across the sand](docs/rov-dive.jpg) |

*Real-time frames captured from the app — no pre-rendered or painted assets.*

## Highlights

- **Guided tours** — a narrated surface tour of the vessel's scientific systems, and a "Beneath the Hull" dive tour that opens with a half-above, half-below split view at the waterline, then descends the full water column with depth-aware narration
- **Physically-grounded water optics** — Snell's window seen from below, god rays bent by real refraction, Fresnel-correct ocean reflectance, and fog that is bright looking up and dark looking down
- **A living ocean** — ~200 instanced fish across three species: GPU tail undulation, countershading, and silver flank glints as they roll; schools part around the camera, and sink and tighten as the sea overhead roughens. Gardens of sea whips and sea pens sway on the dunes, blooms of jellyfish jet-swim in mid-water, a shallow hydrothermal vent streams gas and warm haze over its bacterial mat, silt billows behind the ROV, a humpback now and then crosses the view and sings as it passes, and moving through the deep water stirs up blue bioluminescent sparks — as does the ROV's thruster wash
- **A ship that rides the sea** — Gerstner swell displaced on the GPU, with the hull heaving, pitching, and rolling on the very waves you see; foam that piles up and spray that flies where the swell slams into the hull; a **sea-state slider** from glassy calm to very rough that builds or lays down the whole sea — swell, whitecaps, spray, and the ship's motion — in seconds; sky reflections on steel and glass from a captured environment map
- **Wildlife above and below** — a pod of dolphins circles the ship, porpoising in leaps that grow with the sea state and splash where they break the surface; gulls kite over the mast and albatrosses skim the swell; schools of flying fish burst out of the sea and glide across the view, skimming and relaunching on sculling tails; a brown pelican folds its wings and plunges in after them, then patters off the water and flies on; green turtles come up beside the ship to breathe; now and then a waterspout lowers out of the cloud on the horizon, kicks up a spray vortex where it meets the sea, then ropes out and lifts away, and rain squalls drift across the horizon trailing slanted curtains of rain; airliners cross far off, laying twin contrails that merge, drift downwind and fade; now and then a humpback surfaces off to the side of the view, blows twice, and dives flukes-up; and below, giant manta rays wheel round the ship, banking through their turns and somersaulting now and then, while oceanic whitetip sharks circle in the deeper water beneath them and a ten-metre whale shark cruises slowly past, remoras riding its belly; down in the twilight zone a wave of lanternfish rises out of the dark, belly lights glowing, on the migration they make every dusk; off the ship's side a sailfish, sail raised and flanks lit with hunting bars, slashes again and again through a milling ball of sardines that bursts open round it and closes behind; and on the seafloor an octopus crawls about its den, and if the camera comes too close it blanches, squirts ink and jets away, arms trailing, while beside it a colony of garden eels sways in the current and sinks into the sand, nearest first, as you come close; and hanging in the dark above them an anglerfish fishes with its glowing lure, the light catching its own needle teeth, until a small fish creeps up to it in darts and the jaws snap
- **Vessel operations** — run a **multibeam survey** from the sonar's panel and watch the acoustic fan sweep the keel line while the seafloor is painted as a contoured bathymetric chart; or **deploy the ROV** from its hangar and follow it over the side, down its umbilical to the bottom, lamps lighting the sand, and home again; meanwhile a survey drone lifts off the aft deck, mows a grid off the beam with its strobe flashing, and lands back on the rolling deck; and every couple of minutes the automatic launcher on the stern deck opens its hatch, fills a weather balloon and lets it go, the radiosonde swinging below as it climbs away downwind
- **Fully procedural** — every effect (geometry, textures, audio) is generated in code; the only binary assets are the vessel model and one water normal map
- **Procedural soundscape** — pressure rumble, surge swells, and synthesized whale calls built from WebAudio primitives, scaling with depth

## Architecture

```
src/
├── data/        Vessel systems, components, and tour definitions (pure data)
├── domain/      Types and selectors — the data layer's contract
├── store/       Zustand stores: scene (camera/selection), ui, tour, operation
├── scene/       React-three-fiber scene graph
│   ├── Camera/       OrbitControls wrapper + lerp-based transitions
│   ├── Environment/  Ocean, sky + environment map, lighting, directional fog
│   ├── Underwater/   The underwater effect stack (see below)
│   ├── Vessel/       GLTF model, material tuning, hotspots, highlighting
│   └── Tour/         Tour sequencing driver
├── ui/          DOM overlay: panels, HUD, tour controls (Tailwind)
├── hooks/       Cross-cutting behaviors (focus, shortcuts, audio binding)
└── lib/         Pure utilities: math, seeded PRNG, WebAudio engine
```

### State design: mode vs. submersion

Camera behavior and underwater *visuals* are deliberately decoupled:

- `cameraMode` (`free | focused | tour | underwater`) governs **controls and UI semantics** — orbit limits, which buttons show, who owns the camera.
- `isSubmerged` is a derived flag tracking whether the camera is **physically below the waterline** (with hysteresis to prevent flicker at the boundary). Every underwater visual gates on this.

This split means a guided tour or a focused component view below the waterline renders correctly with zero special-casing — the visuals follow the camera, not the mode. A per-frame watcher maintains both from camera Y.

### Water optics: one light field

Underwater, three systems describe the *same* physical light field, so they never disagree:

- **Directional fog** overrides three.js's shared fog shader chunks once, so every fogged material gets it: fog colour is scaled by `2^(1.6 × view-ray elevation)` — bright scattered daylight overhead, dark depths below. The world-space view direction comes from `vec4(mvPosition.xyz, 0) * viewMatrix` (the transpose is the inverse rotation), which works for instanced meshes with no extra uniforms.
- **The water-column light** is a hemisphere light whose sky/ground colours are recomputed each frame from the live fog colour with the same gain — down-welling and up-welling light — so lighting and haze darken together with depth.
- **Snell's window**: the underside of the surface is the same Gerstner swell seen from below (same grid, same shared GLSL), shaded per pixel. Light crosses water → air only while `sin θ · 1.333 < 1`; GLSL `refract()` returns the transmitted ray (zero under total internal reflection), which also places the refracted sun. Outside the ~48.6° window the surface mirrors the water column below, tinted by the same fog gradient.

### The underwater stack

Each effect is a self-contained component that mounts only while submerged:

| Effect | Technique |
|---|---|
| Fish schools | 3 draw calls (one `InstancedMesh` per species). School centres follow analytic elliptical orbits; each fish adds a persistent offset + two-sine wander. Position is a **pure function of elapsed time** — O(n), no neighbour queries, no accumulated state. Shader injection (`onBeforeCompile`) adds tail undulation, countershading by body height, and a silver glint where a rolled flank mirrors the light overhead. |
| God rays | 40 instanced beams, all **parallel to the refracted sun direction** (Snell's law bends a 50° sun to ~29° from vertical), absorbed exponentially with depth. No rays enter where the hull and its superstructure shade the surface. A depth-proportional shear sways them together; each ray's brightness is the **curvature of the swell at its entry point** (∇²h from the shared wave model): troughs are concave lenses that focus sunlight, crests spread it, so bands of rays pulse in step with the visible surface. Distance fade multiplies by fog *visibility* — blending an additive ray toward fog colour would brighten it. |
| Hull caustics | A world-space interference pattern injected into the vessel's PBR materials (`onBeforeCompile` → `totalEmissiveRadiance`), masked by waterline height and surface orientation. |
| Seafloor | A displaced plane whose height field is defined **once** in `seafloorHeight.ts` as matching GLSL + JS implementations: the GPU displaces vertices while the CPU seats 140 instanced rocks on the exact same surface. A unit test guards the parity. Sand and rocks share one light (`seafloorLight.ts`): refracted sun reddened by the water column plus an animated, noise-warped Voronoi caustic web, gathered into bands by the **Gerstner curvature where that light entered the surface** — the same signal as the god rays, so the sea-state slider reaches the bottom. The web fades to its mean brightness where cells shrink below a few pixels rather than shimmering. |
| Operations | A multibeam survey and an ROV dive, each a **pure function of seconds since start** (`sonarSurvey.ts`, `rovDive.ts`) so every part — floor paint, acoustic fan, vehicle, umbilical, lamps, readout — agrees frame-exactly and captured clips repeat. The survey's swath is coloured from the analytic terrain height (hillshade, a contour per metre) in the floor's own shader; the ROV's lamps add a spot term to the shared seafloor light, since custom-lit sand would ignore a three.js spotlight and adding lights at runtime would recompile every lit material. The camera follows the ROV by easing the orbit target onto it and moving the camera by the same step, so orbit and zoom keep working mid-dive. Tests pin the timelines: continuity at 60 fps, hull and dune clearance, lamps only under water. |
| Coral garden | ~500 sea whips and sea pens seeded in patches where the views go, one `InstancedMesh` per species, lit by the shared seafloor light (a common fragment patch with the rocks). They bend in world space after the instance transform — rooted at the base, dipping at the tip to keep their length — in a bottom current, a slow tide, per-stalk flutter, and the swell's **real share at 150 m**: orbital motion decays as e^(−k·depth), which leaves even the long swell at a few percent, so rough seas barely stir the garden (tested). |
| Whale | A lathed, countershaded humpback with long pale pectoral fins; the vertex shader fluke-strokes it with a vertical travelling wave. Passes are planned from the camera's view (`whalePass.ts`, pure and tested): a level line at a visible closest approach, long enough that the exp² water fog brings the animal in and takes it away instead of popping. It sings mid-pass through the soundscape's own call voice, less muffled the closer it swims. |
| Stirred bioluminescence | Dinoflagellates flash when the water is sheared: camera motion faster than orbit damping or the buoyancy sway spawns sparks ahead of the view, and the ROV's thrusters leave a glowing wash. One fixed 700-slot pool with fractional per-emitter quotas (no allocation, frame-rate independent), a fast-rise/slow-decay flash curve, depth-gated below the sunlit layer. |
| Jellyfish | One `InstancedMesh` for every bell, tentacle and oral arm. Jet-swimming from a pure timeline (`jellySwim.ts`): the bell snaps shut and shoves the jelly up, then reopens and sinks — the zero-mean stroke velocity integrated in closed form, so each holds its depth. The vertex shader squeezes the rim and drags the tentacles behind the stroke; shading is additive and edge-bright (faint face-on, bright at grazing angles) with a stroke-flared rim glow at depth. |
| Fish and the weather | Wave-driven flow falls off as e^(−k·depth); in seas rougher than moderate, each school's band sinks until its top is back where that flow is no stronger than a moderate sea's at the silversides' ceiling, and schools pack tighter (`fishSeaResponse.ts`, tested). It follows the eased sea amplitude, so schools drift down as a storm builds. |
| Silt | The ROV's thruster wash scours the bed when it flies low, and the camera skimming the dunes lifts puffs ahead of the view. A fixed pool shared with the spark pool's fractional-quota emitter logic; puffs spread, ride the bottom current and settle, never through the bed (tested). Lit by the sun's average, not the caustic web — veiling the sand's caustics is what makes a cloud read — and the ROV's lamps scatter straight back off them. |
| Hydrothermal vent | A shallow-water vent (a black smoker would be out of place at 150 m): a crusted mound with chimneys, gas streams rising at a bubble's terminal speed, and a warm plume after Morton, Taylor & Turner — rise speed ∝ height^(−1/3), integrated in closed form and checked against it by test, width growing linearly, bent by the bottom current. The bacterial mat is a decal in the sand's own shader: a mesh laid on the terrain was buried in places by the floor's coarse facets. |
| Plankton / marine snow / bubbles | CPU-mutated point clouds with camera-relative respawn; bioluminescent drifters pulse past the bloom threshold. |
| Camera drift | Buoyancy sway applied around OrbitControls via a two-phase frame loop (remove offset before the controls update, re-apply after) so it never leaks into orbit state. |
| Ambience | WebAudio graph from noise buffers and oscillators — no audio files. Whale calls use three inharmonic partials with a scoop-then-fall pitch contour. |

### On the surface

| Effect | Technique |
|---|---|
| Ocean | three's example `Water` shader, patched before compile to physical values: Fresnel F0 0.3 → 0.02 (water's real reflectance) and the Lambertian sun term removed — together they turned the sea into a milky mirror. Distant water fades into horizon haze. |
| Gerstner waves | Four trochoidal waves (a long swell plus wind waves) with deep-water dispersion `ω = √(g·k)` and total steepness kept under the fold-over limit. Defined **once** in `oceanWaves.ts` as generated GLSL + a JS mirror. The vertex shader displaces a radial grid (dense near the ship, geometric rings out to the horizon, ~46k vertices) and feeds the wave normals into the shading so swells catch the light. **Whitecaps** form where the crests pinch: the Jacobian of the horizontal displacement, evaluated per fragment at the rest position, falls below a threshold calibrated by test to a moderate sea's ~2% of the surface, then broken into lacy foam by noise. **Sea state** scales heights at runtime (module state on the JS side, two uniforms on the GPU), eased over seconds so the vessel never snaps; the horizontal chop follows only up to Σ q·k·a = 0.95, so a rough sea gets taller waves with crests pinched to the edge — whitecaps spread on their own — rather than a surface that folds through itself (tested at the roughest setting). |
| Vessel motion | The hull samples the JS wave mirror at 32 points across its waterplane and least-squares fits a plane: offset → heave, slopes → pitch and roll. Averaging over a 60 m hull filters out short chop the way a real ship does, and sharing the shader's clock keeps hull and water in phase. Tests check bounds, smoothness, and that the tilt signs match three.js rotations. Hotspots ride along. |
| Waterline split view | Modelled as a dome port: a pixel is under water where its ray leaves the dome below the local wave plane, so the meniscus rises, falls, and tilts as swells pass. One shared GLSL test drives two consumers — the ocean **discards** itself below the meniscus, and a post effect (its own convolution pass, reading scene depth) refracts, blurs, absorbs red, and fogs that region in the dive's palette. The camera rides most of each swell (CameraDrift's remove-before-controls, re-add-after trick keeps the bob out of orbit state); the rest washes over the dome. Both consumers compute the lens at draw time from the camera actually rendered, so a late camera offset can't open a seam along the meniscus. |
| Waterline foam | A superellipse approximation of the hull's waterplane drives a noise-broken foam band, distance-normalised per axis so it keeps an even width around bow and stern. Where the sea stands above the heaving hull's waterline the band widens and thickens, so foam piles up on whichever side the swell hits. |
| Hull spray | 56 emitters ring the waterplane, each measuring how fast the sea climbs the plating relative to the moving hull. Hard slams launch droplets ballistically from a fixed 700-slot ring-buffer pool (no per-frame allocation); they die as they fall back under the waves. |
| Dolphins | A pod on a loop round the ship, parametrised by arc length so it swims at constant speed. Each animal porpoises: a ballistic leap at exit speed √(2gh), and between leaps a cubic Hermite dive that matches the last landing speed and the next exit speed, so height **and** climb rate are continuous through every surface crossing (`dolphinSwim.ts`, tested). Leap heights vary per leap and scale with the sea state. One InstancedMesh with per-instance fluke-stroke phase and strength (tail still in the air); splashes share the hull spray's pool. |
| Seabirds | Gulls circle above the mast on wandering orbits, banked into the turn at the level-turn angle atan(v²/rg) (a test checks the up vector leans toward the centre of the turn), flapping in bursts between glides. Albatrosses fly a dynamic-soaring cycle on a wide loop, swooping down to skim the live swell. Wings are spanwise strips bent in the vertex shader, the outer wing lagging the inner. |
| Flying fish | Bursts are planned from the camera onto sea that is actually in frame: a ray a little below the view's centre, cast from the camera's pitch and height, finds the launch patch, and the school flies across the view so the glides show side-on. Each fish runs rise → glide → (taxi → glide)… → dive; the glides are flat-topped arcs, and the run-up and dive are cubic Hermites that meet each glide's climb rate at the surface without breaking it themselves. Paths that would cross the hull are turned round or dropped (`flyingFishFlight.ts`, tested). Fins fold back in the water and open to glide in the vertex shader. |
| Manta rays | Each manta circles on its own tilted ellipse in mid-water, banked from the turn rate as a coordinated turn, tan φ = v·ω/g, softened (a test checks the wing's lift leans toward the ship). Every 45 s one somersaults: progress round the path pauses while it pitches through an eased vertical circle and comes out where it went in, so position is continuous through the loop (`mantaSwim.ts`, tested). The disc is a parametric span × chord grid, so the flap — a wave running out along each wing — has interior vertices to bend. |
| Pelican | Planned like the flying fish onto sea in frame, along a line that a test keeps clear of the ship from every view. Approach → plunge → under → float → takeoff → climb: the plunge is a true free fall from 14 m (hitting at √(2gh) ≈ 60 km/h) with the wings folding back and a half-roll on the way down; the climb is a Hermite that leaves the takeoff run at its own climb rate. The seabird model gained a per-instance wing fold for it (`pelicanDive.ts`, tested). |
| Sharks and turtles | Whitetips circle on loops whose centres drift round the ship, so the pattern never repeats; heading and bank come from the analytic velocity and acceleration, and the tail sweeps side to side, as fish swim, not up and down like the cetaceans (`sharkSwim.ts`). Turtles cruise a few metres down and rise once a cycle, smoothstep depth changes, to hold head and shell crown above the swell for a few breaths; tests check they break the surface, stay staggered, and never surface together (`turtleSwim.ts`). |
| Octopus | The arms are tubes posed on the GPU, blended between a crawling spread and a streamlined jet by one uniform; the skin shader draws mottling and suckers and blanches on a scare. Crawling is a slow wander round a home den; if the camera comes within 7 m it plans a jet away from the camera, pulled back toward home and kept inside its range, and lays a drifting ink cloud from a ring-buffered point pool (`octopusLife.ts`, tested). |
| Survey drone | A quadcopter takes off from the aft deck, flies a four-leg lawnmower survey off one beam (alternating sides each mission), and lands back on the deck. Smoothstep segments, and a weight that blends from riding the ship (pitch, roll, heave) to world-fixed flight, so lift-off and touchdown follow the moving deck; tilt comes from the acceleration (`droneMission.ts`, tested). |
| Garden eels | Each eel is a tube posed on the GPU along a curve that rises upright and hooks over into the current; one per-instance value runs it from fully out to hidden, shortening it from the burrow up. Each has its own shyness radius and wait, so the colony empties in a ragged wave ahead of the camera and refills one by one; lit by the same caustic sunlight as the sand (`eelColony.ts`, tested). |
| Waterspout | Planned off to one side of the view, a few hundred metres out. A minute-long life: the funnel lowers from the cloud base, a spray vortex starts only once it is most of the way down, it creeps across the sea leaning as its foot drags, then ropes out (thins first, then lifts). Funnel, cloud patch and spray are all posed in shaders from a few uniforms (`spoutLife.ts`, tested). |
| Bait ball and sailfish | Sardines mill round the ball's axis on tilted rings, all one way. The sailfish swims a figure-eight centred on the ball on a warped clock, so it charges through the middle at ~7 m/s and idles round the loop ends, the loop turning so each charge comes from a new side; banking comes from its sideways acceleration. Sardines near it, or near where it was a moment ago, shove clear, so a hole opens along its track and closes behind (`baitBallSchool.ts`, tested). |
| Weather balloon | Hatch, fill, release, all riding the ship until let go, then world-fixed from that point. The ascent eases up to 5 m/s; the drift integrates a wind that is sheltered at deck level and strengthens with height; the line pays out only as fast as the balloon climbs, and the sonde swings on it like a damped pendulum (`balloonLaunch.ts`, tested). |
| Anglerfish | Each hunt is seeded by its number: the prey comes in from the far side in darts, each closing most of the gap with less wander as it nears the light, lingers, then the strike gapes in 80 ms and the prey is drawn into the mouth. The body shader adds the lure's own light, falling off with distance, so the face is lit by its bait (`anglerHunt.ts`, tested). |
| Contrails | Each point of the trail is where the aircraft was `age` seconds ago, plus wind drift and a slow sink; two engine trails spread and merge. The strip is shaped entirely in the vertex shader from the flight's uniforms (the same formulas as the tested `airlinerPass.ts`), turned edge-on to the camera, and breaks into puffs as it ages. |
| Surfacing whale | Planned from the camera: 90–170 m out and 15–28° off the view direction, so it surfaces in open water beside the ship rather than behind it, side-on. It rises until its back breaks, blows twice at the top of each roll — a bushy column of mist drifting downwind — then noses over with depth lagging pitch so the flukes swing clear (tests check the back, blowhole and flukes against the surface). |
| Whale shark | Cruises a slow loop round the ship's midsection whose axes turn a full circle every ~26 minutes, so it keeps arriving from new directions; heading, pitch and bank come from the path's own velocity and acceleration (`whaleSharkSwim.ts`, tested clear of the hull, the floor and the bait ball). The spot-and-stripe checkerboard is drawn in the fragment shader from the undeformed object-space position, sharp at any distance, and faded off the blunt front face, where the around-body coordinate pinches into a sunburst. Remoras ride its belly. |
| Diel migration | When the camera settles in the twilight zone, 320 lanternfish rise in a loose column ahead of it, each on its own delay, radius and climb rate, spiralling up head-first and fading as they reach the lit water (`lanternfishRise.ts`, tested). Photophores are emissive dots that clear the bloom threshold; past ~10 m, where single dots fall below a pixel, the belly band takes their light, so a distant wave still reads as a rising shimmer. |
| Rain squall | Planned off to one side of the view about a kilometre out, drifting across the line of sight. The cloud builds before any rain falls, the curtain lowers out of its base and trails downwind, then the rain lifts before the cloud fades (`squallLife.ts`, tested). Cloud and curtain are upright billboards drawn from noise; their colours sit well below the hazy sky in linear terms, or after tone mapping they would match it and vanish. |
| Sky and reflections | The Preetham sky is scaled into display range (it outputs ~10× too bright for a high sun), then captured once into a cube map that lights the ship's PBR materials. Unmounted underwater. |

### Bugs worth knowing about

A few of the most instructive fixes, found by verifying every change visually:

- **Tone mapping never ran.** `@react-three/postprocessing` sets the renderer to `NoToneMapping` while its composer is mounted, so the Canvas's ACES setting was silently ignored and HDR values clipped to white. Fixed with an explicit `ToneMapping` pass, last in the chain.
- **The underwater "blue" was an accident.** The real fog was near-black; the blue came from an *unfogged* surface plane. Fogging it correctly turned the scene black — which is why the directional fog and water-column light exist.
- **~500 WebGL errors per page load** traced to `postprocessing` cloning a depth texture: in modern three.js, clones share the GPU texture, so the depth blit read and wrote the same image. Fixed upstream in 6.39.6.
- **Dive Tour stops stuck at the surface.** The surface orbit clamp held below-target camera poses above the waterline, so transitions never settled. Orbit limits now consider where the camera is *heading*.
- **One NaN blacked out the whole frame.** The ROV's lamp beams faded with `pow(1.0 - t, 2.2)`; interpolation nudged `t` a hair past 1 at the far rim, and `pow` of a negative base is NaN. Bloom's blur pyramid then smeared that handful of pixels across every mip until the entire frame read exactly zero. Clamping the base fixed it — and every frame grabbed by the capture tooling being exactly `(0, 0, 0)` is what pointed there.

### Performance

- A **performance overlay** (header `FPS` button, or `?stats` in the URL — handy on a phone) shows fps, mean and worst frame time, CPU time per frame, whole-frame draw calls and triangles (reflection, shadow, and post passes included — three's per-render counter reset is suspended while it probes), and the render resolution. It mounts its probe only while open
- **Measured, not guessed**: before/after comparisons run production builds side by side through the scripted underwater tour, reading GPU time per frame from WebGL timer queries (`EXT_disjoint_timer_query_webgl2`), per `render` call to cost each pass, and per feature by hiding its objects. On an Intel UHD integrated GPU at a 1600×900 drawing buffer, the latest pass halved GPU time per frame across the tour, while adding the coral garden, jellyfish, silt and vent (about 2 ms of it): 55 → 28 ms at the surface (18 → 36 fps) and 43 → 25 ms underwater on average (23 → 41 fps)
- **Fog cutoff**: under FogExp2, past 0.2 % visibility the lit colour contributes less than one 8-bit step, so the seafloor draws plain fog there and skips its five terrain evaluations, noise and caustics. Most of the floor towards the horizon is past that line: about 5 ms per frame saved at the seafloor stop
- **Post-processing only runs what shows**: an idle effect still costs its passes, so depth of field mounts only in focused views (at zero bokeh it still rendered its circle-of-confusion, mask and bokeh passes every frame) and the water warp only underwater (it needs a full-screen pass of its own, which at zero strength just copied). The warp runs after tone mapping, since a pure displacement reads the same either side of it, which lets tone mapping merge into the bloom pass. Above water, bloom, vignette and tone mapping are now one pass straight to the screen. The chain remounts whole when its set changes, because R3F appends a late-mounted effect after tone mapping. Together: 49 → 27 ms per frame at the surface
- **4× MSAA** instead of postprocessing's default 8×: edges compare the same at these pixel ratios, for ~20% less scene-render time
- Instancing keeps fish, rocks, and god rays at 5 draw calls total, the coral garden (~500 plants) at 2, the jellyfish at 1, and the dolphin pod, each seabird species, the flying fish, the pelican, the mantas, the sharks, the turtles, the octopus, the garden eels, the bait ball and the sailfish at 1 apiece, and both contrails at 1; schools beyond fog visibility skip their matrix updates entirely
- An **HQ/LQ toggle** (persisted; touch devices start on LQ) trades detail for frame rate on weaker hardware: pixel ratio capped at 1.5× (~44% fewer pixels than 2× on a phone), ocean grid at 40% of the vertices (still ≥ 4 samples per shortest wave), halved particles and spray, half the coral, jellies, silt and vent plume, coarser seafloor, and whitecaps drawn to 500 m instead of 1.5 km. Quality changes apply live — the ocean swaps only its geometry and a uniform, so its shader and reflection are never rebuilt
- Effects that are usually idle cost nothing: the waterline lens's full-screen pass is disabled unless the camera is at the surface, and whitecap shading is skipped past its fade distance
- **Noise only where it shows**: the ocean's waterline foam and whitecap noise are scaled by masks that are zero away from the hull and off the pinching crests, so the shader checks the mask first instead of computing five octaves of noise to multiply by zero. Output is identical; the default surface view drops from 23.4 to 20.3 ms per frame (43 → 49 fps)
- Vendor code splits into cache-stable chunks (`three`, React, R3F, postprocessing) so app deploys don't invalidate the heavy dependencies

## Development

```bash
npm install
npm run dev        # Vite dev server
npm test           # Vitest — 354 tests: stores, shader contracts, physics helpers
npm run lint       # ESLint (flat config)
npm run typecheck  # tsc --noEmit (strict)
npm run build      # production build (typecheck + Vite)
```

CI runs lint, typecheck, tests, and build on every push ([workflow](.github/workflows/ci.yml)).

### Re-recording the README media

The stills and clip above are captured frame-exactly from the dev app with [`scripts/capture`](scripts/capture): `browser.js` takes over `requestAnimationFrame` and `performance.now` so virtual time advances exactly 1/fps per frame however slowly frames are saved, `server.mjs` writes them to disk, and `assemble.py` (Pillow) crops the stills and builds the looping WebP. With `npm run dev` and `node scripts/capture/server.mjs <outDir>` running:

```js
const cap = await import('/scripts/capture/browser.js');
const { useSceneStore } = await import('/src/store/scene.store.ts');
await cap.freeze();
useSceneStore.getState().flyCamera({ position: [52, 10, 50], target: [0, 3, -2] });
await cap.settle(6);
await cap.save('hero.png', cap.grab());
cap.thaw();
```

### Testing philosophy

The suite targets the logic where regressions would be invisible until runtime: the GLSL/JS parity contracts (terrain and waves), wave physics (dispersion, the steepness limit, curvature against finite differences, whitecap coverage and no folding — at every sea state, from no whitecaps when calm to several times the moderate share when rough), the frame-statistics windowing behind the performance overlay, the waterline lens geometry, the fog-chunk override's contract with three's shader library, Snell refraction (including total internal reflection), wave-riding motion (bounds, smoothness, tilt direction), store state machines (dive transitions, tour sequencing), the seeded PRNG that makes scene layout deterministic, and the fish geometry's conventions — the head must sit at +Z because `lookAt` aims +Z, and the tail must be forked.

## Credits

Vessel model: [RCRV](https://skfb.ly/6tpP9) by [Alan Dennis](https://sketchfab.com/alan.dennis), licensed [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) — see [CREDITS.md](CREDITS.md). Everything else — terrain, fish, caustics, light, audio — is procedural.
