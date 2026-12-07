import noticeCss from "./release-notices.css?inline";
import scrollbars from "./scrollbars.css?inline";
import windowDragCss from "./window-drag.css?inline";

export function noticeSurface(document: Document = window.document) {
  const mount = document.createElement("div");
  mount.className = "lyssna-rewrite-release-notices";
  const shadow = mount.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = `${noticeCss}\n${scrollbars}\n${windowDragCss}`;
  const container = document.createElement("div");
  shadow.append(style, container);
  return { mount, container };
}
