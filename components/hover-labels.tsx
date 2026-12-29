"use client";

import { useEffect, useRef, useState } from "react";

/**
 * One floating label for every element with data-tip: icon buttons say what
 * they do when the mouse rests on them or the keyboard reaches them. Screen
 * readers use the element's aria-label, so this is hidden from them.
 */
export function HoverLabels() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; below: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const hide = () => { clearTimeout(timer.current); setTip(null); };
    const show = (el: Element, wait: number) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        const text = el.getAttribute("data-tip"), r = el.getBoundingClientRect();
        if (!text || !el.isConnected || !r.width) return;
        const below = r.top < 90;
        setTip({ text, x: r.left + r.width / 2, y: below ? r.bottom + 7 : r.top - 7, below });
      }, wait);
    };
    /* where the mouse rests, so a label comes back once a scroll has settled */
    let at: { x: number; y: number } | null = null;
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      at = { x: e.clientX, y: e.clientY };
      const el = (e.target as Element).closest?.("[data-tip]");
      if (el) show(el, 180); else hide();
    };
    const scrolled = () => {
      hide();
      const el = at && document.elementFromPoint(at.x, at.y)?.closest("[data-tip]");
      if (el) show(el, 300);
    };
    const focus = (e: FocusEvent) => {
      const el = (e.target as Element).closest?.("[data-tip]");
      if (el && (e.target as Element).matches(":focus-visible")) show(el, 0);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") hide(); };
    document.addEventListener("pointerover", over);
    document.addEventListener("pointerdown", hide);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", hide);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", scrolled, true);
    return () => {
      hide();
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerdown", hide);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("scroll", scrolled, true);
    };
  }, []);

  /* keep long labels inside the window */
  useEffect(() => {
    const el = box.current;
    if (!el || !tip) return;
    const w = el.offsetWidth / 2, x = Math.min(window.innerWidth - w - 8, Math.max(w + 8, tip.x));
    el.style.left = `${x}px`;
  }, [tip]);

  if (!tip) return null;
  return (
    <div ref={box} id="hover-label" aria-hidden className="pointer-events-none fixed z-[100] w-max max-w-72 -translate-x-1/2 rounded-md bg-brand-ink px-2.5 py-1.5 text-xs leading-[1.45] whitespace-pre-line text-white shadow-lg dark:bg-foreground dark:text-background"
      style={{ left: tip.x, top: tip.y, transform: `translate(-50%, ${tip.below ? "0" : "-100%"})` }}>{tip.text}</div>
  );
}
