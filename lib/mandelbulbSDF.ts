/**
 * mandelbulbSDF.ts
 *
 * CPU-side approximation of the Mandelbulb distance estimator.
 * Used ONLY for camera speed scaling — not for rendering.
 *
 * We use fewer iterations (8 vs GPU's 20) for speed.  Accuracy doesn't
 * need to be pixel-perfect here; we just need a rough idea of "how close
 * to the surface are we" so the camera speed can adapt.
 *
 * The formula is identical to the GPU version — see fractal.frag.glsl.ts
 * for the detailed mathematical commentary.
 */

import * as THREE from 'three';

const BAILOUT  = 2.0;
const CPU_ITER = 8;

export function mandelbulbDE(p: THREE.Vector3, power = 8): number {
  let zx = p.x, zy = p.y, zz = p.z;
  let dr = 1.0;
  let r  = 0.0;

  for (let i = 0; i < CPU_ITER; i++) {
    r = Math.sqrt(zx * zx + zy * zy + zz * zz);
    if (r > BAILOUT) break;

    const theta = Math.acos(Math.max(-1, Math.min(1, zz / r)));
    const phi   = Math.atan2(zy, zx);

    dr = power * Math.pow(r, power - 1) * dr + 1.0;

    const zr = Math.pow(r, power);
    const st = Math.sin(theta * power);
    const ct = Math.cos(theta * power);
    const sp = Math.sin(phi   * power);
    const cp = Math.cos(phi   * power);

    zx = zr * st * cp + p.x;
    zy = zr * st * sp + p.y;
    zz = zr * ct      + p.z;
  }

  if (r < 1e-10) return 0;
  return 0.5 * Math.log(r) * r / Math.max(dr, 1e-6);
}
