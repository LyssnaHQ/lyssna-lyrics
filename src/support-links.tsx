import type { CSSProperties } from "react";
import { Star } from "lucide-react";
import discordOutline from "../assets/discord-outline.svg";
import discordSymbol from "../assets/discord-symbol.svg";
import kofiCup from "../assets/kofi-cup.png";
import kofiOutline from "../assets/kofi-outline.svg";

export const discordInvite = "https://discord.gg/qfYAsFQawp";
const links = [
  { label: "Discord", href: discordInvite, logo: discordSymbol, outline: discordOutline },
  { label: "Support us on Ko-fi", href: "https://ko-fi.com/lyssna", logo: kofiCup, outline: kofiOutline },
];

export function SupportLinks() {
  return <nav className="lyssna-support-links" aria-label="Lyssna links">
    {links.map(({ label, href, logo, outline }) => <a key={href} className="lyssna-support-link"
      href={href} target="_blank" rel="noopener noreferrer">
      <span className="lyssna-support-logo" style={{ "--footer-logo-outline": `url("${outline}")` } as CSSProperties}>
        <img src={logo} alt="" width={35} height={24} />
      </span>
      {label}
    </a>)}
    <a className="lyssna-support-link lyssna-support-github" href="https://github.com/LyssnaHQ/lyssna-lyrics"
      target="_blank" rel="noopener noreferrer">
      <span className="lyssna-support-logo" aria-hidden="true"><Star size={24} /></span>
      Star us on GitHub
    </a>
  </nav>;
}
