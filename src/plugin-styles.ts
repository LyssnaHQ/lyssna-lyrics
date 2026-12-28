import fontCss from "./fonts/fonts.css?inline";
import sheetFonts from "./fonts/sheet-fonts.css?inline";
import desktopCss from "./lyssna/lyrics.css?inline";
import feedbackCss from "./feedback-notice.css?inline";
import supportCss from "./support-links.css?inline";
import toggleCss from "./lyssna/toggle.css?inline";
import settingsCss from "./lyssna/settings.css?inline";
import ttmlCss from "./lyssna/load-ttml.css?inline";
import sidebarCss from "./sidebar.css?inline";
import whatsNewCss from "./whats-new.css?inline";
import viewCss from "./view.css?inline";
import dropdownCss from "./dropdown.css?inline";
import meterCss from "./creator/recording-meter.css?inline";
import scrollbars from "./scrollbars.css?inline";
import windowDragCss from "./window-drag.css?inline";

// Preserve cascade order across the document and the separate shadow roots.
// Each common stylesheet only needs one entry in the compressed assets.
export const meterStyles = toggleCss + meterCss;

function style(page: Document, sheets: string[]) {
  const element = page.createElement("style");
  element.textContent = sheets.join("\n");
  return element;
}

// Review adds its content styles when the panel loads. What's New
// shares the frame, list and menus and can open independently.
export function sidebarStyles(review: boolean) {
  return style(document, review ? [feedbackCss + sidebarCss] : [sidebarCss, whatsNewCss, scrollbars]);
}

// Font faces belong to the document, including each detached window.
// Lyrics shadow roots inherit those faces and need only the layout rules.
export function installStyles(page: Document) {
  const fonts = style(page, [fontCss, sheetFonts]);
  const layout = style(page, [
    desktopCss, supportCss + toggleCss + settingsCss, ttmlCss, meterStyles, feedbackCss + viewCss,
    scrollbars, windowDragCss, dropdownCss,
  ]);
  page.head.append(fonts, layout);
  return {
    lyrics: () => layout.cloneNode(true),
    remove() {
      layout.remove();
      fonts.remove();
    },
  };
}
