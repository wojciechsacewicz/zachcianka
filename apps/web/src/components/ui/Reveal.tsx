import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { motionAllowed } from "@/lib/motion";

type Props = {
  open: boolean;
  children: ReactNode;
  className?: string;
  bringIntoView?: boolean;
};

export function Reveal({
  open,
  children,
  className = "",
  bringIntoView,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [present, setPresent] = useState(open);
  const previous = useRef(open);
  const animations = useRef<Animation[]>([]);
  const savedScroll = useRef(0);

  useLayoutEffect(() => {
    const node = ref.current!;
    const motions = animations.current;
    if (previous.current === open) return;
    previous.current = open;
    if (open) setPresent(true);
    function finish() {
      if (!previous.current) {
        const body = node.closest(".sheet-body, .app-main");
        node.hidden = true;
        if (body && bringIntoView) body.scrollTop = savedScroll.current;
        setPresent(false);
      }
      motions.forEach((m) => m.cancel());
      motions.length = 0;
    }
    if (motions.length) {
      for (const motion of motions) motion.reverse();
      return;
    }

    const sheet = node.closest<HTMLElement>(".sheet-dialog");
    const body = node.closest<HTMLElement>(".sheet-body, .app-main");
    const scroll = body?.scrollTop ?? 0;
    if (open) savedScroll.current = scroll;
    node.hidden = true;
    const small = sheet?.offsetHeight ?? 0;
    const collapsedScroll = body
      ? Math.min(
          bringIntoView ? savedScroll.current : scroll,
          body.scrollHeight - body.clientHeight,
        )
      : 0;
    node.hidden = false;
    const growth = (sheet?.offsetHeight ?? 0) - small;
    const height = node.offsetHeight;
    const below: HTMLElement[] = [];
    let branch: HTMLElement | null = node;
    while (branch && !branch.matches(".sheet-body, .app-main, .content")) {
      const parent: HTMLElement | null = branch.parentElement;
      if (!parent) break;
      const next = branch.nextElementSibling;
      for (let sibling = next; sibling; sibling = sibling.nextElementSibling)
        if (sibling instanceof HTMLElement) below.push(sibling);
      branch = parent;
    }
    let scrollDelta = 0;
    if (body) {
      body.scrollTop = scroll;
      if (open && bringIntoView) {
        const top =
          node.getBoundingClientRect().top - body.getBoundingClientRect().top;
        const inset =
          parseFloat(getComputedStyle(body).scrollPaddingBottom) || 0;
        const end = sheet ? node : (node.closest("form") ?? node);
        const overflow =
          end.getBoundingClientRect().bottom +
          inset -
          body.getBoundingClientRect().bottom;
        body.scrollTop += Math.max(0, Math.min(top - 48, overflow));
      }
      scrollDelta = body.scrollTop - collapsedScroll;
    }
    if (!height || !motionAllowed()) {
      finish();
      return;
    }
    const duration = open ? 240 : 185;
    function play(element: HTMLElement, start: Keyframe, end: Keyframe) {
      motions.push(
        element.animate([start, end], {
          duration,
          direction: open ? "normal" : "reverse",
          easing: open
            ? "cubic-bezier(.2,.8,.2,1)"
            : "cubic-bezier(.8,0,.8,.2)",
          fill: "both",
        }),
      );
    }
    function slide(element: HTMLElement, distance: number) {
      if (distance)
        play(
          element,
          { translate: "0 " + distance + "px" },
          { translate: "0 0" },
        );
    }
    if (sheet && innerWidth < 900) slide(sheet, growth);
    if (body && scrollDelta) {
      for (const el of body.children)
        if (el instanceof HTMLElement) slide(el, scrollDelta);
    }
    const edge = node.getBoundingClientRect().bottom;
    const displaced = below.filter(
      (el) => el.getBoundingClientRect().top >= edge - 1,
    );
    const gap = parseFloat(getComputedStyle(node.parentElement!).rowGap) || 0;
    for (const el of displaced) slide(el, -height - gap);
    play(
      node,
      { clipPath: "inset(0 0 100%)", opacity: 0.3 },
      { clipPath: "inset(0)", opacity: 1 },
    );
    motions[0]!.onfinish = finish;
  }, [open, bringIntoView]);

  useLayoutEffect(
    () => () => {
      for (const motion of animations.current) motion.cancel();
    },
    [],
  );
  return (
    <div
      ref={ref}
      className={"reveal " + className}
      hidden={!present && !open}
      inert={!open}
    >
      {(open || present) && children}
    </div>
  );
}
