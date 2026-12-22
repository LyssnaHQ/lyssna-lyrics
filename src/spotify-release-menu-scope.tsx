import React, { useMemo, type Context, type ReactNode } from "react";
import { whatsNewBell } from "./whats-new-topbar";

type Fiber = {
  tag?: number;
  type?: Context<unknown> & { _context?: Context<unknown> };
  memoizedProps?: { value?: unknown };
  return?: Fiber;
};

function spotifyMenuProviders() {
  const bell = document.querySelector(whatsNewBell);
  const fields = bell as unknown as Record<string, unknown> | null;
  const key = fields && Object.keys(fields).find(name => name.startsWith("__reactFiber$"));
  const providers: { context: Context<unknown>; value: unknown }[] = [];
  for (let fiber = key && fields ? fields[key] as Fiber | undefined : undefined; fiber; fiber = fiber.return) {
    if (fiber.tag !== 10) continue;
    const context = fiber.type?._context ?? fiber.type;
    const props = fiber.memoizedProps;
    if (context?.Provider && props && Object.hasOwn(props, "value")) {
      providers.push({ context, value: props.value });
    }
  }
  return providers;
}

const NativeMenuAvailable = React.createContext(false);

export const useSpotifyReleaseMenu = () => React.useContext(NativeMenuAvailable);

export function SpotifyReleaseMenuScope({ active, children }: { active: boolean; children: ReactNode }) {
  // Spotify's menus read the platform, registry, and other providers from the app root.
  // Keep those values when rendering inside the sidebar's separate root.
  const providers = useMemo(spotifyMenuProviders, [active]);
  return providers.reduce<ReactNode>((child, { context: { Provider }, value }) => <Provider value={value}>{child}</Provider>,
    <NativeMenuAvailable.Provider value={providers.length > 0}>{children}</NativeMenuAvailable.Provider>);
}

export class SpotifyReleaseMenuBoundary extends React.Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}
