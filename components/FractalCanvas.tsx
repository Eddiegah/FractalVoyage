'use client';

/**
 * FractalCanvas.tsx
 *
 * Sets up a Three.js WebGL2 renderer with a full-screen quad (PlaneGeometry)
 * and a ShaderMaterial running the ray-marched Mandelbulb fragment shader.
 *
 * Architecture:
 * ─────────────
 * - THREE.WebGLRenderer with a full-screen PlaneGeometry(2,2) mesh.
 * - The vertex shader passes positions straight through (NDC quad).
 * - All rendering logic lives in the fragment shader.
 * - Camera state (position, rotation matrix) is uploaded as uniforms each frame.
 * - Adaptive resolution: if frame time exceeds 20ms (< 50fps), we reduce the
 *   internal render resolution; if it's comfortably above 60fps, we increase it.
 */

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import vertexShader   from '@/shaders/vertexShader';
import fragmentShader from '@/shaders/fragmentShader';

import { FlyCamera }  from '@/lib/cameraControls';
import { mandelbulbDE } from '@/lib/mandelbulbSDF';

interface FractalCanvasProps {
  fractalPower:  number;
  maxIter:       number;
  colorShift:    number;
  onFpsUpdate:   (fps: number) => void;
}

export default function FractalCanvas({
  fractalPower,
  maxIter,
  colorShift,
  onFpsUpdate,
}: FractalCanvasProps) {
  const canvasRef  = useRef<HTMLDivElement>(null);
  const propsRef   = useRef({ fractalPower, maxIter, colorShift });

  // Keep propsRef current without remounting
  useEffect(() => {
    propsRef.current = { fractalPower, maxIter, colorShift };
  }, [fractalPower, maxIter, colorShift]);

  useEffect(() => {
    const container = canvasRef.current;
    if (!container) return;

    // ── Renderer ────────────────────────────────────────────────────────────
    const renderer = new THREE.WebGLRenderer({
      antialias: false,  // not needed — the shader handles its own AA
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(1);   // we manage resolution manually
    container.appendChild(renderer.domElement);

    // ── Full-screen quad scene ───────────────────────────────────────────────
    // PlaneGeometry(2,2) covers exactly NDC [-1,1] when viewed with an
    // OrthographicCamera(-1,1,1,-1, -1, 1) or with our passthrough vertex shader.
    const scene    = new THREE.Scene();
    const camera   = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);
    const geometry = new THREE.PlaneGeometry(2, 2);

    const uniforms = {
      uResolution:   { value: new THREE.Vector2(1, 1) },
      uTime:         { value: 0.0 },
      uCamPos:       { value: new THREE.Vector3(0, 0, 2.5) },
      uCamRot:       { value: new THREE.Matrix3() },
      uFractalPower: { value: fractalPower },
      uMaxIter:      { value: maxIter as unknown as number },  // float in shader
      uColorShift:   { value: colorShift },
    };

    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms,
    });

    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);

    // ── Camera controller ────────────────────────────────────────────────────
    const flyCamera = new FlyCamera(
      renderer.domElement,
      { position: new THREE.Vector3(0, 0, 2.5), yaw: 0, pitch: 0 },
      (pos) => mandelbulbDE(pos, propsRef.current.fractalPower),
    );

    // ── Adaptive resolution ──────────────────────────────────────────────────
    let renderScale   = isMobile() ? 0.5 : 1.0;
    const TARGET_MS   = 16.7;   // 60fps target
    const SCALE_STEP  = 0.05;
    const MIN_SCALE   = 0.3;
    const MAX_SCALE   = 1.0;

    // ── Resize handler ───────────────────────────────────────────────────────
    function applyResolution() {
      const w = container!.clientWidth;
      const h = container!.clientHeight;
      const rw = Math.max(1, Math.floor(w * renderScale));
      const rh = Math.max(1, Math.floor(h * renderScale));
      // setSize(w, h) sets the canvas CSS size + drawing buffer
      // We set it to the scaled size and let CSS stretch it to fill
      renderer.setSize(rw, rh, false);
      // Keep canvas filling the container via CSS
      renderer.domElement.style.width  = w + 'px';
      renderer.domElement.style.height = h + 'px';
      uniforms.uResolution.value.set(rw, rh);
    }

    function onResize() {
      applyResolution();
    }
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);
    onResize();

    // ── FPS tracking ─────────────────────────────────────────────────────────
    let fpsFrames = 0;
    let fpsAccum  = 0;

    // ── Animation loop ────────────────────────────────────────────────────────
    let prevTime = performance.now();
    let animId: number;

    function animate() {
      animId = requestAnimationFrame(animate);

      const now = performance.now();
      const dt  = Math.min((now - prevTime) / 1000, 0.05);  // cap at 50ms
      prevTime  = now;

      // Update uniforms from propsRef (avoids stale closure)
      uniforms.uFractalPower.value = propsRef.current.fractalPower;
      uniforms.uMaxIter.value      = propsRef.current.maxIter;  // cast to float in shader
      uniforms.uColorShift.value   = propsRef.current.colorShift;
      uniforms.uTime.value         += dt;

      // Update camera
      const rotMat = flyCamera.update(dt);
      uniforms.uCamPos.value.copy(flyCamera.position);
      uniforms.uCamRot.value.copy(rotMat);

      // Render
      const t0 = performance.now();
      renderer.render(scene, camera);
      const frameMs = performance.now() - t0;

      // Adaptive resolution
      const w = container!.clientWidth;
      const h = container!.clientHeight;
      if (frameMs > TARGET_MS * 1.3 && renderScale > MIN_SCALE) {
        renderScale = Math.max(MIN_SCALE, renderScale - SCALE_STEP);
        applyResolution();
      } else if (frameMs < TARGET_MS * 0.7 && renderScale < MAX_SCALE) {
        renderScale = Math.min(MAX_SCALE, renderScale + SCALE_STEP * 0.5);
        applyResolution();
      }

      // FPS counter (update parent once per second)
      fpsFrames++;
      fpsAccum += dt;
      if (fpsAccum >= 1.0) {
        onFpsUpdate(Math.round(fpsFrames / fpsAccum));
        fpsFrames = 0;
        fpsAccum  = 0;
      }
    }

    animate();

    // ── Cleanup ──────────────────────────────────────────────────────────────
    return () => {
      cancelAnimationFrame(animId);
      flyCamera.detach();
      resizeObserver.disconnect();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []); // mount once — uniform updates handled via propsRef

  return (
    <div
      ref={canvasRef}
      className="w-full h-full cursor-crosshair"
      style={{ touchAction: 'none' }}
    />
  );
}

function isMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
}
