'use client';

/**
 * page.tsx
 *
 * Top-level page: manages fractal parameters as React state, renders
 * the full-screen canvas and the floating control panel.
 *
 * Includes a brief intro splash that fades out after a short delay,
 * giving the shader a moment to compile before the viewer arrives.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import ControlPanel from '@/components/ControlPanel';

// Dynamic import to prevent SSR — Three.js and WebGL are client-only
const FractalCanvas = dynamic(() => import('@/components/FractalCanvas'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center bg-black">
      <p className="text-cyan-300/60 text-sm tracking-widest animate-pulse">
        Compiling shaders…
      </p>
    </div>
  ),
});

export default function HomePage() {
  // ── Fractal parameters ─────────────────────────────────────────────────────
  const [fractalPower, setFractalPower] = useState(8);
  const [maxIter,      setMaxIter]      = useState(12);
  const [colorShift,   setColorShift]   = useState(0.0);

  // ── HUD state ─────────────────────────────────────────────────────────────
  const [fps,           setFps]      = useState(0);
  const [pointerLocked, setLocked]   = useState(false);
  const [showIntro,     setShowIntro] = useState(true);

  // ── Intro fade-out ─────────────────────────────────────────────────────────
  useEffect(() => {
    const t = setTimeout(() => setShowIntro(false), 3200);
    return () => clearTimeout(t);
  }, []);

  // ── Pointer lock listener (for control panel display) ─────────────────────
  useEffect(() => {
    const onChange = () => setLocked(!!document.pointerLockElement);
    document.addEventListener('pointerlockchange', onChange);
    return () => document.removeEventListener('pointerlockchange', onChange);
  }, []);

  const handleFpsUpdate = useCallback((v: number) => setFps(v), []);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-black">
      {/* Full-screen WebGL canvas */}
      <FractalCanvas
        fractalPower={fractalPower}
        maxIter={maxIter}
        colorShift={colorShift}
        onFpsUpdate={handleFpsUpdate}
      />

      {/* Floating control panel */}
      <ControlPanel
        fractalPower={fractalPower}
        maxIter={maxIter}
        colorShift={colorShift}
        fps={fps}
        isLocked={pointerLocked}
        onPowerChange={setFractalPower}
        onIterChange={setMaxIter}
        onColorChange={setColorShift}
      />

      {/* Intro splash */}
      {showIntro && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center bg-black z-20 transition-opacity duration-1000"
          style={{ opacity: showIntro ? 1 : 0 }}
        >
          <h1 className="text-5xl font-thin tracking-[0.3em] text-cyan-200 mb-3">
            FRACTAL<span className="font-semibold text-white">VOYAGE</span>
          </h1>
          <p className="text-white/30 text-sm tracking-widest mb-8">
            infinite mathematical depth
          </p>
          <p className="text-white/20 text-xs animate-pulse">
            initialising renderer…
          </p>
        </div>
      )}
    </main>
  );
}
