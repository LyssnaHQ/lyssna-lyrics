import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ListFilter, RefreshCw } from "lucide-react";

export function ClipboardSection({ title, count, collapsed, children, onExpand, onRefresh, refreshing, action }: {
  action?: ReactNode;
  onRefresh?(): void; refreshing?: boolean;
  title: string; count?: number; collapsed?: boolean; children: ReactNode; onExpand?(value: boolean): void;
}) {
  const key = "lyssna-lyrics.clipboard." + title;
  const [open, setOpen] = useState(() => {
    try { return (localStorage.getItem(key) ?? (collapsed ? "0" : "1")) === "1"; }
    catch { return !collapsed; }
  });
  useLayoutEffect(() => { onExpand?.(open); }, [onExpand, open]);
  return <section className="clipboard-section" data-clipboard={title} aria-label={title}>
    <div className="clipboard-section-head">
      <button type="button" className="clipboard-heading" aria-expanded={open} onClick={() => {
        try { localStorage.setItem(key, open ? "0" : "1"); } catch { /* Session only. */ }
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
    {open && children}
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
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, []);
  return <details className="clipboard-jump" ref={menu} onKeyDown={event => {
    if (event.key === "Escape") { event.stopPropagation(); event.currentTarget.open = false; }
  }} onToggle={event => {
    const element = event.currentTarget;
    if (element.open) setTargets(Array.from(element.closest(".review-panel")!.querySelectorAll<HTMLElement>("[data-clipboard]")));
  }}>
    <summary title="Jump to section" aria-label="Jump to section"><ListFilter size={17} /> Jump</summary>
    <div>{targets.map(target => <button key={target.dataset.clipboard} type="button" onClick={event => {
      menu.current!.open = false;
      const button = target.querySelector<HTMLElement>(".clipboard-heading")!;
      if (button.getAttribute("aria-expanded") === "false") button.click();
      if (event.detail === 0) button.focus({ preventScroll: true });
      requestAnimationFrame(() => target.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" }));
    }}>{target.dataset.clipboard}</button>)}</div>
  </details>;
}
