<div align="center">

# 🌀 FractalVoyage

### Fly through infinity. In your browser. Right now.

**[▶ Launch Live Demo](https://fractalvoyage.vercel.app)**

<br/>

*Real-time ray-marched 3D Mandelbulb fractal explorer — GPU-rendered, free-flying, infinite detail.*

---

![Next.js](https://img.shields.io/badge/Next.js_14-black?style=flat-square&logo=next.js)
![WebGL2](https://img.shields.io/badge/WebGL2-GLSL-red?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue?style=flat-square&logo=typescript)
![Three.js](https://img.shields.io/badge/Three.js-shader-white?style=flat-square&logo=three.js)
![Vercel](https://img.shields.io/badge/Deployed-Vercel-black?style=flat-square&logo=vercel)

</div>

---

## What is this?

The Mandelbulb is a 3D fractal — a mathematical object with infinite, self-similar detail at every scale. No two zooms look the same. No texture maps, no 3D models, no pre-baked assets. Every pixel is computed from a single equation, live, on your GPU, at 60 frames per second.

FractalVoyage drops you inside it with a free-flying camera so you can explore it like a world.

This is the **demoscene tradition** of graphics programming: making something visually extraordinary from pure mathematics and a fragment shader.

---

## Features

- **True real-time ray marching** — every frame is rendered from scratch via sphere tracing against a signed distance function. No rasterization, no meshes, just math.
- **Infinite detail** — zoom in forever. The fractal has structure at every scale because it's defined by an equation, not geometry.
- **Free-fly camera** — WASD + mouse-look with smooth acceleration. Speed automatically adapts so you're always in control: crawls near fine detail, sprints through open space.
- **Physically-grounded lighting** — Blinn-Phong shading, ambient occlusion that darkens every crevice, and soft shadows from a secondary march toward the light source.
- **Deep-space colour palette** — a deliberate cosine-mapped gradient from deep navy/indigo through electric blue to cyan and near-white, driven by orbit-trap mathematics for per-surface richness.
- **Adaptive resolution** — dynamically scales the render resolution up and down to hold 60fps on whatever hardware you're on. Smooth on laptops, crisp on desktops.
- **Live parameter control** — adjust Mandelbulb power (shape), detail level, and colour shift in real time from the HUD.

---

## Controls

| Input | Action |
|---|---|
| **Click** | Capture mouse — enter fly mode |
| **W A S D** / Arrow keys | Fly forward, back, strafe |
| **Mouse** | Look around |
| **E** / Space | Fly up |
| **Q** / Shift | Fly down |
| **Esc** | Release mouse |

> Speed is automatic. The camera reads the fractal's distance field each frame and scales your velocity to match — so you can't accidentally fly through the surface, and you don't have to fiddle with a speed slider.

---

## Quick Start

```bash
git clone https://github.com/Eddiegah/FractalVoyage.git
cd FractalVoyage
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), click the canvas, and fly.

**Requires Node 20+. No backend. No API keys. Runs entirely client-side.**

---

## How it actually works

> *This section is for people who want to understand the rendering pipeline — not just that it works, but why it looks the way it does.*

### The core idea: ray marching

A traditional 3D renderer draws triangles. Ray marching doesn't. Instead, for every pixel on screen, we fire a ray from the camera into the scene and ask: *how far is the nearest surface?*

We answer that question with a **Distance Estimator (DE)** — a function that, given any point in 3D space, returns the distance to the nearest part of the fractal. Then we step the ray forward by exactly that distance (the largest safe step we can take without overshooting the surface), and repeat. This is **sphere tracing**.

```
march forward by DE(current position)
↓
if distance < threshold → hit the surface
if distance > max_dist  → missed, draw background
otherwise               → keep marching
```

It's enormously efficient because each step covers as much ground as mathematically possible without risking a miss.

---

### The Mandelbulb distance estimator

The Mandelbulb is the 3D generalisation of the Mandelbrot set, using spherical coordinates to extend the complex iteration into three dimensions (White & Nylander, 2009):

```
z_{n+1} = z_n^N + c     (c = p, the point being tested)
```

In spherical form, raising z to the power N becomes:

```
r     = |z_n|
θ     = N · acos(z/r)      ← polar angle, scaled
φ     = N · atan2(y, x)    ← azimuthal angle, scaled
z^N   = r^N · (sin θ cos φ,  sin θ sin φ,  cos θ)
```

A point escapes (is outside the set) if `|z_n| > 2`. The **distance estimate** that makes sphere tracing possible (Hart 1994):

```
DE(p) = 0.5 · |z| · log|z| / |dz|
```

where `dz` is the running derivative, accumulated each iteration via the chain rule:

```
dr_{n+1} = N · r^(N-1) · dr_n + 1
```

This gives us the approximate radius of the largest sphere centred at `p` that doesn't overlap the fractal — exactly what sphere tracing needs.

---

### Surface normals

Once a ray hits the surface, we need to know which direction the surface is facing to compute lighting. We estimate the normal by sampling the DE at four nearby points (Quilez's tetrahedral trick — 4 samples instead of 6, same accuracy):

```glsl
vec2 k = vec2(1.0, -1.0);
normal = normalize(
    k.xyy * DE(p + k.xyy * eps) +
    k.yyx * DE(p + k.yyx * eps) +
    k.yxy * DE(p + k.yxy * eps) +
    k.xxx * DE(p + k.xxx * eps)
);
```

The offset `eps` scales with camera distance — preserving fine detail up close without floating-point noise at range.

---

### Lighting

**Blinn-Phong** with two lights (warm key, cool fill) plus two effects that define the look:

**Ambient Occlusion** — step along the surface normal 5 times at increasing distances. Enclosed crevices return small DE values, accumulating darkness. This is why ray-marched fractals look so three-dimensional: every fold and gap self-shadows in a physically plausible way, for almost no cost.

**Soft Shadows** — march a secondary ray toward the light. At each step, `8 · DE(p) / t` gives a penumbra factor. Rays passing close to an occluder darken smoothly, producing soft shadow edges from a single ray per pixel.

---

### Colour

A cosine palette maps a single float to colour:

```glsl
colour = a + b · cos(2π · (c · t + d))
```

The input `t` is a mix of **orbit-trap distance** (the minimum `|z|` seen during iteration — captures intrinsic surface structure) and **step count** (how hard the ray worked to reach the surface). The result: colour that reflects the actual mathematical topology of the fractal, not arbitrary UV mapping.

Palette parameters were chosen deliberately for the deep-space aesthetic: `a = (0.08, 0.05, 0.20)` for a dark indigo base, swinging through electric blue to cyan/white highlights.

---

## Architecture

```
fractalvoyage/
├── app/
│   ├── layout.tsx           Root layout, metadata
│   └── page.tsx             State, intro splash, dynamic import
├── components/
│   ├── FractalCanvas.tsx    WebGL renderer, animation loop, adaptive res
│   └── ControlPanel.tsx     Floating HUD — sliders, FPS, key hints
├── shaders/
│   ├── fragmentShader.ts    The whole show: SDF · ray march · normals · lighting
│   └── vertexShader.ts      Passthrough — full-screen quad
├── lib/
│   ├── cameraControls.ts    Free-fly camera, pointer lock, SDF speed scaling
│   └── mandelbulbSDF.ts     CPU-side DE for camera velocity (8 iter, fast)
└── README.md
```

**No `.glsl` loader needed** — shaders live as TypeScript template literals. Zero webpack config. Install `glsl-literal` in VS Code for syntax highlighting inside the template strings.

**Three.js is used minimally** — just the WebGL renderer, a `ShaderMaterial`, and a `PlaneGeometry(2,2)` for the full-screen quad. There is no Three.js scene. All geometry, lighting, and colour happens in the fragment shader. This is the standard demoscene approach.

---

## Performance notes

| Situation | Behaviour |
|---|---|
| Frame time > 22ms | Render resolution steps down 5% |
| Frame time < 11ms | Render resolution steps up 2.5% |
| Mobile detected | Starts at 50% resolution |
| Min resolution | 30% of native |

Soft shadows are the most expensive single feature (~2× DE evaluations per shaded pixel). To disable them, replace the `calcSoftShadow()` call in the shader with a constant `1.0`. You lose contact shadow darkening in tight crevices; you gain ~30% frame time back.

---

## Compatibility

Works in any browser with WebGL2 support — Chrome, Firefox, Edge, Safari 15+. On Windows, Chrome has the most consistent WebGL driver integration. If you see a black screen, check the browser console for GLSL compilation errors and make sure your GPU drivers are up to date.

---

## Deploy your own

```bash
npm run build     # verify the build passes locally first
vercel --prod     # deploy to Vercel
```

The project is pure static output — no server, no edge functions, no environment variables. It deploys in under a minute.

---

## References

- Hart, J.C. (1996) — *Sphere Tracing: A Geometric Method for the Antialiased Ray Tracing of Implicit Surfaces*
- White, D. & Nylander, P. (2009) — The Mandelbulb: [skytopia.com](http://www.skytopia.com/project/fractal/mandelbulb.html)
- Quilez, I. — Distance estimators, lighting, cosine palettes: [iquilezles.org](https://iquilezles.org/articles/)
- Quilez, I. — Live shader experiments: [shadertoy.com/user/iq](https://www.shadertoy.com/user/iq)

---

<div align="center">

Built with WebGL2 · GLSL · Next.js · Three.js · TypeScript

**[▶ fractalvoyage.vercel.app](https://fractalvoyage.vercel.app)**

</div>
