import type { ReactNode } from "react";
import { reviewLink } from "../review-link-policy";

const timestampPattern = /(?<![\d:])(?:\d{1,3}:)?\d{1,3}:[0-5]\d(?:[.,]\d{1,3})?(?![\d:])/g;
const urlPattern = /\bhttps?:\/\/[^\s<>"`]+/gi;

function linkText(token: string) {
  let text = token.replace(/[.,!?;:'’”]+$/u, "");
  for (const [open, close] of [["(", ")"], ["[", "]"], ["{", "}"]]) {
    while (text.endsWith(close) && text.split(close).length > text.split(open).length) {
      text = text.slice(0, -1).replace(/[.,!?;:'’”]+$/u, "");
    }
  }
  return text;
}

export function TimestampText({ body, seek, links, policy }: {
  body: string; seek?: (ms: number) => void; links?: boolean; policy?: Parameters<typeof reviewLink>[1];
}) {
  if (!seek && !links) return body;
  const pattern = links ? new RegExp(`(${urlPattern.source})${seek ? `|${timestampPattern.source}` : ""}`, "gi") : timestampPattern;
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
