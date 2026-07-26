/**
 * fractal.frag.glsl.ts
 *
 * The core ray-marching fragment shader for the Mandelbulb fractal.
 * Stored as a TypeScript template literal to avoid webpack/loader complexity.
 *
 * Mathematical overview:
 * ─────────────────────
 * 1. SDF (Signed Distance Function / Distance Estimator):
 *    The Mandelbulb DE is derived from the iterative formula that generalises
 *    the Mandelbrot set into 3D using spherical coordinates.
 *    Given z₀ = p (the point being tested), we iterate:
 *        z_{n+1} = zₙ^N + c
 *    in spherical form:
 *        r     = |zₙ|
 *        θ     = N * atan(y/x)   (azimuthal angle scaled by power N)
 *        φ     = N * acos(z/r)   (polar angle scaled by power N)
 *        zₙ^N  = r^N * (sin φ cos θ, sin φ sin θ, cos φ)
 *    The DE formula (Hart 1994, used by Iq/demoscene):
 *        DE(p) = 0.5 * |z| * log|z| / |dz|
 *    where dz is the running derivative estimate accumulated each iteration.
 *
 * 2. Sphere Tracing (ray marching):
 *    We advance a ray by the SDF value at each step — this is the "safe sphere"
 *    we can step through without hitting the surface.  Much more efficient than
 *    fixed-step marching.
 *
 * 3. Surface Normals:
 *    Computed via central-difference finite differences on the SDE:
 *        n = normalize(SDF(p+e) - SDF(p-e))  for small offset e
 *    The offset must be tuned: too large blurs detail, too small causes FP noise.
 *    We scale it with distance from the camera to remain accurate at all scales.
 *
 * 4. Lighting:
 *    Phong model (ambient + diffuse + specular) + ambient occlusion (AO).
 *    AO: sample DE a few times along the normal and accumulate occlusion.
 *    Soft shadows: secondary ray toward the light, cheapened via penumbra factor.
 *
 * 5. Color palette:
 *    Deep space theme — iteration count and trap-distance drive a gradient from
 *    deep navy/indigo (deep interior / many iterations) through electric blue to
 *    cyan/white highlights at shallow-hit / grazing areas.
 */

const fragmentShader = /* glsl */`
precision highp float;

// ─── Uniforms ───────────────────────────────────────────────────────────────
uniform vec2  uResolution;   // viewport size in pixels
uniform float uTime;         // elapsed time (seconds) — used for subtle animation
uniform vec3  uCamPos;       // camera world position
uniform mat3  uCamRot;       // camera rotation matrix (right, up, forward as rows)
uniform float uFractalPower; // Mandelbulb power N (default 8)
uniform float uMaxIter;      // DE iteration count as float (higher = more detail, slower)
uniform float uColorShift;   // palette hue shift controlled by UI

// ─── Constants ──────────────────────────────────────────────────────────────
#define MAX_STEPS     200
#define MAX_DIST      20.0
#define SURF_DIST     0.0001   // hit threshold — scales with distance below
#define BAILOUT       2.0      // escape radius for DE iteration
#define AO_SAMPLES    5        // number of AO tap samples
#define PI            3.14159265358979323846

// ─── Distance Estimator: Mandelbulb ────────────────────────────────────────
//
//  Reference: Hart (1994) "Ray Tracing Deterministic 3-D Fractals",
//             Inigo Quilez "Rendering Worlds With Two Triangles" (2008),
//             Daniel White / Paul Nylander Mandelbulb formula (2009).
//
//  We return both the distance estimate (x) and the "trap" value (y) —
//  the trap is the minimum orbit distance accumulated during iteration,
//  used purely for colour mapping.
//
vec2 mandelbulbDE(vec3 p) {
    vec3  z    = p;
    float dr   = 1.0;      // running derivative magnitude: starts at 1
    float r    = 0.0;
    float trap = 1e10;     // orbit trap: minimum |z| seen during iteration

    float power = uFractalPower;

    for (int i = 0; i < 20; i++) {   // loop upper-bound must be a literal in GLSL ES
        if (float(i) >= uMaxIter) break;

        r = length(z);

        // Escape test — if |z| > BAILOUT the point is outside the set
        if (r > BAILOUT) break;

        // ── Accumulate orbit trap (for colouring) ───────────────────────
        trap = min(trap, r);

        // ── Convert to spherical coordinates ────────────────────────────
        float theta = acos(clamp(z.z / r, -1.0, 1.0)); // polar angle
        float phi   = atan(z.y, z.x);                  // azimuthal angle

        // ── Derivative update (chain rule in spherical coords) ───────────
        // dr = N * r^(N-1) * dr + 1
        // The "+1" corresponds to the "+c" in the Julia/Mandelbrot iteration.
        dr = power * pow(r, power - 1.0) * dr + 1.0;

        // ── Scale and rotate ─────────────────────────────────────────────
        float zr = pow(r, power);
        theta    = theta * power;
        phi      = phi   * power;

        // ── Back to cartesian ────────────────────────────────────────────
        float sinTheta = sin(theta);
        z = zr * vec3(
            sinTheta * cos(phi),
            sinTheta * sin(phi),
            cos(theta)
        );

        // ── Add original point c (Mandelbulb: c = p always) ─────────────
        z += p;
    }

    // Hart's distance estimator formula:
    //   DE = 0.5 * |z| * log(|z|) / |dz|
    // Guard: if r ≈ 0 (interior point that never escaped), return 0 (inside)
    if (r < 1e-6) return vec2(0.0, 0.0);

    float dist = 0.5 * log(r) * r / max(dr, 1e-6);

    // Clamp trap to [0,1] range for safe colour use — 1e10 means never trapped
    trap = clamp(trap, 0.0, 1.0);

    return vec2(dist, trap);
}

// Convenience wrapper — just the distance
float sceneDist(vec3 p) {
    return mandelbulbDE(p).x;
}

// ─── Ray Marching (Sphere Tracing) ─────────────────────────────────────────
//
//  At each step we move forward by the distance estimate — the largest safe
//  sphere we can step through without crossing the surface.
//
//  Key scaling: the hit threshold scales with total marched distance so that
//  we don't require impossibly tight tolerances when the surface is far away,
//  and don't blow past detail when very close.
//
struct MarchResult {
    float dist;    // distance marched along the ray
    float trap;    // orbit trap value at hit point (for colouring)
    int   steps;   // iteration count (useful for AO approximation)
    bool  hit;
};

MarchResult rayMarch(vec3 ro, vec3 rd) {
    float t     = 0.0;
    float trap  = 1.0;
    int   steps = 0;

    for (int i = 0; i < MAX_STEPS; i++) {
        vec3  p  = ro + rd * t;
        vec2  de = mandelbulbDE(p);
        float d  = de.x;
        trap     = de.y;
        steps    = i;

        // Adaptive hit threshold — scales with marched distance to stay
        // accurate near the surface at all zoom levels.
        float hitThresh = SURF_DIST * max(1.0, t * 0.5);

        if (d < hitThresh) {
            return MarchResult(t, trap, steps, true);
        }

        if (t > MAX_DIST) break;

        // Clamp minimum step to avoid infinite tiny steps near the surface
        t += max(d, hitThresh * 0.5);
    }

    return MarchResult(t, trap, steps, false);
}

// ─── Surface Normals (finite-difference gradient of the SDF) ────────────────
//
//  We sample the SDF at 4 tetrahedral offsets (Quilez's tetrahedron trick —
//  same accuracy as 6-sample central difference but only 4 DE evaluations).
//
//  Offset epsilon scales with distance from the camera so fine detail is
//  preserved close-up and FP noise doesn't dominate far away.
//
vec3 calcNormal(vec3 p, float t) {
    // Scale epsilon with distance: 0.0001 at t=0, grows slowly
    float eps = max(0.0001, t * 0.00015);

    // Tetrahedron offsets
    const vec2 k = vec2(1.0, -1.0);
    return normalize(
        k.xyy * sceneDist(p + k.xyy * eps) +
        k.yyx * sceneDist(p + k.yyx * eps) +
        k.yxy * sceneDist(p + k.yxy * eps) +
        k.xxx * sceneDist(p + k.xxx * eps)
    );
}

// ─── Ambient Occlusion ───────────────────────────────────────────────────────
//
//  Standard ray-marching AO: step along the normal from the surface a few
//  times.  At each step the DE tells us how open the space is.  Enclosed
//  crevices return small DE values — we accumulate that "occlusion".
//
//  This is a cheap approximation but produces the characteristic depth and
//  form that makes ray-marched fractals look solid and three-dimensional.
//
float calcAO(vec3 pos, vec3 nor) {
    float occ = 0.0;
    float sca  = 1.0;     // weight — decays each step (farther taps matter less)

    for (int i = 0; i < AO_SAMPLES; i++) {
        // Step distance increases: 0.01, 0.02, 0.04, 0.08, 0.16
        float h  = 0.01 * pow(2.0, float(i));
        float d  = sceneDist(pos + nor * h);
        // If d is much smaller than h, the space is enclosed → add occlusion
        occ += sca * max(0.0, h - d);
        sca *= 0.5;
    }

    return clamp(1.0 - 3.0 * occ, 0.0, 1.0);
}

// ─── Soft Shadows ────────────────────────────────────────────────────────────
//
//  March a ray toward the light.  At each step, the ratio of DE to step
//  distance gives a "penumbra" factor — small ratio = we're near an occluder.
//  This produces soft shadow edges without multiple rays.
//
//  Performance note: this doubles DE evaluations per shaded pixel.
//  If frame rate is a problem, remove this function and replace the shadow call
//  with a constant 1.0.  The visual tradeoff is loss of shadow contact detail.
//
float calcSoftShadow(vec3 ro, vec3 rd, float mint, float maxt) {
    float res = 1.0;
    float t   = mint;

    for (int i = 0; i < 64; i++) {
        float h = sceneDist(ro + rd * t);
        // k controls shadow softness — higher k = harder shadows
        res = min(res, 8.0 * h / t);
        if (res < 0.001 || t > maxt) break;
        t += clamp(h, 0.001, 0.1);
    }

    return clamp(res, 0.0, 1.0);
}

// ─── Colour Palette ──────────────────────────────────────────────────────────
//
//  Deep-space palette: maps a single float t ∈ [0,1] to colour.
//  Uses Quilez's cosine palette formula:
//      colour = a + b * cos(2π * (c * t + d))
//  where a/b/c/d are vec3s controlling bias, amplitude, frequency, phase.
//
//  Chosen palette: deep navy/indigo → electric blue → cyan → near-white.
//  This reads well for an otherworldly void subject and gives strong contrast
//  between interior and surface detail.
//
vec3 palette(float t) {
    t = fract(t + uColorShift);

    // a = base colour (dark blue-purple)
    // b = amplitude (how far from base we swing)
    // c = frequency (how many cycles across t)
    // d = phase offset per channel
    vec3 a = vec3(0.08, 0.05, 0.20);
    vec3 b = vec3(0.30, 0.40, 0.50);
    vec3 c = vec3(1.00, 1.00, 0.80);
    vec3 d = vec3(0.00, 0.15, 0.35);

    return a + b * cos(2.0 * PI * (c * t + d));
}

// ─── Main ────────────────────────────────────────────────────────────────────
void main() {
    // ── UV coordinates: remap [0,res] → [-1,1] with correct aspect ratio ──
    vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;

    // ── Build ray direction in camera space, then rotate to world space ──
    // uCamRot rows: [right, up, forward] — col 2 (forward) aims down -Z
    vec3 rd = uCamRot * normalize(vec3(uv, -1.5));  // -1.5 sets ~67° vertical FOV
    vec3 ro = uCamPos;

    // ── March the ray ──────────────────────────────────────────────────────
    MarchResult result = rayMarch(ro, rd);

    vec3 col;

    if (result.hit) {
        vec3 p = ro + rd * result.dist;

        // ── Surface normal ───────────────────────────────────────────────
        vec3 nor = calcNormal(p, result.dist);

        // ── Light setup ─────────────────────────────────────────────────
        // Two lights: a key (warm white from upper-right) + a fill (cool blue)
        vec3 keyLightDir  = normalize(vec3(0.6,  0.8, 0.5));
        vec3 fillLightDir = normalize(vec3(-0.5, -0.3, 0.7));

        // ── Diffuse ──────────────────────────────────────────────────────
        float keyDiff  = max(dot(nor, keyLightDir),  0.0);
        float fillDiff = max(dot(nor, fillLightDir), 0.0);

        // ── Specular (Blinn-Phong) ────────────────────────────────────────
        vec3  viewDir  = normalize(-rd);
        vec3  halfVec  = normalize(keyLightDir + viewDir);
        float spec     = pow(max(dot(nor, halfVec), 0.0), 64.0);

        // ── Ambient occlusion ─────────────────────────────────────────────
        float ao = calcAO(p, nor);

        // ── Soft shadow from key light ────────────────────────────────────
        float shadow = calcSoftShadow(p + nor * 0.001, keyLightDir, 0.01, 8.0);

        // ── Base colour from palette ──────────────────────────────────────
        // Mix iteration count (normalised) with orbit trap for richness
        float colorT = result.trap * 0.7 + float(result.steps) / float(MAX_STEPS) * 0.3;
        vec3 baseCol = palette(colorT);

        // ── Compose lighting ──────────────────────────────────────────────
        vec3 ambient  = 0.04 * ao * vec3(0.1, 0.2, 0.5);
        vec3 keyLight = keyDiff  * shadow * vec3(1.0, 0.95, 0.85) * ao;
        vec3 fillLight= fillDiff * 0.25   * vec3(0.2, 0.4, 0.8);
        vec3 specHigh = spec * shadow * vec3(1.0, 1.0, 1.2) * ao;

        col = baseCol * (ambient + keyLight + fillLight) + specHigh;

        // ── Distance fog (subtle depth cue) ──────────────────────────────
        float fogFactor = exp(-result.dist * 0.08);
        vec3  fogColor  = vec3(0.01, 0.01, 0.04);
        col = mix(fogColor, col, fogFactor);

    } else {
        // ── Background: deep space gradient with subtle nebula ────────────
        // Map ray direction to a background colour
        float bgT = 0.5 + 0.5 * rd.y;
        col = mix(vec3(0.00, 0.00, 0.02), vec3(0.02, 0.01, 0.06), bgT);

        // Subtle star field: hash-based pseudo-random bright points
        // (simple, not expensive — just a visual framing device)
        vec2 starUV = gl_FragCoord.xy;
        float star = fract(sin(dot(floor(starUV / 4.0), vec2(127.1, 311.7))) * 43758.5453);
        if (star > 0.995) {
            col += vec3(star * 0.4);
        }
    }

    // ── Gamma correction (convert linear → sRGB ~2.2) ────────────────────
    col = pow(max(col, 0.0), vec3(0.4545));

    // ── Vignette ─────────────────────────────────────────────────────────
    vec2 q   = gl_FragCoord.xy / uResolution;
    float vig = 0.5 + 0.5 * pow(16.0 * q.x * q.y * (1.0 - q.x) * (1.0 - q.y), 0.1);
    col *= vig;

    gl_FragColor = vec4(col, 1.0);
}
`;

export default fragmentShader;
