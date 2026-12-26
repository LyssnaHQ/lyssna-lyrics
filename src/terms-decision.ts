import { writeLocal, tryReadLocal } from "./local-storage";
const termsDecisionKey = "lyssna-lyrics.v1.terms-decision";
const termsRevision = "1";

type Decision = "accepted" | "declined";

export function hasTermsDecision(decision: Decision) {
  return tryReadLocal(termsDecisionKey) === `${termsRevision}:${decision}`;
}

export function saveTermsDecision(decision: Decision) {
  writeLocal(termsDecisionKey, `${termsRevision}:${decision}`);
}
