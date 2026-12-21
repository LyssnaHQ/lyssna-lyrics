const hour = 3_600_000;

// Resolve the offset on New Year's Day so southern summer time is included.
const cities: [string, string][] = [
  ["Pacific/Kiritimati", "Kiritimati"], ["Pacific/Chatham", "Chatham Islands"],
  ["Pacific/Auckland", "Auckland"], ["Pacific/Fiji", "Suva"],
  ["Australia/Sydney", "Sydney"], ["Australia/Melbourne", "Melbourne"],
  ["Australia/Adelaide", "Adelaide"], ["Australia/Brisbane", "Brisbane"],
  ["Australia/Darwin", "Darwin"], ["Asia/Tokyo", "Tokyo"], ["Asia/Seoul", "Seoul"],
  ["Australia/Eucla", "Eucla"], ["Asia/Shanghai", "Shanghai"], ["Asia/Singapore", "Singapore"],
  ["Asia/Bangkok", "Bangkok"], ["Asia/Jakarta", "Jakarta"], ["Asia/Yangon", "Yangon"],
  ["Asia/Dhaka", "Dhaka"], ["Asia/Kathmandu", "Kathmandu"], ["Asia/Kolkata", "Mumbai, Delhi"],
  ["Asia/Karachi", "Karachi"], ["Asia/Kabul", "Kabul"], ["Asia/Dubai", "Dubai"],
  ["Asia/Tehran", "Tehran"], ["Europe/Moscow", "Moscow"], ["Europe/Istanbul", "Istanbul"],
  ["Africa/Cairo", "Cairo"], ["Europe/Athens", "Athens"], ["Europe/Paris", "Paris"],
  ["Europe/Berlin", "Berlin"], ["Europe/London", "London"], ["Europe/Lisbon", "Lisbon"],
  ["Atlantic/Azores", "Ponta Delgada"], ["Atlantic/Cape_Verde", "Praia"],
  ["America/Nuuk", "Nuuk"], ["America/Noronha", "Fernando de Noronha"],
  ["America/Sao_Paulo", "São Paulo, Rio"], ["America/St_Johns", "St. John's"],
  ["America/Caracas", "Caracas"], ["America/Halifax", "Halifax"],
  ["America/New_York", "New York"], ["America/Toronto", "Toronto"],
  ["America/Chicago", "Chicago"], ["America/Mexico_City", "Mexico City"],
  ["America/Denver", "Denver"], ["America/Phoenix", "Phoenix"],
  ["America/Los_Angeles", "Los Angeles"], ["America/Vancouver", "Vancouver"],
  ["America/Anchorage", "Anchorage"], ["Pacific/Marquesas", "Taiohae"],
  ["Pacific/Honolulu", "Honolulu"], ["Pacific/Pago_Pago", "Pago Pago"],
  ["Pacific/Niue", "Alofi"], ["Etc/GMT+12", "Baker, Howland"],
];

export function worldMidnights(year: number, utc: number) {
  if (!utc) return [];
  const groups = new Map<number, string[]>();
  for (const [timeZone, name] of cities) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
        .formatToParts(Date.UTC(year, 0, 1));
      const offset = parts.find(part => part.type === "timeZoneName")?.value;
      if (!offset) continue;
      const instant = Date.parse(year + "-01-01T00:00:00" + (offset.slice(3) || "Z"));
      if (!Number.isFinite(instant)) continue;
      const time = utc + (instant - Date.UTC(year, 0, 1));
      const names = groups.get(time) ?? [];
      names.push(name);
      groups.set(time, names);
    } catch {
      // Older Spotify runtimes may lack an individual IANA zone.
    }
  }
  // Preserve hourly celebrations even if the runtime lacks a zone.
  for (let offset = 14; offset >= -12; offset--) {
    const time = utc - offset * hour;
    if (!groups.has(time)) groups.set(time, ["UTC" + (offset >= 0 ? "+" : "") + offset]);
  }
  return [...groups].sort(([a], [b]) => a - b).map(([time, names]) => ({ time, cities: names.join(", ") }));
}
