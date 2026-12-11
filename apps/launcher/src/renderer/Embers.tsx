import { useEffect, useRef } from 'react';

/**
 * Arka plan kor parçacıkları — hafif canvas, saniyede ~40 partikül.
 * `prefers-reduced-motion` açıksa hiç çizmez.
 */
export function Embers() {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (typeof ResizeObserver === 'undefined') return;

    let width = 0;
    let height = 0;
    let raf = 0;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const particles = Array.from({ length: 46 }, () => ({
      x: Math.random(),
      y: Math.random(),
      size: 0.6 + Math.random() * 1.8,
      speed: 0.00006 + Math.random() * 0.00022,
      drift: (Math.random() - 0.5) * 0.00012,
      alpha: 0.18 + Math.random() * 0.5,
      hue: Math.random() > 0.72 ? 8 : 26,
    }));

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      for (const p of particles) {
        p.y -= p.speed;
        p.x += p.drift;
        if (p.y < -0.05) {
          p.y = 1.05;
          p.x = Math.random();
        }
        if (p.x < -0.05) p.x = 1.05;
        if (p.x > 1.05) p.x = -0.05;

        const px = p.x * width;
        const py = p.y * height;
        const glow = ctx.createRadialGradient(px, py, 0, px, py, p.size * 6);
        glow.addColorStop(0, `hsla(${p.hue}, 100%, 62%, ${p.alpha})`);
        glow.addColorStop(1, 'hsla(20, 100%, 50%, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(px, py, p.size * 6, 0, Math.PI * 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };

    draw();
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, []);

  return <canvas ref={ref} className="embers" aria-hidden />;
}
