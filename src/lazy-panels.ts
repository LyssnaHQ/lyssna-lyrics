import { createElement, useLayoutEffect, useState, type ComponentType } from "react";
import type { Host } from "./host";
import { panelSource } from "./panel-source";
import { importModule, unpackText } from "./inline-assets";

type PanelProps = { host: Host } & ({ close(): void } | { active: boolean; onClose(): void });

// The build replaces the import with compressed source. Let the native ES
// module loader resolve shared bindings against this same plugin.
function lazyPanel<K extends string, P extends PanelProps>(
  load: () => Promise<Record<K, ComponentType<P>>> | string, name: K, title: string,
) {
  type Panel = Record<K, ComponentType<P>>;
  let loaded: Panel | undefined;
  let pending: Promise<Panel> | undefined;

  async function open(): Promise<Panel> {
    const source = load();
    if (typeof source !== "string") return source;
    const { body, imports } = panelSource(await unpackText(source));
    return importModule<Panel>(body, imports + JSON.stringify(import.meta.url));
  }

  function request() {
    return pending ??= open().then(module => loaded = module).catch(error => {
      pending = undefined;
      throw error;
    });
  }

  return function LazyPanel(props: P) {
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
}

export const CreatorSurface = lazyPanel(() => import("./creator/surface"), "CreatorSurface", "TTML Creator");
export const SettingsPanel = lazyPanel(() => import("./settings-panel"), "SettingsPanel", "settings");
export const ReviewPanel = lazyPanel(() => import("./creator/review-panel"), "ReviewPanel", "the review sidebar");
export const WrappedView = lazyPanel(() => import("./wrapped-view"), "WrappedView", "Wrapped");
