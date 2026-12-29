// Adapted from @kawarp/core 1.4.0 by Better Lyrics. See LICENSE.
// Share only in-flight cover loads. Each surface uploads into its own
// WebGL context synchronously before the bitmap is closed.
const pending = new Map();

async function decode(src, task) {
    const { signal } = task.controller;
    let image;
    try {
        const response = await fetch(src, { mode: "cors", signal });
        if (response.ok) {
            const blob = await response.blob();
            if (!signal.aborted) image = await createImageBitmap(blob);
        }
    } catch {
        // Try an image element when fetch or bitmap decoding fails.
    }
    if (!image && !signal.aborted) {
        try {
            image = await new Promise(resolve => {
                const img = new Image();
                img.crossOrigin = "anonymous";
                img.onload = () => resolve(img);
                img.onerror = () => {
                    // Preserve the failure even if the view cancels immediately.
                    task.error = new Error(`Failed to load image: ${src}`);
                    resolve();
                };
                signal.onabort = () => {
                    img.removeAttribute("src");
                    resolve();
                };
                img.src = src;
            });
        } catch (cause) {
            task.error = cause;
        }
    }
    // A canceled bitmap can arrive after a new request for the same URL.
    if (!signal.aborted) {
        pending.delete(src);
        for (const done of task.views) done(image, task.error);
        task.views.clear();
    }
    image?.close?.();
}

export function requestCover(src, done) {
    let task = pending.get(src);
    if (!task) {
        task = { controller: new AbortController(), views: new Set() };
        pending.set(src, task);
    }
    task.views.add(done);
    if (task.views.size === 1) void decode(src, task);
    return () => {
        task.views.delete(done);
        done(null, task.error);
        if (task.views.size) return;
        pending.delete(src);
        task.controller.abort();
    };
}
