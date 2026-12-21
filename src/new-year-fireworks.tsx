import { useEffect, useRef } from "react";
import { cappedFps } from "./lyssna/frame-cap";

const palettes = [
  ["#ffac42", "#ffe8a5"], ["#ff6198", "#ffd4b5"], ["#69b8ff", "#e2dcff"],
  ["#67ebcf", "#fff4b0"], ["#c189ff", "#ffc9ef"],
];

function rocket(time: number, index: number, width: number, height: number, finale: boolean) {
  const side = index % 2 ? 1 : -1;
  const x = width * (0.5 + side * (0.17 + Math.random() * 0.17));
  const y = height * (0.18 + Math.random() * 0.36);
  const radius = Math.min(width * 0.32, height * 0.43, 340) * (0.8 + Math.random() * 0.2);
  const colours = palettes[index % palettes.length];
  const count = finale ? 116 : 88;
  const sparks = Array.from({ length: count }, (_, i) => {
    const angle = i * 2.39996;
    const inner = i % 3 === 0;
    const speed = radius * (inner ? 0.46 : 1) * (0.8 + Math.random() * 0.35);
    return { dx: Math.cos(angle) * speed, dy: Math.sin(angle) * speed,
      life: 1.25 + Math.random() * 0.9, colour: colours[Number(inner)], phase: Math.random() * 6 };
  });
  return { time, x, y, side, radius, sparks, colours };
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, colour: string) {
  const light = ctx.createRadialGradient(x, y, 0, x, y, size);
  light.addColorStop(0, "#fffbe8");
  light.addColorStop(0.2, colour);
  light.addColorStop(1, colour + "00");
  ctx.fillStyle = light;
  ctx.fillRect(x - size, y - size, size * 2, size * 2);
}

function draw(ctx: CanvasRenderingContext2D, shell: ReturnType<typeof rocket>, time: number, height: number) {
  const { x, y, radius, side, colours, sparks } = shell;
  const age = (time - shell.time) / 1000;
  if (age < 0) {
    const rise = -age / 0.85;
    for (let i = 0; i < 14; i++) {
      const t = rise + i * 0.013;
      ctx.globalAlpha = (1 - i / 14) ** 2;
      glow(ctx, x - side * radius * t * 0.6, y + (height - y) * t * t, i ? 6 : 16, colours[1]);
    }
    return;
  }
  if (age < 0.48) {
    ctx.globalAlpha = 0.68 * (1 - age / 0.48) ** 2;
    glow(ctx, x, y, radius * (0.32 + age), colours[0]);
  }
  // Air resistance shortens trails as gravity bends the falling embers.
  ctx.fillStyle = "#fff6da";
  const tail = Math.max(0, age - 0.125);
  const distance = 1 - Math.exp(-age * 2.25);
  const previous = 1 - Math.exp(-tail * 2.25);
  const gravity = radius * 0.18;
  for (const spark of sparks) {
    if (age >= spark.life) continue;
    const px = x + spark.dx * distance;
    const py = y + spark.dy * distance + gravity * age * age;
    const brightness = (1 - age / spark.life) ** 0.55 * (0.9 + 0.1 * Math.sin(age * 19 + spark.phase));
    ctx.beginPath();
    ctx.moveTo(x + spark.dx * previous, y + spark.dy * previous + gravity * tail * tail);
    ctx.lineTo(px, py);
    // A dark rim keeps the coloured trails visible even over bright video.
    ctx.globalAlpha = brightness * 0.38;
    ctx.lineWidth = 6.5;
    ctx.strokeStyle = "#190d2c";
    ctx.stroke();
    ctx.globalAlpha = brightness;
    ctx.lineWidth = 3.6;
    ctx.strokeStyle = spark.colour;
    ctx.stroke();
    ctx.fillRect(px - 2, py - 2, 4, 4);
  }
}

export function NewYearFireworks({ finale, ends }: { finale: boolean; ends: number }) {
  const surface = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = surface.current;
    const view = canvas?.ownerDocument.defaultView;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !view || !ctx) return;
    const page = canvas.ownerDocument;
    const reduced = view.matchMedia("(prefers-reduced-motion: reduce)");
    let shells: ReturnType<typeof rocket>[] = [];
    let frame = 0, next = 0, last = -Infinity, index = 0;
    const tick = (time: number) => {
      if (page.hidden || reduced.matches) return;
      frame = view.requestAnimationFrame(tick);
      if (time - last < 1000 / cappedFps(40) - 1) return;
      last = time;
      const { width, height } = canvas;
      ctx.clearRect(0, 0, width, height);
      const remaining = ends - Date.now();
      canvas.style.opacity = String(Math.max(0, Math.min(1, remaining / 900)));
      if (time >= next && remaining > 1700) {
        shells.push(rocket(time + (index ? 850 : 0), index++, width, height, finale));
        // Launch in pairs at midnight, then build to a faster closing volley.
        const interval = remaining < 5300 ? 320 : index % 2 ? 230 : 840;
        next = time + (finale ? interval : 680);
      }
      shells = shells.filter(shell => time - shell.time < 2150);
      ctx.lineCap = "round";
      for (const shell of shells) draw(ctx, shell, time, height);
    };
    const restart = () => {
      view.cancelAnimationFrame(frame);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      shells = [];
      next = index = 0;
      if (!page.hidden && !reduced.matches && canvas.width && canvas.height)
        frame = view.requestAnimationFrame(tick);
    };
    const size = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      const scale = Math.min(view.devicePixelRatio || 1, 1600 / Math.max(1, width, height));
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      restart();
    });
    size.observe(canvas);
    page.addEventListener("visibilitychange", restart);
    reduced.addEventListener("change", restart);
    return () => {
      size.disconnect();
      page.removeEventListener("visibilitychange", restart);
      reduced.removeEventListener("change", restart);
      view.cancelAnimationFrame(frame);
    };
  }, [finale, ends]);
  return <canvas ref={surface} className="lyrics-new-year-fireworks" aria-hidden="true" />;
}
