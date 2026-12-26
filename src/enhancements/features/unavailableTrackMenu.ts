import { focusWithoutScroll } from "../../focus";
import { cancelEvent, preventDefault } from "../../listen";
import { rowSelector, spotifyTrackRow } from "../trackRows";
import { isElementVisible, menuSelectors } from "../dom";

type CopyAction = { label: string; copy(uri: string): void; enabled(uri: string): boolean };

function unavailableTrack(target: Element) {
  const row = target.closest<HTMLElement>(rowSelector);
  const track = row && spotifyTrackRow(row);
  if (track && track.unavailable) return track;
}

const visibleMenus = () => Array.from(document.querySelectorAll<HTMLElement>(menuSelectors.root)).filter(isElementVisible);

export function startUnavailableTrackMenu(actions: CopyAction[]) {
  let close: (() => void) | undefined;
  let openUri: string | undefined;
  let pending: number | undefined;
  let previousMenus: Map<HTMLElement, Element | null> | undefined;
  const nativeOpened = () => !!previousMenus && visibleMenus().some(menu =>
    menu.childElementCount > 0 && previousMenus?.get(menu) !== menu.firstElementChild,
  );

  function dismiss() {
    window.clearTimeout(pending);
    previousMenus = undefined;
    openUri = undefined;
    close?.();
  }

  document.addEventListener("contextmenu", event => {
    dismiss();
    if (!(event.target instanceof Element)) return;
    if (event.target.closest("input, textarea, [contenteditable='true']")) return;
    const target = unavailableTrack(event.target);
    if (!target || !actions.some(action => action.enabled(target.uri))) return;

    previousMenus = new Map(visibleMenus().map(menu => [menu, menu.firstElementChild]));
    // Give Spotify's menu first chance to open. This prevents the browser's
    // default menu from covering the track actions when Spotify has no rows.
    preventDefault(event);
    const { clientX, clientY } = event;
    pending = window.setTimeout(() => {
      if (nativeOpened() || !target.row.isConnected) return;
      const available = actions.filter(action => action.enabled(target.uri));
      if (!available.length) return;

      const menu = document.createElement("div");
      menu.className = "lyssna-unavailable-track-menu";
      menu.setAttribute("role", "menu");
      menu.setAttribute("aria-label", "Copy/Share");
      openUri = target.uri;

      const session = new AbortController();
      const options = { capture: true, signal: session.signal };
      close = () => {
        session.abort();
        menu.remove();
        close = undefined;
      };
      const buttons = available.map(({ label, copy }) => {
        const button = document.createElement("button");
        button.type = "button";
        button.setAttribute("role", "menuitem");
        button.textContent = label;
        button.addEventListener("click", () => {
          dismiss();
          copy(target.uri);
        });
        menu.append(button);
        return button;
      });
      document.body.append(menu);
      const rowBounds = target.row.getBoundingClientRect();
      const x = clientX || rowBounds.left;
      const y = clientY || rowBounds.bottom;
      menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - menu.offsetWidth - 4))}px`;
      menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - menu.offsetHeight - 4))}px`;
      focusWithoutScroll(buttons[0]);

      document.addEventListener("pointerdown", event => {
        if (!event.composedPath().includes(menu)) dismiss();
      }, options);
      window.addEventListener("scroll", dismiss, options);
      window.addEventListener("resize", dismiss, options);
      window.addEventListener("blur", dismiss, options);
      menu.addEventListener("keydown", event => {
        if (event.key === "Tab") { dismiss(); return; }
        if (event.key === "Escape") {
          cancelEvent(event);
          dismiss();
          focusWithoutScroll(target.row.closest<HTMLElement>("[tabindex]"));
          return;
        }
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        cancelEvent(event);
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const step = event.key === "ArrowDown" ? 1 : -1;
        buttons[(index + step + buttons.length) % buttons.length]?.focus();
      });
    }, 120);
  }, true);

  return () => {
    const uri = openUri;
    if ((uri && !actions.some(action => action.enabled(uri))) || nativeOpened()) dismiss();
  };
}
