import { lyssnaLogo } from "./host";

async function loadAvatar(url: string) {
  // The account header caches a plain <img> response without CORS headers.
  // Keep the canvas-readable response separate, including across restarts.
  const source = new URL(url);
  if (source.origin === "https://api.lyssna.org") source.searchParams.set("cover", "1");
  const response = await fetch(source, { mode: "cors", credentials: "omit", signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("Avatar unavailable.");
  return createImageBitmap(await response.blob());
}

function drawSubmissionCover(canvas: HTMLCanvasElement, username: string, order: string, minor: boolean, avatar?: ImageBitmap) {
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Canvas unavailable.");
  ctx.setTransform(canvas.width / 1024, 0, 0, canvas.height / 1024, 0, 0);
  const background = ctx.createRadialGradient(895, 115, 10, 895, 115, 1024);
  background.addColorStop(0, "#19654f");
  background.addColorStop(0.62, "#0c2826");
  background.addColorStop(1, "#091415");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 1024, 1024);

  // Record grooves, with a brighter rim and a small center label.
  const circle = (radius: number) => {
    ctx.beginPath();
    ctx.arc(885, 104, radius, 0, Math.PI * 2);
  };
  ctx.lineWidth = 2;
  for (let i = 0; i < 14; i++) {
    circle(116 + i * 18);
    ctx.strokeStyle = i === 13 ? "#93ffd961" : "#93ffd922";
    ctx.stroke();
  }
  circle(88);
  ctx.fillStyle = "#61f5b9";
  ctx.fill();
  circle(15);
  ctx.fillStyle = "#0a2520";
  ctx.fill();

  const mark = new DOMParser().parseFromString(lyssnaLogo, "image/svg+xml");
  ctx.save();
  ctx.translate(66, 68);
  ctx.scale(4, 4);
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.strokeStyle = "#61f5b9";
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
  label("Submissions", 70, 591, 148, 800, "#ffffff");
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
  label("@" + username.replace(/^@/, ""), avatar ? 202 : 76, 678, 82, 700, "#61f5b9");
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#ffffff38";
  ctx.fillRect(76, 792, 872, 2);
  label(order, 76, 878, 52, 700, "#ffffff");
  label(minor ? "All contributions" : "Originals + 10% or more", 76, 948, 45, 500, "#b9d5cd");
}

export async function submissionCover(username: string, order: string, minor: boolean, avatarUrl?: string) {
  const avatar = avatarUrl ? await loadAvatar(avatarUrl).catch(() => undefined) : undefined;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  try {
    drawSubmissionCover(canvas, username, order, minor, avatar);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.92));
    if (!blob) throw new Error("Couldn't encode playlist artwork.");
    return { file: new File([blob], "lyssna.jpg", { type: "image/jpeg" }), missingAvatar: !!avatarUrl && !avatar };
  } finally {
    avatar?.close();
    canvas.width = canvas.height = 0;
  }
}
