# Build-a-Planet

**Hold a tiny living world in your hands.** Sculpt a clay planet in your browser and watch wind, rain, rivers, forests, fires and animals respond.

**[Play it here](https://bilalkhan1071.github.io/build-a-planet/)** (free, no sign-up)

![Raising land, dropping sheep, elephants and Grog the kiln golem, then a meteor, a volcano, a ring of smashed rock, and night](docs/planet.gif)

## Things to try

- **Raise mountains** near a green coast and open the Rain view. The far side dries into a desert.
- **Carve a bowl and pour water** to make a lake.
- **Heat a forest.** Big fires throw embers into the next one. Water puts them out.
- **Grow a volcano** in the sea, or **drop a meteor**.
- **Smash chunks off.** Enough of them settle into a ring.
- **Drop in animals.** Foxes chase sheep, penguins like it cold, and Grog the kiln golem breaks everything.
- **Turn the dials:** sea level, sun, tilt, spin and time.
- **Tap any place** to ask why it is the way it is.
- **Switch to night.**

![The same planet at night, with auroras and glowing cracks](docs/night.png)

## How the climate works

Sunlight sets the temperature from latitude and tilt. Spin splits the air into wind belts, and mountains bend them. Wind picks up water from the sea and drops it where air rises, so the far side of a range stays dry. Rain runs downhill into rivers, and rivers wear the land down when time is running. Warmth and rain decide what grows.

The explanations you get by tapping are built from those same numbers.

### What is simplified

- Climate is a yearly average: no seasons, moving storms or ocean currents.
- Wind does not react to temperature, and every kind of land gives back the same moisture.
- Lakes are solved directly instead of simulating flowing water.
- Rocks that reach orbit are gently steered into a ring. Real rings form over countless collisions.
- Day and night, clouds, lightning and auroras are for looks and do not change the climate.

## How it is built

TypeScript, Vite, Three.js and hand-written shaders. There is no backend, and all sound is synthesized.

- `src/sim`: the simulation. It runs in a Web Worker and knows nothing about graphics. It uses a cube-sphere grid, which has no pinched cells at the poles, and only arithmetic that gives the same result in every browser. The same seed and edits always make the same terrain.
- `src/render`: meshes, textures, animals and orbiting rocks.
- `src/skins/kiln`: the clay-and-glaze look, kept separate so other looks can be added.
- `src/ui` and `src/audio`: tools, dials, input and sound.

## Run it yourself

Needs Node 22.13 or newer.

```sh
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm test` | Simulation tests |
| `npm run lint` | Code checks |
| `npm run check` | Behavior checks in your installed Chrome |
| `npm run perf` | Frame timing |

## Speed

About 60 frames per second while sculpting at 1440x900 on an Apple M1 Pro. Quality steps down by itself on slower machines. Phone speed has not been measured yet.

## Keyboard

`1`-`9` tools, `A` animals, `S` spin, `[` `]` finger size, arrows turn the planet, `Space` uses the tool, `Enter` explains, `Z` undo, `Shift+Z` redo, `V` views, `B` before, `N` night, `M` mute, `0` resets the view.

## Credits

Fonts: [Darumadrop One](https://fonts.google.com/specimen/Darumadrop+One) and [Zen Maru Gothic](https://fonts.google.com/specimen/Zen+Maru+Gothic), under the SIL Open Font License (see `public/fonts`). 3D by [Three.js](https://threejs.org), under the MIT License.
