import { isString } from "./value-types";
import { removeLocal, readLocalJson, writeLocalJson } from "./local-storage";
type SidebarDetail = { id: string; fromFeedback?: boolean };
type SidebarSection = "review" | "sync-feedback";
const submissionId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

function locationKey(section: SidebarSection, account: string, actingAs?: string) {
  return `lyssna-lyrics.sidebar.${section}.${account}${actingAs ? `.${actingAs}` : ""}`;
}

export function readSidebarDetail(section: SidebarSection, account?: string, actingAs?: string): SidebarDetail | undefined {
  if (!account) return;
  try {
    const saved = readLocalJson(locationKey(section, account, actingAs));
    if (isString(saved?.id) && submissionId.test(saved.id)) {
      return { id: saved.id, fromFeedback: saved.fromFeedback === true };
    }
  } catch { /* Open the list when storage is unavailable. */ }
}

export function saveSidebarDetail(section: SidebarSection, account?: string, detail?: SidebarDetail, actingAs?: string) {
  if (!account) return;
  try {
    const key = locationKey(section, account, actingAs);
    if (detail) writeLocalJson(key, detail);
    else removeLocal(key);
  } catch { /* Navigation still works for this visit. */ }
}
