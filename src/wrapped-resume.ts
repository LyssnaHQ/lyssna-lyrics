import { lyssnaLogo } from "./host";
import { playbarSelectors } from "./playbar-controls";

// Only a recap that has started can be suspended. Keep these controls
// in the Wrapped panel and reuse them across suspensions of the same recap.
export function createWrappedResume(resume: () => void, close: () => void) {
  const resumeControls = document.createElement("div");
  resumeControls.className = "lyssna-wrapped-resume";
  resumeControls.setAttribute("role", "group");
  resumeControls.setAttribute("aria-label", "Suspended Wrapped");
  const resumeButton = document.createElement("button");
  resumeButton.type = "button";
  resumeButton.className = "lyssna-wrapped-resume-open";
  resumeButton.innerHTML = `${lyssnaLogo}<span>Resume Wrapped</span>`;
  const dismissButton = document.createElement("button");
  dismissButton.type = "button";
  dismissButton.className = "lyssna-wrapped-resume-close";
  dismissButton.setAttribute("aria-label", "Close Wrapped");
  dismissButton.title = "Close Wrapped";
  dismissButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m18 6-12 12M6 6l12 12"/></svg>';
  resumeControls.append(resumeButton, dismissButton);
  resumeButton.addEventListener("click", resume);
  dismissButton.addEventListener("click", close);

  let resumePlaybar: Element | null = null;
  const resumeSize = new ResizeObserver(placeResume);

  function placeResume() {
    const bounds = resumePlaybar?.getBoundingClientRect();
    if (bounds && bounds.height > 0) {
      resumeControls.style.setProperty("--wrapped-playbar-offset", `${Math.max(0, window.innerHeight - bounds.top)}px`);
    } else {
      resumeControls.style.removeProperty("--wrapped-playbar-offset");
    }
  }

  function sync() {
    const bar = document.querySelector(playbarSelectors.bar);
    if (resumePlaybar !== bar) {
      resumeSize.disconnect();
      resumePlaybar = bar;
      if (bar) resumeSize.observe(bar);
    }
    placeResume();
  }

  function hide() {
    resumeSize.disconnect();
    resumePlaybar = null;
    window.removeEventListener("resize", placeResume);
    resumeControls.remove();
  }

  return {
    show() {
      document.body.append(resumeControls);
      sync();
      window.addEventListener("resize", placeResume);
    },
    sync,
    hide,
    dispose() {
      hide();
      resumeButton.removeEventListener("click", resume);
      dismissButton.removeEventListener("click", close);
    },
  };
}
