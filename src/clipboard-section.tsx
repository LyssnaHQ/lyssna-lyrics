import { focusWithoutScroll } from "./focus";
import { tryReadLocal, tryWriteLocal } from "./local-storage";
import { motionPreference } from "./motion-preference";
import { listen, stopPropagation } from "./listen";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ListFilter, RefreshCw } from "lucide-react";

export function ClipboardSection({ title, count, collapsed, children, onExpand, onRefresh, refreshing, action }: {
  action?: ReactNode;
  onRefresh?(): void; refreshing?: boolean;
  title: string; count?: number; collapsed?: boolean; children: ReactNode | (() => ReactNode); onExpand?(value: boolean): void;
}) {
  const key = "lyssna-lyrics.clipboard." + title;
  const [open, setOpen] = useState(() => (tryReadLocal(key) ?? (collapsed ? "0" : "1")) === "1");
  useLayoutEffect(() => { onExpand?.(open); }, [onExpand, open]);
  return <section className="clipboard-section" data-clipboard={title} aria-label={title}>
    <div className="clipboard-section-head">
      <button type="button" className="clipboard-heading" aria-expanded={open} onClick={() => {
        tryWriteLocal(key, open ? "0" : "1");
        setOpen(!open);
      }}>
        <ChevronDown size={16} /><span>{title}</span>{count !== undefined && <small className={count ? "clipboard-count" : undefined}>{count}</small>}
      </button>
      {open && action}
      {open && onRefresh && <button type="button" className="review-icon" onClick={onRefresh}
        disabled={refreshing} aria-busy={refreshing} title={`Refresh ${title}`} aria-label={`Refresh ${title}`}>
        <RefreshCw size={15} />
      </button>}
    </div>
    {open && (typeof children === "function" ? children() : children)}
  </section>;
}

export function JumpMenu() {
  const menu = useRef<HTMLDetailsElement>(null);
  const [targets, setTargets] = useState<HTMLElement[]>([]);
  useLayoutEffect(() => {
    const element = menu.current!;
    const close = (event: Event) => {
      if (!event.composedPath().includes(element)) element.open = false;
    };
    return listen(document, "pointerdown", close, true);
  }, []);
  return <details className="clipboard-jump" ref={menu} onKeyDown={event => {
    if (event.key === "Escape") { stopPropagation(event); event.currentTarget.open = false; }
  }} onToggle={event => {
    const element = event.currentTarget;
    if (element.open) setTargets(Array.from(element.closest(".review-panel")!.querySelectorAll<HTMLElement>("[data-clipboard]")));
  }}>
    <summary title="Jump to section" aria-label="Jump to section"><ListFilter size={17} /> Jump</summary>
    <div>{targets.map(target => <button key={target.dataset.clipboard} type="button" onClick={event => {
      menu.current!.open = false;
      const button = target.querySelector<HTMLElement>(".clipboard-heading")!;
      if (button.getAttribute("aria-expanded") === "false") button.click();
      if (event.detail === 0) focusWithoutScroll(button);
      requestAnimationFrame(() => target.scrollIntoView({ block: "start", behavior: motionPreference().matches ? "instant" : "smooth" }));
    }}>{target.dataset.clipboard}</button>)}</div>
  </details>;
}
