export function downloadBlob(blob: Blob, filename: string, page = document, lifetime = 30_000) {
  const link = page.createElement("a");
  const url = URL.createObjectURL(blob);
  try {
    link.href = url;
    link.download = filename;
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), lifetime);
  }
}

export function downloadStoredFile(blob: Blob, name: string, extension: string) {
  downloadBlob(blob, `${name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim().slice(0, 160) || "Lyssna export"}.${extension}`);
}
