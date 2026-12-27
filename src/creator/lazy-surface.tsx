import { useLayoutEffect, useState } from "react";
import { importModule, unpackText } from "../inline-assets";
export type { CreatorPlayback } from "./surface";

type Editor = typeof import("./surface");
type Props = Parameters<Editor["CreatorSurface"]>[0];

let loaded: Editor | undefined;
let pending: Promise<Editor> | undefined;

async function openEditor(): Promise<Editor> {
  // The single-file build replaces this import with the compressed editor.
  // Let the ES module loader resolve shared state against this same plugin.
  const source: Promise<Editor> | string = import("./surface");
  return typeof source === "string"
    ? importModule<Editor>(await unpackText(source), JSON.stringify(import.meta.url))
    : source;
}

function load() {
  return pending ??= openEditor().then(module => loaded = module).catch(error => {
    pending = undefined;
    throw error;
  });
}

export function CreatorSurface(props: Props) {
  const [editor, setEditor] = useState(() => loaded);
  const { host, close } = props;
  useLayoutEffect(() => {
    if (editor) return;
    let active = true;
    load().then(module => {
      if (active) setEditor(module);
    }, () => {
      if (!active) return;
      close();
      host.notifyError("Could not open TTML Creator.");
    });
    return () => { active = false; };
  }, [editor, host, close]);
  return editor ? <editor.CreatorSurface {...props} /> : null;
}
