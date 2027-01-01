import { useEffect, useState } from "react";
import { RocketIcon } from "./Rocket";

function pointAt(progress: number): { x: number; y: number } {
  const p = Math.max(0, Math.min(1, progress));
  return { x: 11 + p * 76, y: 88 - Math.pow(p, 0.86) * 67 };
}

function makePath(progress: number): string {
  const steps = Math.max(2, Math.floor(progress * 40));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const pt = pointAt((progress * i) / steps);
    return `${i === 0 ? "M" : "L"}${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`;
  }).join(" ");
}

/** Lobby hero art: looping rocket flight with live multiplier. */
export function CrashHero() {
  const [progress, setProgress] = useState(0);
  const [flying, setFlying] = useState(true);

  useEffect(() => {
    let raf = 0;
    const cycleMs = 4700;
    const pauseMs = 800;
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = now - start;
      const inCycle = elapsed % (cycleMs + pauseMs);
      const active = inCycle < cycleMs;
      setFlying(active);
      setProgress(active ? inCycle / cycleMs : 1);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const mult = flying ? Math.exp(progress * 2.05) : 1;
  const p = flying ? progress : 1;
  const pos = pointAt(p);
  const angle = -18 - p * 20;

  return (
    <div className="crash-hero-art" aria-hidden="true">
      <svg viewBox="0 0 560 340" preserveAspectRatio="xMidYMid slice" className="crash-hero-svg">
        <defs>
          <linearGradient id="hero-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1A2DD6" />
            <stop offset="0.56" stopColor="#1322A8" />
            <stop offset="1" stopColor="#0B145C" />
          </linearGradient>
          <radialGradient id="hero-sun" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#FF8B4D" />
            <stop offset="1" stopColor="#FF5A1F" />
          </radialGradient>
        </defs>
        <rect width="560" height="340" fill="url(#hero-sky)" />
        <circle cx="434" cy="98" r="80" fill="url(#hero-sun)" />
        <circle cx="434" cy="98" r="112" fill="none" stroke="#F5C84C" strokeWidth="1.2" opacity="0.34" />
        <circle cx="434" cy="98" r="148" fill="none" stroke="#F5F1E8" strokeWidth="1" opacity="0.16" />
        {Array.from({ length: 46 }, (_, i) => {
          const x = (((i * 137.5) % 100) / 100) * 560;
          const y = (((i * 71.3) % 100) / 100) * 280;
          const r = i % 7 === 0 ? 2 : 1.2;
          return <circle key={i} cx={x} cy={y} r={r} fill="#F5F1E8" opacity={0.22 + ((i * 13) % 45) / 100} />;
        })}
      </svg>

      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="hero-trail-svg">
        <path
          d="M11 88 C 32 83 58 62 87 21"
          fill="none"
          stroke="#F5F1E8"
          strokeWidth="1.4"
          strokeDasharray="2 7"
          vectorEffect="non-scaling-stroke"
          opacity="0.32"
        />
        {flying ? (
          <>
            <path
              d={makePath(p)}
              fill="none"
              stroke="#FF7A2F"
              strokeWidth="12"
              vectorEffect="non-scaling-stroke"
              opacity="0.18"
              strokeLinecap="round"
            />
            <path
              d={makePath(p)}
              fill="none"
              stroke="#FFD166"
              strokeWidth="3.2"
              vectorEffect="non-scaling-stroke"
              strokeLinecap="round"
            />
          </>
        ) : null}
      </svg>

      <div
        className={`hero-rocket-wrap ${flying ? "is-flying" : ""}`}
        style={{
          left: `${pos.x}%`,
          top: `${pos.y}%`,
          transform: `translate(-50%, -50%) rotate(${angle}deg)`,
        }}
      >
        <RocketIcon className="hero-rocket" />
      </div>
      <span className={`hero-live-mult ${flying ? "is-flying" : ""}`}>×{mult.toFixed(2)}</span>
    </div>
  );
}
