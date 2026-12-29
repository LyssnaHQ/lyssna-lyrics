// Adapted from @kawarp/core 1.4.0 by Better Lyrics. See LICENSE.
// Share only in-flight cover loads. A view waiting for shaders can
// use the same bitmap without delaying uploads to other contexts.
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
        // Cancellation can still remove a view after decoding, right up
        // until that view starts uploading. Keep the bitmap alive meanwhile.
        let uploads;
        const upload = view => {
            if (task.views.delete(view)) view.done(image, task.error);
        };
        for (const view of task.views) {
            const ready = image && view.engine.pendingShaders;
            if (ready) (uploads ??= []).push(ready.then(() => upload(view)));
            else upload(view);
        }
        if (uploads) await Promise.all(uploads);
    }
    image?.close?.();
}

export function requestCover(src, engine, done) {
    let task = pending.get(src);
    if (!task) {
        task = { controller: new AbortController(), views: new Set() };
        pending.set(src, task);
    }
    const view = { engine, done };
    task.views.add(view);
    if (task.views.size === 1) void decode(src, task);
    return () => {
        if (!task.views.delete(view)) return;
        done(null, task.error);
        // A later request may already be fetching the same URL.
        if (task.views.size || pending.get(src) !== task) return;
        pending.delete(src);
        task.controller.abort();
    };
}
