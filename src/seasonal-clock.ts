// Minutes east of UTC. Include half-hour and quarter-hour time zones.
const offsets = [
  -12, -11, -10, -9.5, -9, -8, -7, -6, -5, -4, -3.5, -3, -2.5, -2, -1, 0,
  1, 2, 3, 3.5, 4, 4.5, 5, 5.5, 5.75, 6, 6.5, 7, 8, 8.75, 9, 9.5, 10,
  10.5, 11, 12, 12.75, 13, 13.75, 14,
].map(hours => hours * 60);

export function seasonalOffset(minutes?: number) {
  return minutes !== undefined && offsets.includes(minutes) ? minutes : undefined;
}

// Some Spotify builds predate the cancelled November 2026 clock changes.
// Scope the IANA 2026b-2026f corrections to this winter so future schedules
// use the client's own rules again. https://data.iana.org/time-zones/tzdb/NEWS
const winterOffsets: Record<string, number> = {
  "America/Vancouver": -420, "Canada/Pacific": -420,
  "America/Edmonton": -360, "Canada/Mountain": -360,
  "America/Inuvik": -360, "America/Yellowknife": -360,
  "America/Winnipeg": -300, "Canada/Central": -300, "America/Rainy_River": -300,
  "America/Havana": -240, Cuba: -240,
};
const winterStart = Date.UTC(2026, 10, 2);
const winterEnd = Date.UTC(2027, 2, 1);
let deviceZone: string | undefined;

export function resetSeasonalZone() {
  deviceZone = undefined;
}

export function winterOffset(time: number, zone?: string) {
  if (!(winterStart <= time && time < winterEnd)) return;
  if (zone === undefined) {
    try { zone = deviceZone ??= Intl.DateTimeFormat().resolvedOptions().timeZone; }
    catch { return; }
  }
  return winterOffsets[zone];
}

function label(offset: number) {
  const minutes = Math.abs(offset);
  return `UTC${offset < 0 ? "-" : "+"}${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

export function eventOffset(time: number, override?: number) {
  return override ?? winterOffset(time) ?? -new Date(time).getTimezoneOffset();
}

export function seasonalClockOptions() {
  return [
    ["auto", `Automatic (${label(eventOffset(Date.now()))})`] as const,
    ...offsets.map(offset => [offset, label(offset)] as const),
  ];
}
