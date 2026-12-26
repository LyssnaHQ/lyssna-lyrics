import fontCss from "./fonts/fonts.css?inline";
import sheetFonts from "./fonts/sheet-fonts.css?inline";
import desktopCss from "./lyssna/lyrics.css?inline";
import settingsCss from "./lyssna/settings.css?inline";
import ttmlCss from "./lyssna/load-ttml.css?inline";
import reviewCss from "./creator/review.css?inline";
import whatsNewCss from "./whats-new.css?inline";
import viewCss from "./view.css?inline";
import dropdownCss from "./dropdown.css?inline";
import meterCss from "./creator/recording-meter.css?inline";
import scrollbars from "./scrollbars.css?inline";
import windowDragCss from "./window-drag.css?inline";

function style(page: Document, sheets: string[]) {
  const element = page.createElement("style");
  element.textContent = sheets.join("\n");
  return element;
}

export function sidebarStyles() {
  return style(document, [reviewCss, whatsNewCss, scrollbars, dropdownCss]);
}

// Font faces belong to the document, including each detached window.
// Lyrics shadow roots inherit those faces and need only the layout rules.
export function installStyles(page: Document) {
  const fonts = style(page, [fontCss, sheetFonts]);
  const layout = style(page, [desktopCss, settingsCss, ttmlCss, meterCss, viewCss, scrollbars, windowDragCss, dropdownCss]);
  page.head.append(fonts, layout);
  return {
    lyrics: () => layout.cloneNode(true),
    remove() {
      layout.remove();
      fonts.remove();
    },
  };
}
