import { useLayoutEffect, useRef } from "react";

export function motionAllowed() {
  return (
    !document.documentElement.hasAttribute("data-keyboard") &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

const easing = "cubic-bezier(.22,.78,.2,1)";

export function usePanelMotion<T extends HTMLElement>(
  page: string,
  depth: number,
  ready = true,
) {
  const panel = useRef<T>(null);
  const last = useRef({ page, depth });
  const offsets = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const node = panel.current;
    if (!node || !ready) return;
    const scroller = node.closest<HTMLElement>(".app-main, .sheet-body")!;
    const previous = last.current;
    last.current = { page, depth };
    const remember = () => offsets.current.set(page, scroller.scrollTop);
    let motion: Animation | undefined;
    if (previous.page !== page) {
      const direction = Math.sign(depth - previous.depth);
      scroller.scrollTop = direction < 0 ? (offsets.current.get(page) ?? 0) : 0;
      const keyboard = document.documentElement.hasAttribute("data-keyboard");
      if (keyboard) {
        if (!document.activeElement?.closest('[role="tablist"]'))
          node.focus({ preventScroll: true });
      } else {
        const shift = direction ? direction * 36 : 0;
        const start = motionAllowed()
          ? `translate3d(${shift}px,${direction ? 0 : 7}px,0)`
          : "none";
        motion = node.animate(
          [
            { transform: start, opacity: 0.14 },
            { transform: "none", opacity: 1 },
          ],
          { duration: motionAllowed() ? (direction ? 245 : 170) : 90, easing },
        );
      }
    }
    scroller.addEventListener("scroll", remember, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", remember);
      motion?.cancel();
    };
  }, [page, depth, ready]);
  return panel;
}
