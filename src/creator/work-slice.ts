export function yieldForInput() {
  const scheduler = (globalThis as { scheduler?: { yield?(): Promise<void> } }).scheduler;
  return scheduler?.yield?.() ?? new Promise<void>(resolve => setTimeout(resolve, 0));
}

// Check elapsed time between chunks. Only allocate a promise when yielding,
// and start the next slice after the host has had a chance to process input.
export function workSlice(milliseconds: number) {
  let deadline = performance.now() + milliseconds;
  return () => {
    if (performance.now() < deadline) return;
    return yieldForInput().then(() => { deadline = performance.now() + milliseconds; });
  };
}
