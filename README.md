# FractalVoyage

Real-time, GPU-rendered 3D Mandelbulb fractal explorer running entirely in the browser via WebGL2 / GLSL ray marching. Fly through infinite, never-repeating mathematical detail at interactive frame rates.

---

## Quick Start

```bash
npm install
npm run dev
# open http://localhost:3000
# click the canvas to capture the mouse, then fly with WASD
```

---

## Controls

| Key / Input | Action |
|---|---|
| Click canvas | Capture mouse (enter fly mode) |
| WASD / Arrow keys | Move forward / back / strafe |
| Mouse | Look (yaw + pitch) |
| E / Space | Move up |
| Q / Shift | Move down |
| Esc | Release mouse |

**Speed is automatic** — the camera automatically slows near the fractal surface so you can explore fine detail without flying through it, and speeds up in open space.

---

## The Math — How This Works

### 1. The Distance Estimator (DE)

The Mandelbulb is defined by iterating:

```
z_{n+1} = z_n^N + c,   where c = p (the point being tested), z_0 = 0
```

Unlike the 2D Mandelbrot set (which uses complex arithmetic), the Mandelbulb uses a 3D spherical-coordinate generalisation introduced by Daniel White and Paul Nylander (2009):

```
r     = |z_n|
θ     = N * acos(z/r)      polar angle scaled by power N
φ     = N * atan2(y, x)    azimuthal angle scaled by power N

z_n^N = r^N * (sin θ cos φ,  sin θ sin φ,  cos θ)
```

A point escapes (is outside the set) if `|z_n| > 2` for some n; otherwise it's (probably) inside.

**The distance estimator** (Hart 1994) gives the approximate distance from any point `p` to the fractal surface, enabling sphere tracing:

```
DE(p) = 0.5 * |z| * log|z| / |dz|
```

where `dz` is the running derivative accumulated via the chain rule:

```
dr_{n+1} = N * r^(N-1) * dr_n + 1
```

This is not a perfect lower-bound distance — but it's a very good approximation that makes the sphere-tracing efficient and stable in practice.

### 2. Sphere Tracing (Ray Marching)

Standard sphere tracing (Hart 1996): for each pixel, cast a ray from the camera. At each point along the ray, evaluate `DE(p)`. The DE tells us the radius of the largest empty sphere centred at `p` — so we can safely advance the ray by that distance without crossing the surface. Repeat until the DE is below a hit threshold (surface found) or we've marched too far (miss).

Key implementation choices:
- **Max steps: 200** — enough for complex geometry without killing frame rate
- **Max distance: 20.0** — beyond this, rays are treated as misses
- **Adaptive hit threshold**: `0.0001 * max(1.0, t * 0.5)` — scales with travel distance so close-up detail is preserved and we don't overshoot at distance

### 3. Surface Normals

Computed via the **finite-difference gradient** of the distance function (Quilez's tetrahedron trick — 4 DE samples instead of 6):

```glsl
vec2 k = vec2(1.0, -1.0);
normal = normalize(
    k.xyy * DE(p + k.xyy * eps) +
    k.yyx * DE(p + k.yyx * eps) +
    k.yxy * DE(p + k.yxy * eps) +
    k.xxx * DE(p + k.xxx * eps)
);
```

Epsilon scales with camera distance: `eps = max(0.0001, t * 0.00015)`.  
- Too large: blurs fine surface detail  
- Too small: floating-point precision noise → speckled shading

### 4. Lighting

**Phong model** with two lights:
- Key light (warm white, upper-right): diffuse + specular (Blinn-Phong, shininess 64)
- Fill light (cool blue, lower-left): diffuse only, 25% strength

**Ambient Occlusion**: 5 taps along the surface normal at exponentially-spaced distances (0.01 → 0.16). Points in enclosed crevices return small DE values at each tap, accumulating occlusion. This single effect gives ray-marched fractals their characteristic sense of depth.

**Soft Shadows**: secondary ray marched toward the key light. At each step, `8.0 * DE(p) / t` gives a penumbra factor — rays that pass near an occluder accumulate a shadow term. Produces soft shadow edges without multiple sample rays.

### 5. Colour Palette

Uses Quilez's cosine palette formula: `colour = a + b * cos(2π(c*t + d))`

Parameters chosen for a deep-space aesthetic: deep navy/indigo at low values, cycling through electric blue to cyan/white at high values. The palette input mixes orbit-trap distance (minimum `|z|` seen during iteration) with normalised step count, giving rich variation across the surface.

### 6. Camera Speed Scaling

The fly camera queries a CPU-side DE approximation each frame (8 iterations, fast):

```
speed = BASE_SPEED * clamp(DE(cameraPosition), 0.001, 5.0)
```

Close to the surface → DE is small → slow, careful movement  
Far from the surface → DE is large → fast traversal of open space

---

## Architecture

```
fractalvoyage/
├── app/
│   ├── layout.tsx          Next.js app layout
│   └── page.tsx            Main page: state, controls, canvas
├── components/
│   ├── FractalCanvas.tsx   Three.js setup, animation loop, adaptive resolution
│   └── ControlPanel.tsx    Floating HUD: sliders, FPS, key reminders
├── shaders/
│   ├── fragmentShader.ts   Core GLSL: SDF, ray marching, normals, lighting
│   └── vertexShader.ts     Passthrough vertex shader for full-screen quad
├── lib/
│   ├── cameraControls.ts   Free-fly camera with pointer lock + smooth velocity
│   └── mandelbulbSDF.ts    CPU-side DE approximation for camera speed scaling
└── README.md
```

**Key architecture choice**: shaders are stored as TypeScript template literals rather than `.glsl` files. This avoids webpack loader configuration while keeping the GLSL source readable and editable with syntax highlighting (add `glsl-literal` VS Code extension).

**Three.js role**: provides the WebGL renderer, `ShaderMaterial`, and `PlaneGeometry(2,2)` for the full-screen quad. There is no Three.js 3D scene — everything is computed in the fragment shader. This is the standard demoscene approach for shader-based rendering.

---

## Performance

- **Adaptive resolution**: if the frame time exceeds ~22ms (< 45fps), the render target scales down by 5% steps (minimum 30% resolution). It scales back up slowly when frame time is comfortable. This keeps the experience smooth on weaker hardware at the cost of some sharpness.
- **Mobile**: starts at 50% resolution. Iteration count can be reduced via the Detail slider.
- **Soft shadows**: doubles DE evaluations per shaded pixel. If performance is a concern, the `calcSoftShadow()` call can be replaced with a constant `1.0` — the visual tradeoff is loss of shadow contact darkening in crevices.

---

## WebGL2 Compatibility (Windows Note)

WebGL2 is supported by all modern browsers on Windows, but performance and shader compilation depend on GPU driver quality. If you see a black screen or shader errors:
1. Check the browser console for GLSL compilation errors
2. Try a different browser (Chrome tends to have the best WebGL driver integration on Windows)
3. Update your GPU drivers
4. The site will gracefully fall back to lower resolution on weaker hardware via the adaptive resolution system

---

## Deployment (Vercel)

```bash
npx vercel --prod
```

After deployment, test specifically in the browser (not just localhost) — shader compilation occasionally differs between local and production Vercel edge infrastructure. The GLSL `#define` constants and `precision highp float` declaration are included to maximise cross-device compatibility.

---

## References

- Hart, J.C. (1996). "Sphere Tracing: A Geometric Method for the Antialiased Ray Tracing of Implicit Surfaces"
- White, D. & Nylander, P. (2009). The Mandelbulb formula — [skytopia.com](http://www.skytopia.com/project/fractal/mandelbulb.html)
- Quilez, I. (2008). "Rendering Worlds With Two Triangles" — [iquilezles.org](https://iquilezles.org/articles/)
- Quilez, I. Distance estimators & lighting techniques — [shadertoy.com](https://www.shadertoy.com/user/iq)
