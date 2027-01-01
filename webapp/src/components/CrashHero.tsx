import { useEffect, useRef } from "react";

/** Animated lobby hero: looping rocket trajectory with a live multiplier. */
export function CrashHero() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const multRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let width = 0;
    let height = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const stars = Array.from({ length: 54 }, (_, i) => ({
      x: ((i * 137.5) % 100) / 100,
      y: ((i * 71.3) % 100) / 100,
      r: i % 7 === 0 ? 1.5 : 1,
      a: 0.15 + ((i * 19) % 43) / 100,
    }));

    const cycleMs = 4600;
    const pauseMs = 850;
    const start = performance.now();
    let lastText = "";

    const pointAt = (progress: number, w: number, h: number) => {
      const p = Math.max(0, Math.min(1, progress));
      return {
        x: w * 0.09 + p * w * 0.78,
        y: h * 0.83 - Math.pow(p, 0.82) * h * 0.67,
      };
    };

    const draw = (now: number) => {
      const elapsed = now - start;
      const total = cycleMs + pauseMs;
      const inCycle = elapsed % total;
      const flying = inCycle < cycleMs;
      const progress = flying ? inCycle / cycleMs : 1;
      const multiplier = flying ? Math.exp(progress * 1.9) : 1;

      ctx.clearRect(0, 0, width, height);

      for (const star of stars) {
        ctx.globalAlpha = star.a;
        ctx.fillStyle = "#dce8f5";
        ctx.beginPath();
        ctx.arc(star.x * width, star.y * height, star.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // faint grid
      ctx.strokeStyle = "rgba(124, 215, 255, 0.08)";
      ctx.lineWidth = 1;
      for (let i = 1; i < 5; i++) {
        const y = (height / 5) * i;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // trail
      if (flying) {
        const steps = Math.max(2, Math.floor(progress * 54));
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const p = pointAt((progress * i) / steps, width, height);
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        const grad = ctx.createLinearGradient(width * 0.09, 0, width * 0.87, 0);
        grad.addColorStop(0, "rgba(255, 92, 53, 0.05)");
        grad.addColorStop(1, "rgba(255, 92, 53, 0.95)");
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        ctx.stroke();

        // glow dots along path
        for (let i = 3; i <= steps; i += 7) {
          const p = pointAt((progress * i) / steps, width, height);
          ctx.fillStyle = "rgba(255, 138, 76, 0.55)";
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      const pos = pointAt(progress, width, height);
      const angle = -Math.PI / 4.2;
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.rotate(angle);
      if (flying) {
        const flame = ctx.createLinearGradient(-14, 0, -36, 0);
        flame.addColorStop(0, "#ffd36b");
        flame.addColorStop(1, "rgba(255, 92, 53, 0)");
        ctx.fillStyle = flame;
        ctx.beginPath();
        ctx.moveTo(-12, -5);
        ctx.lineTo(-34 - Math.sin(now / 37) * 5, 0);
        ctx.lineTo(-12, 5);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = flying ? "#f2efe7" : "rgba(242, 239, 231, 0.35)";
      ctx.beginPath();
      ctx.moveTo(17, 0);
      ctx.lineTo(-8, -7);
      ctx.lineTo(-12, 0);
      ctx.lineTo(-8, 7);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#ff5c35";
      ctx.beginPath();
      ctx.moveTo(-5, -7);
      ctx.lineTo(-15, -15);
      ctx.lineTo(-9, -4);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-5, 7);
      ctx.lineTo(-15, 15);
      ctx.lineTo(-9, 4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#06130f";
      ctx.beginPath();
      ctx.arc(4, 0, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const text = flying ? `×${multiplier.toFixed(2)}` : "×1.00";
      if (multRef.current && text !== lastText) {
        multRef.current.textContent = text;
        multRef.current.dataset.state = flying ? "fly" : "idle";
        lastText = text;
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, []);

  return (
    <div className="crash-hero-art" aria-hidden="true">
      <canvas ref={canvasRef} className="crash-hero-canvas" />
      <span ref={multRef} className="hero-live-mult">
        ×1.00
      </span>
    </div>
  );
}
