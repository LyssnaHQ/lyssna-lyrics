import { ignoreFailure } from "./ignore-failure";
import { lyssnaLogo } from "./host";

export const playlistTitles = {
  submissions: "Submissions", contributions: "Contributions", reviewed: "Reviewed", combined: "Contributions & Reviews",
};
type Kind = keyof typeof playlistTitles;
const palettes = {
  submissions: { accent: "#61f5b9", light: "#19654f", mid: "#0c2826", dark: "#091415" },
  contributions: { accent: "#c6acff", light: "#65469b", mid: "#291e48", dark: "#120e21" },
  reviewed: { accent: "#ffcc78", light: "#975020", mid: "#402212", dark: "#1d100c" },
  combined: { accent: "#80dcff", light: "#205f9e", mid: "#102b50", dark: "#080f21" },
};

function drawMotif(ctx: CanvasRenderingContext2D, kind: Kind) {
  const { accent, mid } = palettes[kind];
  ctx.save();
  ctx.translate(850, kind === "combined" ? 114 : 138);
  if (kind === "combined") ctx.scale(0.85, 0.85);
  ctx.lineWidth = 2;
  ctx.strokeStyle = accent;
  ctx.fillStyle = accent;
  for (let i = 13; i >= 0; i--) {
    const r = 116 + i * 18;
    ctx.globalAlpha = i === 13 ? 0.42 : 0.16;
    ctx.beginPath();
    if (kind === "contributions") {
      const side = r * 1.56;
      ctx.roundRect(-side / 2 - i * 3, -side / 2 + i * 3, side, side, r * 0.24);
    } else if (kind === "combined") {
      for (const x of [-52, 52]) {
        ctx.moveTo(x + r * 0.85, 0);
        ctx.arc(x, 0, r * 0.85, 0, 2 * Math.PI);
      }
    } else if (kind === "reviewed") {
      for (let step = 0; step < 360; step++) {
        const angle = step * Math.PI / 180;
        const radius = r * (0.96 + 0.04 * Math.cos(12 * angle));
        ctx.lineTo(radius * Math.cos(angle), radius * Math.sin(angle));
      }
      ctx.closePath();
    } else ctx.arc(0, 0, r, 0, 2 * Math.PI);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.lineWidth = 16;
  ctx.lineCap = ctx.lineJoin = "round";
  if (kind === "contributions") {
    ctx.fill(new Path2D("M-72 0 L0 -42 L72 0 L0 42 Z"));
    ctx.stroke(new Path2D("M-68 35 L0 75 L68 35"));
  } else if (kind === "combined") {
    for (const x of [-40, 40]) {
      ctx.beginPath();
      ctx.arc(x, 0, 54, 0, 2 * Math.PI);
      ctx.stroke();
    }
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, 88, 0, 2 * Math.PI);
    ctx.fill();
    if (kind === "reviewed") {
      ctx.strokeStyle = mid;
      ctx.stroke(new Path2D("M-38 0 L-10 28 L42 -28"));
    } else {
      ctx.fillStyle = mid;
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  ctx.restore();
}

async function loadAvatar(url: string) {
  // The account header caches a plain <img> response without CORS headers.
  // Keep the canvas-readable response separate, including across restarts.
  const source = new URL(url);
  if (source.origin === "https://api.lyssna.org") source.searchParams.set("cover", "1");
  const response = await fetch(source, { mode: "cors", credentials: "omit", signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("Avatar unavailable.");
  return createImageBitmap(await response.blob());
}

function drawSubmissionCover(canvas: HTMLCanvasElement, username: string, order: string, filter: string, kind: Kind, avatar?: ImageBitmap) {
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Canvas unavailable.");
  ctx.setTransform(canvas.width / 1024, 0, 0, canvas.height / 1024, 0, 0);
  const { accent, light, mid, dark } = palettes[kind];
  const background = ctx.createRadialGradient(850, 138, 10, 850, 138, 1024);
  background.addColorStop(0, light);
  background.addColorStop(0.62, mid);
  background.addColorStop(1, dark);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 1024, 1024);

  drawMotif(ctx, kind);

  const mark = new DOMParser().parseFromString(lyssnaLogo, "image/svg+xml");
  ctx.save();
  ctx.translate(66, 68);
  ctx.scale(4, 4);
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.strokeStyle = accent;
  for (const path of mark.querySelectorAll("path")) ctx.stroke(new Path2D(path.getAttribute("d")!));
  for (const dot of mark.querySelectorAll("circle")) {
    ctx.beginPath();
    ctx.arc(Number(dot.getAttribute("cx")), Number(dot.getAttribute("cy")), Number(dot.getAttribute("r")), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  const label = (text: string, x: number, y: number, size: number, weight: number, color: string) => {
    const available = 948 - x;
    const font = (px: number) => `${weight} ${px}px "SpotifyMixUI", "Spotify Mix", Arial, sans-serif`;
    ctx.font = font(size);
    const width = ctx.measureText(text).width;
    if (width > available) ctx.font = font(size * available / width);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y, available);
  };
  label("Lyssna", 176, 139, 68, 750, "#ffffff");
  if (kind === "combined") {
    label("Contributions", 70, 468, 118, 800, "#ffffff");
    label("& Reviews", 70, 591, 118, 800, "#ffffff");
  } else label(playlistTitles[kind], 70, 591, 148, 800, "#ffffff");
  if (avatar) {
    const side = Math.min(avatar.width, avatar.height);
    ctx.save();
    ctx.beginPath();
    ctx.arc(128, 678, 52, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(avatar, (avatar.width - side) / 2, (avatar.height - side) / 2, side, side, 76, 626, 104, 104);
    ctx.restore();
  }
  ctx.textBaseline = "middle";
  label("@" + username.replace(/^@/, ""), avatar ? 202 : 76, 678, 82, 700, accent);
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#ffffff38";
  ctx.fillRect(76, 792, 872, 2);
  label(order, 76, 878, 52, 700, "#ffffff");
  if (filter) label(filter, 76, 948, 45, 500, "#ffffffbf");
}

export async function submissionCover(username: string, order: string, filter: string, kind: Kind, avatarUrl?: string) {
  const avatar = avatarUrl ? await loadAvatar(avatarUrl).catch(ignoreFailure) : undefined;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  try {
    drawSubmissionCover(canvas, username, order, filter, kind, avatar);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.92));
    if (!blob) throw new Error("Couldn't encode playlist artwork.");
    return { file: new File([blob], "lyssna.jpg", { type: "image/jpeg" }), missingAvatar: !!avatarUrl && !avatar };
  } finally {
    avatar?.close();
    canvas.width = canvas.height = 0;
  }
}
