import { useMemo } from "react";
import { enabledSources, type LyricSource } from "./lyric-sources";
import type { Settings } from "./settings";

// Live settings replace these arrays on edits. Use the resulting string
// as the effect dependency so unrelated preference saves do not reload lyrics.
export function useSourceOrder({ lyrics_source_order, lyrics_sources_disabled }: Settings) {
  return useMemo(
    () => enabledSources({ lyrics_source_order, lyrics_sources_disabled }).join(","),
    [lyrics_source_order, lyrics_sources_disabled],
  );
}

export function sourcesFromOrder(order: string): LyricSource[] {
  return order ? order.split(",") as LyricSource[] : [];
}
