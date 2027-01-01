type Clip = Pick<DOMRect, "top" | "right" | "bottom" | "left">;

function copyTextStyle(style: CSSStyleDeclaration, css: CSSStyleDeclaration) {
  // Variable fonts and OpenType features can prevent shorthand serialization.
  style.font = css.font || `${css.fontStyle} ${css.fontWeight} ${css.fontSize}/${css.lineHeight} ${css.fontFamily}`;
  style.fontVariant = css.fontVariant;
  style.fontVariationSettings = css.fontVariationSettings;
  style.fontFeatureSettings = css.fontFeatureSettings;
  style.direction = css.direction;
  style.letterSpacing = css.letterSpacing;
  style.whiteSpace = css.whiteSpace;
  style.textAlign = css.textAlign;
  style.textShadow = css.textShadow;
  style.textTransform = css.textTransform;
}

// The photo and Canvas shades are generated boxes. They have no child
// node to copy, but losing them changes the contrast behind white labels.
function copyShade(node: Element, layer: HTMLElement, pseudo: "::before" | "::after") {
  const css = getComputedStyle(node, pseudo);
  if (css.content === "none" || css.display === "none" || !css.backgroundImage.includes("gradient(")) return;
  const shade = document.createElement("div");
  shade.style.cssText = `position:absolute;inset:${css.inset};width:${css.width};height:${css.height};
    background:${css.background};z-index:${css.zIndex};opacity:${css.opacity};border-radius:${css.borderRadius}`;
  layer.append(shade);
}

// Capture just the visible pixels for a centered cover. Leave custom
// positions to the browser, preserving the source aspect ratio for them.
function captureFrame(node: HTMLVideoElement | HTMLCanvasElement, box: DOMRect, css: CSSStyleDeclaration) {
  const video = node instanceof HTMLVideoElement;
  const width = video ? node.videoWidth : node.width;
  const height = video ? node.videoHeight : node.height;
  if (!width || !height || (video && node.readyState < 2)) return;
  let fit = css.objectFit;
  const zoom = node.currentCSSZoom || 1;
  if (fit === "scale-down") fit = width * zoom <= box.width && height * zoom <= box.height ? "none" : "contain";
  const cover = Math.max(box.width / width, box.height / height);
  const pixels = window.devicePixelRatio;
  let cropWidth = width, cropHeight = height;
  if ((fit === "cover" || (fit === "none" && cover <= zoom)) && css.objectPosition === "50% 50%" && css.padding === "0px") {
    const scale = fit === "cover" ? cover : zoom;
    cropWidth = Math.min(width, box.width / scale);
    cropHeight = Math.min(height, box.height / scale);
    fit = "fill";
  }
  const ratio = fit === "contain" ? Math.min(box.width / width, box.height / height) : cover;
  const scale = fit === "none" ? 1 : Math.min(1, ratio * pixels);
  const frame = document.createElement("canvas");
  frame.width = Math.max(1, Math.round(fit === "fill" ? Math.min(cropWidth, box.width * pixels) : width * scale));
  frame.height = Math.max(1, Math.round(fit === "fill" ? Math.min(cropHeight, box.height * pixels) : height * scale));
  frame.style.cssText = `display:block;width:100%;height:100%;border-radius:inherit;
    object-fit:${fit};object-position:${css.objectPosition}`;
  const context = frame.getContext("2d");
  if (!context) return;
  try {
    context.drawImage(node, (width - cropWidth) / 2, (height - cropHeight) / 2,
      cropWidth, cropHeight, 0, 0, frame.width, frame.height);
  }
  catch { return; }
  return frame;
}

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
    width:${rect.width / zoom}px;height:${rect.height / zoom}px`;
  const shadow = overlay.attachShadow({ mode: "closed" });
  function copy(node: Element, parent: ShadowRoot | HTMLElement, origin: DOMRect, clip: Clip) {
    if (node.matches("style,script,iframe,link,source")) return;
    const box = node.getBoundingClientRect();
    // A display:contents container has no box, but its children can be visible.
    if ((box.height && (box.bottom <= clip.top || box.top >= clip.bottom)) ||
        (box.width && (box.right <= clip.left || box.left >= clip.right))) return;
    const css = getComputedStyle(node);
    if (css.display === "none" || css.visibility === "hidden") return;
    if (css.display === "contents") {
      for (let child = node.firstElementChild; child; child = child.nextElementSibling)
        copy(child, parent, origin, clip);
      return;
    }
    if (!box.width || !box.height || css.opacity === "0") return;
    const layer = document.createElement("div");
    const style = layer.style;
    style.cssText = `position:absolute;box-sizing:border-box;pointer-events:none;
      left:${(box.left - origin.left) / zoom}px;top:${(box.top - origin.top) / zoom}px;
      width:${box.width / zoom}px;height:${box.height / zoom}px;color:${css.color}`;
    // Only non-inherited defaults can be omitted. Images use the original
    // background clip and origin when the copy adds its artwork.
    const image = node instanceof HTMLImageElement;
    if (image || css.backgroundImage !== "none" || css.backgroundColor !== "rgba(0, 0, 0, 0)")
      style.background = css.background;
    // A transparent grid slot can contain a rounded panel and resize rail.
    // Keep the visible layer's corners, mask and backdrop stacking context.
    if (css.borderRadius !== "0px") style.borderRadius = css.borderRadius;
    if (css.isolation === "isolate") style.isolation = "isolate";
    if (css.maskImage !== "none") style.mask = css.mask;
    if (css.filter !== "none") style.filter = css.filter;
    if (css.backdropFilter !== "none") style.backdropFilter = css.backdropFilter;
    if (node !== panel && css.clipPath !== "none") style.clipPath = css.clipPath;
    if (css.padding !== "0px") style.padding = css.padding;
    if (css.opacity !== "1") style.opacity = css.opacity;
    if (css.textOverflow !== "clip") style.textOverflow = css.textOverflow;
    const cropX = css.overflowX !== "visible";
    const cropY = css.overflowY !== "visible";
    if (cropX) style.overflowX = "clip";
    if (cropY) style.overflowY = "clip";
    if (css.zIndex !== "auto") style.zIndex = css.zIndex;
    parent.append(layer);
    if (image || (node instanceof HTMLVideoElement && node.readyState < 2 && node.poster)) {
      // A failed or still empty image must not start another request on close.
      if (image && !node.naturalWidth) return;
      const source = image ? node.currentSrc || node.src : node.poster;
      if (!source) return;
      style.backgroundImage = `url(${JSON.stringify(source)})`;
      const fit = css.objectFit;
      const natural = fit === "none" || (fit === "scale-down" && image &&
        node.naturalWidth <= box.width / zoom && node.naturalHeight <= box.height / zoom);
      style.backgroundSize = natural ? "auto" : fit === "fill" ? "100% 100%" : fit === "cover" ? "cover" : "contain";
      style.backgroundPosition = css.objectPosition;
      style.backgroundRepeat = "no-repeat";
    } else if (node instanceof HTMLVideoElement || node instanceof HTMLCanvasElement) {
      const frame = captureFrame(node, box, css);
      if (frame) layer.append(frame);
    } else if (node instanceof SVGSVGElement) {
      const icon = node.cloneNode(true) as SVGSVGElement;
      copyTextStyle(style, css);
      icon.style.cssText = `width:100%;height:100%;fill:${css.fill};stroke:${css.stroke}`;
      layer.append(icon);
    } else {
      // Scrolled lists already have viewport-relative child coordinates.
      // Clip them in place without introducing another scrollbar.
      if (cropX || cropY) clip = {
        left: cropX ? Math.max(clip.left, box.left) : clip.left,
        right: cropX ? Math.min(clip.right, box.right) : clip.right,
        top: cropY ? Math.max(clip.top, box.top) : clip.top,
        bottom: cropY ? Math.min(clip.bottom, box.bottom) : clip.bottom,
      };
      const visual = node.matches('[data-testid="track-visual-enhancement"] ~ [aria-hidden="true"]');
      if (visual) copyShade(node, layer, "::before");
      // Child boxes already have absolute geometry. Only read font and
      // text effects on the elements that actually draw the text.
      let text = false;
      for (let child = (node.shadowRoot ?? node).firstChild; child; child = child.nextSibling) {
        if (child instanceof Element) copy(child, layer, box, clip);
        else if (child.nodeType === Node.TEXT_NODE && child.textContent) {
          if (!text) copyTextStyle(style, css);
          text = true;
          layer.append(child.textContent);
        }
      }
      if (visual || node.classList.contains("lyssna-npv-artist-portrait")) copyShade(node, layer, "::after");
    }
  }
  copy(panel, shadow, rect, rect);
  return overlay;
}
