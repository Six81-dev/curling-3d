# Grand Slam Curling 3D

Olympic-broadcast 3D curling championship game built with **Three.js WebGL2 PBR** rendering and **Nano Banana (`generate_image`)** textures.

## Features

- **AAA 3D Arena & Nano Banana PBR / Sprite Pipeline**: 4-layer ice stack (painted WCF sheet + embedded tournament crest, real-time planar `Reflector` reflections, clearcoated pebbled ice with normal/roughness maps, dynamic sweeping glaze trails), high-poly Scottish Ailsa Craig granite stones with gooseneck handles and hog-line sensor LEDs, and **11 Nano Banana transparent alpha-keyed sprites** (photorealistic Team Red & Gold Skips, lunging Deliverers, dual scrubbing Sweepers, 2-tier cheering crowd cutouts behind the glass, sideline TV camera crews, curling officials, and frost crystal VFX), plus volumetric floodlights and a live 4-sided 3D Jumbotron.
- **240 Hz Curling Physics & Official WCF Rules**: Velocity-weakening Stribeck ice friction, CW/CCW lateral curl, directional sweeping (extended carry + line hold + glaze heat), elastic granite collisions, Hog-Line violations, **5-Rock Free Guard Zone** enforcement, end scoring, Hammer handoff, and Extra Ends.
- **Game Modes & Tactical AI**: **VS AI** (Club / Pro / Olympic difficulty with rollout evaluation & dynamic AI sweeping), **2P Local Pass & Play**, and **Practice Lab** (Open Draw, Around Guard, Takeout, Double Takeout, Freeze).
- **Procedural Web Audio**: Continuous granite-on-pebble slide rumble, rhythmic broom scrubbing, collision cracks with arena hall reverb, and crowd reactions.

## Quick Start (PC)

Requires Node.js `>= 20.19` (or `>= 22`).

```bash
git clone https://github.com/Six81-dev/curling-3d.git
cd curling-3d
npm install
npm run dev
```

Then open the local URL printed by Vite in your browser (hardware WebGL enables full **Ultra** graphics with real-time planar ice reflections and bloom).

## Controls

| Action | Input |
| :--- | :--- |
| **Aim lateral line** | Drag horizontally on ice, or `A` / `D` (`←` / `→`) + `Shift` for precision |
| **Select weight target** | `W` / `S` (`↑` / `↓`) or click weight ticks (`GRD` · `DRAW` · `HACK` · `TAKE` · `PEEL`) |
| **Toggle curl turn** | `Q` (In-Turn ↻) · `E` (Out-Turn ↺) |
| **Deliver stone** | Hold `Space` or **HOLD TO THROW**, release to slide |
| **Sweep** | Hold `Space` or Left-Click/Drag after hog line (`A` / `D` for curl/line bias) |
| **House Scout Cam** | `H`, `Tab`, or click the top-right House Minimap (click ice to set Skip broom) |
| **Cycle Cameras / Speed** | `V` (Follow / Side / Broadcast) · `F` (`2×` fast-forward) |
| **Mute / Settings** | `M` (mute audio) · `Esc` (Graphics Quality, Sightline Guide, Volume) |

## Scripts

- `npm run dev` — Start Vite dev server on port `5173`
- `npm test` — Run Vitest physics & WCF rules unit tests
- `npm run build` — Typecheck (`tsc --noEmit`) and build production bundle to `dist/`
- `npm run preview` — Preview production build locally
