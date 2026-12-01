import React, { useMemo, type Context, type ReactNode } from "react";
import { whatsNewBell } from "./whats-new-topbar";

type RemoteConfig = { getValue?: unknown; toBuilder?: unknown };
type ProviderContext = Context<unknown> & { _currentValue?: RemoteConfig };
type Fiber = {
  tag?: number;
  type?: ProviderContext & { _context?: ProviderContext };
  memoizedProps?: { value?: RemoteConfig };
  return?: Fiber;
};

function spotifyMenuProviders() {
  const bell = document.querySelector(whatsNewBell);
  const fields = bell as unknown as Record<string, unknown> | null;
  const key = fields && Object.keys(fields).find(name => name.startsWith("__reactFiber$"));
  const providers: { context: ProviderContext; value: RemoteConfig }[] = [];
  for (let fiber = key && fields ? fields[key] as Fiber | undefined : undefined; fiber; fiber = fiber.return) {
    if (fiber.tag !== 10) continue;
    const context = fiber.type?._context ?? fiber.type;
    const value = fiber.memoizedProps?.value;
    if (context?.Provider && typeof context._currentValue?.toBuilder === "function" && typeof value?.getValue === "function") {
      providers.push({ context, value });
    }
  }
  return providers;
}

export function SpotifyReleaseMenuScope({ children }: { children: ReactNode }) {
  // Stock menus expect Spotify's configuration context. The sidebar has its own React root.
  const providers = useMemo(spotifyMenuProviders, []);
  return providers.reduce<ReactNode>((child, { context: { Provider }, value }) => <Provider value={value}>{child}</Provider>, children);
}

export class SpotifyReleaseMenuBoundary extends React.Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}
