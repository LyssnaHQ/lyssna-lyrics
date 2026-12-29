import { createElement, useLayoutEffect, useState, type ComponentType } from "react";
import type { Host } from "./host";
import { preloadHiddenPanel } from "./hidden-panel";
import { scriptUrl } from "./inline-assets";
import { linkPanel, panelSource } from "./panel-source";

type PanelProps = { host: Host } & ({ close(): void } | { active: boolean; onClose(): void });

type Panels<P> = { [K in keyof P]: ComponentType<P[K]> };

// The build replaces each import with compressed source. Panels in the
// same module share both the first request and the loaded module.
function lazyPanels<P extends Record<string, PanelProps>>(
  load: () => Promise<Panels<P>> | (() => Uint8Array<ArrayBuffer>),
) {
  type Panel = Panels<P>;
  let loaded: Panel | undefined;
  let pending: Promise<Panel> | undefined;
  let preload = import.meta.env.LYSSNA_PRIVATE_PANELS ? preloadHiddenPanel(load()) : undefined;

  async function open(): Promise<Panel> {
    let panel;
    if (preload) panel = await preload();
    else {
      const source = load();
      if (typeof source !== "function") return source;
      panel = panelSource(source());
    }
    // Snapshot the full panel before another read can reuse the output
    // buffer. Don't begin any imports if Blob creation fails partway.
    const urls: string[] = [];
    try {
      linkPanel(panel, urls, scriptUrl, import.meta.resolve);
      const modules = await Promise.all(urls.map(url => import(/* @vite-ignore */ url)));
      return modules.at(-1) as Panel;
    } finally {
      for (const url of urls) URL.revokeObjectURL(url);
    }
  }

  function request() {
    return pending ??= open().then(module => {
      if (import.meta.env.LYSSNA_PRIVATE_PANELS) preload = undefined;
      return loaded = module;
    }).catch(error => {
      pending = undefined;
      throw error;
    });
  }

  return function component<K extends keyof P>(name: K, title: string) {
    return function LazyPanel(props: P[K]) {
      const [panel, setPanel] = useState(() => loaded);
      const { host } = props;
      // A closed review sidebar stays mounted. Ignore a pending failure
      // after it has been hidden, and retry when the user reopens it.
      const close = "close" in props ? props.close : props.active ? props.onClose : undefined;
      useLayoutEffect(() => {
        if (panel || !close) return;
        let active = true;
        request().then(module => {
          if (active) setPanel(module);
        }, () => {
          if (!active) return;
          close();
          host.notifyError(`Could not open ${title}.`);
        });
        return () => { active = false; };
      }, [panel, host, close]);
      return panel ? createElement(panel[name], props) : null;
    };
  };
}

const dialogs = lazyPanels(() => import("./local-dialogs"));
export const SettingsPanel = dialogs("SettingsPanel", "settings");
export const LoadTtml = dialogs("LoadTtml", "Load TTML");

export const CreatorSurface = lazyPanels(() => import("./creator/surface"))("CreatorSurface", "TTML Creator");
export const ReviewPanel = lazyPanels(() => import("./creator/review-panel"))("ReviewPanel", "the review sidebar");
export const WrappedView = lazyPanels(() => import("./wrapped-view"))("WrappedView", "Wrapped");
