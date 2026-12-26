const termsDecisionKey = "lyssna-lyrics.v1.terms-decision";
const termsRevision = "1";

type Decision = "accepted" | "declined";

export function hasTermsDecision(decision: Decision) {
  try { return localStorage.getItem(termsDecisionKey) === `${termsRevision}:${decision}`; }
  catch { return false; }
}

export function saveTermsDecision(decision: Decision) {
  localStorage.setItem(termsDecisionKey, `${termsRevision}:${decision}`);
}
