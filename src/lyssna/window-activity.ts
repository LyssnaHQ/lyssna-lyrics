import { createChangeListeners } from "../change-listeners";

/** Whether the desktop window is minimized or focused, as reported by Rust. */
export interface WindowActivity {
  minimized: boolean;
  focused: boolean;
}

let current: WindowActivity = { minimized: false, focused: true };
const listeners = createChangeListeners();

export const windowActivity = () => current;

export function setWindowActivity(next: WindowActivity) {
  if (next.minimized === current.minimized && next.focused === current.focused)
    return;
  current = { minimized: next.minimized, focused: next.focused };
  listeners.notify();
}

export const onWindowActivity = listeners.subscribe;
