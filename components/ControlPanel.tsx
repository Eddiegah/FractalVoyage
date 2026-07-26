'use client';

/**
 * ControlPanel.tsx
 *
 * Minimal HUD overlay: fractal parameter sliders, FPS display,
 * and a control-scheme reminder.  Designed to be unobtrusive —
 * small, semi-transparent, positioned in the corner.
 */

interface ControlPanelProps {
  fractalPower:  number;
  maxIter:       number;
  colorShift:    number;
  fps:           number;
  isLocked:      boolean;
  onPowerChange: (v: number) => void;
  onIterChange:  (v: number) => void;
  onColorChange: (v: number) => void;
}

export default function ControlPanel({
  fractalPower,
  maxIter,
  colorShift,
  fps,
  isLocked,
  onPowerChange,
  onIterChange,
  onColorChange,
}: ControlPanelProps) {
  return (
    <div className="absolute top-4 right-4 z-10 w-56 select-none">
      {/* Main controls panel */}
      <div className="bg-black/60 backdrop-blur-sm border border-white/10 rounded-xl p-4 text-white text-xs space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between">
          <span className="font-semibold tracking-widest text-cyan-300 uppercase text-[10px]">
            FractalVoyage
          </span>
          <span className={`text-[10px] font-mono ${fps < 30 ? 'text-red-400' : fps < 50 ? 'text-yellow-300' : 'text-green-400'}`}>
            {fps} fps
          </span>
        </div>

        {/* Sliders */}
        <div className="space-y-3">
          <label className="block">
            <div className="flex justify-between mb-1">
              <span className="text-white/60">Power</span>
              <span className="text-cyan-200 font-mono">{fractalPower.toFixed(1)}</span>
            </div>
            <input
              type="range" min="2" max="12" step="0.5"
              value={fractalPower}
              onChange={e => onPowerChange(parseFloat(e.target.value))}
              className="w-full accent-cyan-400 h-1 cursor-pointer"
            />
          </label>

          <label className="block">
            <div className="flex justify-between mb-1">
              <span className="text-white/60">Detail</span>
              <span className="text-cyan-200 font-mono">{maxIter}</span>
            </div>
            <input
              type="range" min="4" max="20" step="1"
              value={maxIter}
              onChange={e => onIterChange(parseInt(e.target.value))}
              className="w-full accent-cyan-400 h-1 cursor-pointer"
            />
          </label>

          <label className="block">
            <div className="flex justify-between mb-1">
              <span className="text-white/60">Colour</span>
              <span className="text-cyan-200 font-mono">{colorShift.toFixed(2)}</span>
            </div>
            <input
              type="range" min="0" max="1" step="0.01"
              value={colorShift}
              onChange={e => onColorChange(parseFloat(e.target.value))}
              className="w-full accent-cyan-400 h-1 cursor-pointer"
            />
          </label>
        </div>

        {/* Divider */}
        <div className="border-t border-white/10" />

        {/* Controls reminder */}
        <div className="space-y-1 text-white/50">
          {isLocked ? (
            <>
              <div className="flex justify-between">
                <span>WASD / ↑↓←→</span><span>move</span>
              </div>
              <div className="flex justify-between">
                <span>Mouse</span><span>look</span>
              </div>
              <div className="flex justify-between">
                <span>E / Q</span><span>up / down</span>
              </div>
              <div className="flex justify-between">
                <span>Esc</span><span>release mouse</span>
              </div>
            </>
          ) : (
            <p className="text-center text-white/70 text-[11px] pt-1">
              Click to enter &amp; fly
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
