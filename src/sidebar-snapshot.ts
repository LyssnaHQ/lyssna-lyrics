// Spotify unmounts the sidebar before delivering the new grid dimensions.
// Keep a noninteractive visual copy, isolated from Spotify's DOM queries.
// Only copy visible boxes. Never mount another player, iframe or control.
export function capturePanel(panel: HTMLElement, offset = 0) {
  const rect = panel.getBoundingClientRect();
  const overlay = document.createElement("div");
  const zoom = panel.currentCSSZoom || 1;
  const parentZoom = document.body.currentCSSZoom || 1;
  overlay.inert = true;
  overlay.style.cssText = `position:fixed;pointer-events:none;overflow:hidden;z-index:10000;
    zoom:${zoom / parentZoom};top:${rect.top / zoom}px;left:${(rect.left - offset) / zoom}px;
    width:${rect.width / zoom}px;height:${rect.height / zoom}px;
    background:var(--spice-card,#121212);border-radius:8px`;
  const shadow = overlay.attachShadow({ mode: "closed" });
  function copy(node: Element, parent: ShadowRoot | HTMLElement, origin: DOMRect) {
    if (node.matches("style,script,iframe,link,source")) return;
    const box = node.getBoundingClientRect();
    // A display:contents container has no box, but its children can be visible.
    if (box.height && (box.bottom <= rect.top || box.top >= rect.bottom)) return;
    const css = getComputedStyle(node);
    if (css.display === "none" || css.visibility === "hidden") return;
    if (css.display === "contents") {
      for (const child of node.children) copy(child, parent, origin);
      return;
    }
    if (!box.width || !box.height) return;
    const layer = document.createElement("div");
    layer.style.cssText = `position:absolute;box-sizing:border-box;pointer-events:none;
      left:${(box.left - origin.left) / zoom}px;top:${(box.top - origin.top) / zoom}px;
      width:${box.width / zoom}px;height:${box.height / zoom}px`;
    for (const key of ["background", "border-radius", "opacity", "color", "font", "letter-spacing",
      "white-space", "text-align", "text-overflow", "overflow", "padding", "z-index"])
      layer.style.setProperty(key, css.getPropertyValue(key));
    parent.append(layer);
    if (node instanceof HTMLImageElement) {
      layer.style.backgroundImage = `url(${JSON.stringify(node.currentSrc || node.src)})`;
      layer.style.backgroundSize = css.objectFit === "contain" ? "contain" : "cover";
      layer.style.backgroundPosition = "center";
      layer.style.backgroundRepeat = "no-repeat";
    } else if (node instanceof HTMLVideoElement || node instanceof HTMLCanvasElement) {
      const frame = document.createElement("canvas");
      frame.width = box.width;
      frame.height = box.height;
      frame.style.cssText = "width:100%;height:100%";
      if (node instanceof HTMLCanvasElement ? node.width && node.height : node.readyState >= 2)
        frame.getContext("2d")?.drawImage(node, 0, 0, frame.width, frame.height);
      layer.append(frame);
    } else if (node instanceof SVGSVGElement) {
      const icon = node.cloneNode(true) as SVGSVGElement;
      icon.style.cssText = `width:100%;height:100%;fill:${css.fill};stroke:${css.stroke}`;
      layer.append(icon);
    } else {
      for (const child of (node.shadowRoot ?? node).childNodes) {
        if (child instanceof Element) copy(child, layer, box);
        else if (child.nodeType === Node.TEXT_NODE) layer.append(child.textContent ?? "");
      }
    }
  }
  copy(panel, shadow, rect);
  return overlay;
}
