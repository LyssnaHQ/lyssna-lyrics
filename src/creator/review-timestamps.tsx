import type { ReactNode } from "react";
import { reviewLink } from "../review-link-policy";

const timestampPattern = /(?<![\d:])(?:\d{1,3}:)?\d{1,3}:[0-5]\d(?:[.,]\d{1,3})?(?![\d:])/g;
const urlPattern = /(\bhttps?:\/\/[^\s<>"`]+)/i;
const linksOnly = new RegExp(urlPattern, "gi");
const linksAndTimes = new RegExp(`${urlPattern.source}|${timestampPattern.source}`, "gi");

export const hasReviewLink = (body: string) => urlPattern.test(body);

const pairs = [["(", ")"], ["[", "]"], ["{", "}"]];
function skipPunctuation(text: string, end: number) {
  while (end && ".,!?;:'’”".includes(text[end - 1])) end--;
  return end;
}

function linkText(token: string) {
  let end = skipPunctuation(token, token.length);
  for (const [open, close] of pairs) {
    if (token[end - 1] !== close) continue;
    // Count unmatched closers once, even with punctuation between them.
    let extra = 0;
    for (let i = 0; i < end; i++) {
      if (token[i] === close) extra++;
      else if (token[i] === open) extra--;
    }
    while (extra > 0 && token[end - 1] === close) {
      end = skipPunctuation(token, end - 1);
      extra--;
    }
  }
  return token.slice(0, end);
}

export function TimestampText({ body, seek, links, policy }: {
  body: string; seek?: (ms: number) => void; links?: boolean; policy?: Parameters<typeof reviewLink>[1];
}) {
  if ((!seek && !links) || !body.includes(":")) return body;
  const pattern = links ? seek ? linksAndTimes : linksOnly : timestampPattern;
  const parts: ReactNode[] = [];
  let end = 0;
  for (const match of body.matchAll(pattern)) {
    const start = match.index;
    const token = match[0];
    parts.push(body.slice(end, start));
    if (match[1]) {
      const text = linkText(token);
      const href = reviewLink(text, policy);
      if (href) parts.push(<a key={start} href={href} target="_blank" rel="noopener noreferrer nofollow ugc" draggable={false}>
        {text}
      </a>, token.slice(text.length));
      else parts.push(token);
    } else if (seek) {
      const seconds = token.replace(",", ".").split(":").reduce((total, value) => total * 60 + Number(value), 0);
      parts.push(<button type="button" className="review-timestamp" key={start}
        title={`Jump to ${token}`} onClick={() => seek(Math.round(seconds * 1000))}>{token}</button>);
    }
    end = start + token.length;
  }
  return <>{parts}{body.slice(end)}</>;
}
