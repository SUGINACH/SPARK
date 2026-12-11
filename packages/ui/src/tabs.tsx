import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";

export interface TabItem {
  id: string;
  label: string;
}

/**
 * Tabs with one panel (WAI-ARIA tabs pattern): the arrow keys move in reading order (right to left in
 * Hebrew), Home and End go to the ends, and moving selects. Only the selected tab is in the Tab order.
 */
export function Tabs({
  label,
  items,
  selected,
  onSelect,
  children,
}: {
  label: string;
  items: TabItem[];
  selected: string;
  onSelect: (id: string) => void;
  children: ReactNode;
}) {
  const base = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const index = Math.max(
    0,
    items.findIndex((x) => x.id === selected),
  );
  const go = (i: number) => {
    const n = (i + items.length) % items.length;
    onSelect(items[n]!.id);
    refs.current[n]?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const dir =
      e.currentTarget.closest("[dir]")?.getAttribute("dir") ?? document.documentElement.getAttribute("dir");
    const rtl = dir === "rtl";
    if (e.key === (rtl ? "ArrowLeft" : "ArrowRight")) go(index + 1);
    else if (e.key === (rtl ? "ArrowRight" : "ArrowLeft")) go(index - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(items.length - 1);
    else return;
    e.preventDefault();
  };
  const tabId = (id: string) => `${base}-tab-${id}`;
  const panelId = `${base}-panel`;
  return (
    <>
      <div role="tablist" aria-label={label} className="sp-tabs" onKeyDown={onKeyDown}>
        {items.map((x, i) => (
          <button
            key={x.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={tabId(x.id)}
            aria-selected={i === index}
            aria-controls={panelId}
            tabIndex={i === index ? 0 : -1}
            className="sp-tab"
            onClick={() => onSelect(x.id)}
          >
            {x.label}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={panelId}
        aria-labelledby={tabId(items[index]?.id ?? "")}
        tabIndex={0}
        className="sp-tabpanel"
      >
        {children}
      </div>
    </>
  );
}
