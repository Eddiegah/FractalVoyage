/**
 * cameraControls.ts
 *
 * Free-flying camera for fractal exploration.
 *
 * Key design decisions:
 * ─────────────────────
 * 1. Speed scaling with SDF distance:
 *    Movement speed is multiplied by the current distance to the nearest
 *    fractal surface (queried from an SDF callback each frame).
 *    This solves the classic fractal-explorer UX problem: at large scales
 *    you move fast enough to actually traverse the scene; zoomed in close
 *    to fine detail you automatically slow to a crawl so you can explore
 *    without flying through the surface.
 *
 * 2. Smooth acceleration:
 *    Velocity targets are set by key state; actual velocity lerps toward
 *    them each frame with a damping factor.  Feels responsive but not jerky.
 *
 * 3. Mouse-look:
 *    Pointer lock for proper FPS-style look.  Pitch is clamped to ±89°
 *    to prevent gimbal singularity at vertical extremes.
 */

import * as THREE from 'three';

export interface CameraState {
  position: THREE.Vector3;
  yaw:      number;   // horizontal rotation (radians)
  pitch:    number;   // vertical rotation (radians)
}

// Type for the SDF callback — returns the distance to the nearest surface
// at a given world position.  Run on the CPU as a simplified (fast) approximation.
export type SDFQuery = (pos: THREE.Vector3) => number;

const MOUSE_SENSITIVITY = 0.002;
const BASE_SPEED        = 1.0;    // world units / second at sdf=1
const ACCEL_DAMPING     = 8.0;    // higher = snappier response
const MIN_SPEED         = 0.001;  // prevent total freeze right at the surface
const MAX_SPEED         = 5.0;    // prevent runaway when SDF is huge

export class FlyCamera {
  position: THREE.Vector3;
  yaw:      number;
  pitch:    number;

  private velocity: THREE.Vector3 = new THREE.Vector3();
  private keys: Record<string, boolean> = {};
  private pointerLocked = false;
  private canvas: HTMLElement;
  private sdfQuery: SDFQuery;

  constructor(canvas: HTMLElement, initial: CameraState, sdfQuery: SDFQuery) {
    this.canvas   = canvas;
    this.position = initial.position.clone();
    this.yaw      = initial.yaw;
    this.pitch    = initial.pitch;
    this.sdfQuery = sdfQuery;

    this.attachListeners();
  }

  // ── Event Listeners ───────────────────────────────────────────────────────

  private attachListeners() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup',   this.onKeyUp);
    this.canvas.addEventListener('click',        this.onCanvasClick);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('mousemove',         this.onMouseMove);
  }

  detach() {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup',   this.onKeyUp);
    this.canvas.removeEventListener('click',        this.onCanvasClick);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('mousemove',         this.onMouseMove);
  }

  private onKeyDown = (e: KeyboardEvent) => {
    this.keys[e.code] = true;
    // Prevent arrow keys / space from scrolling the page
    if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) {
      e.preventDefault();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys[e.code] = false;
  };

  private onCanvasClick = () => {
    if (!this.pointerLocked) {
      this.canvas.requestPointerLock();
    }
  };

  private onPointerLockChange = () => {
    this.pointerLocked = document.pointerLockElement === this.canvas;
  };

  private onMouseMove = (e: MouseEvent) => {
    if (!this.pointerLocked) return;
    this.yaw   -= e.movementX * MOUSE_SENSITIVITY;
    this.pitch -= e.movementY * MOUSE_SENSITIVITY;
    // Clamp pitch to avoid gimbal issues at the poles
    this.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.pitch));
  };

  // ── Per-Frame Update ──────────────────────────────────────────────────────

  /**
   * Call every animation frame with the delta time in seconds.
   * Returns the current rotation matrix for the shader uniform.
   */
  update(dt: number): THREE.Matrix3 {
    // Build forward/right/up from yaw+pitch
    // Forward: looking down -Z in camera space → rotate by yaw then pitch
    const forward = new THREE.Vector3(
      Math.cos(this.pitch) * Math.sin(this.yaw),
      Math.sin(this.pitch),
      Math.cos(this.pitch) * -Math.cos(this.yaw),
    );
    const worldUp = new THREE.Vector3(0, 1, 0);
    const right   = new THREE.Vector3().crossVectors(forward, worldUp).normalize();
    // Recompute up so it's perpendicular to both (handles roll-free camera)
    const up = new THREE.Vector3().crossVectors(right, forward).normalize();

    // Input axes
    const moveForward = (this.keys['KeyW'] || this.keys['ArrowUp'])    ? 1 : 0;
    const moveBack    = (this.keys['KeyS'] || this.keys['ArrowDown'])  ? 1 : 0;
    const moveRight   = (this.keys['KeyD'] || this.keys['ArrowRight']) ? 1 : 0;
    const moveLeft    = (this.keys['KeyA'] || this.keys['ArrowLeft'])  ? 1 : 0;
    const moveUp      = (this.keys['KeyE'] || this.keys['Space'])      ? 1 : 0;
    const moveDown    = (this.keys['KeyQ'] || this.keys['ShiftLeft'])  ? 1 : 0;

    // Target velocity direction
    const target = new THREE.Vector3();
    target.addScaledVector(forward, moveForward - moveBack);
    target.addScaledVector(right,   moveRight   - moveLeft);
    target.addScaledVector(up,      moveUp      - moveDown);
    if (target.lengthSq() > 0) target.normalize();

    // ── Speed scaling: query SDF at current position ────────────────────
    // We clamp to [MIN_SPEED, MAX_SPEED] so the explorer never completely
    // stops (right at the surface) or goes dangerously fast (in open space).
    const sdfDist  = Math.abs(this.sdfQuery(this.position));
    const sdfSpeed = Math.max(MIN_SPEED, Math.min(MAX_SPEED, sdfDist));
    const speed    = BASE_SPEED * sdfSpeed;

    // ── Smooth velocity (exponential decay to target) ────────────────────
    const desired = target.clone().multiplyScalar(speed);
    this.velocity.lerp(desired, Math.min(1.0, ACCEL_DAMPING * dt));

    // ── Move ─────────────────────────────────────────────────────────────
    this.position.addScaledVector(this.velocity, dt);

    // ── Build rotation matrix for GLSL mat3 ──────────────────────────────
    // In GLSL: rd = mat3 * v  treats columns as basis vectors.
    // We want: col0 = right, col1 = up, col2 = forward
    // THREE.Matrix3.set() takes arguments in ROW-MAJOR visual order,
    // but stores them column-major.  So to get the columns we want,
    // we provide the TRANSPOSE (rows become our desired columns):
    const rot = new THREE.Matrix3();
    rot.set(
      // These are the ROWS as THREE.js sees them (= the COLUMNS in GLSL)
      right.x,   up.x,   forward.x,
      right.y,   up.y,   forward.y,
      right.z,   up.z,   forward.z,
    );

    return rot;
  }

  isPointerLocked(): boolean {
    return this.pointerLocked;
  }
}
