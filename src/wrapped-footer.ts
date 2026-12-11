export function observeWrappedFooter(footer: HTMLDivElement) {
  const view = footer.parentElement;
  if (!view) return;

  const update = () => view.style.setProperty("--wrapped-lyrics-clearance", `${footer.offsetHeight + 12}px`);
  const resize = new ResizeObserver(update);
  resize.observe(footer, { box: "border-box" });
  update();
  return () => {
    resize.disconnect();
    view.style.removeProperty("--wrapped-lyrics-clearance");
  };
}
