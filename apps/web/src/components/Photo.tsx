import { ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  type PointerEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { type Language, translate } from "@/lib/i18n";
import "./photo.css";

type Props = {
  language: Language;
  sources: string[];
  index?: number;
  alt: string;
};

export function Photo({ children, ...props }: Props & { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="photo-open"
        type="button"
        onClick={() => setOpen(true)}
      >
        {children}
      </button>
      {open && <Lightbox {...props} close={() => setOpen(false)} />}
    </>
  );
}

function Lightbox({
  language,
  sources,
  index = 0,
  alt,
  close,
}: Props & { close: () => void }) {
  const viewer = useRef<HTMLDialogElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const closing = useRef(false);
  const target = useRef<number | null>(null);
  const drag = useRef<{
    id: number;
    x: number;
    start: number;
    offset: number;
    distance: number;
    time: number;
    speed: number;
  }>(null);
  const [current, setCurrent] = useState(index);
  const t = translate(language);
  useLayoutEffect(() => {
    const node = viewer.current!;
    const row = rail.current!;
    node.showModal();
    row.scrollLeft = index * row.clientWidth;
    function preventFling(event: TouchEvent) {
      const active = drag.current;
      const finger = event.touches[0];
      if (!active || !finger || event.touches.length !== 1 || !event.cancelable)
        return;
      if (finger.clientY - active.start > Math.abs(finger.clientX - active.x))
        event.preventDefault();
    }
    row.addEventListener("touchmove", preventFling, { passive: false });
    return () => {
      row.removeEventListener("touchmove", preventFling);
      node.close();
    };
  }, [index]);

  function select(step: number, keyboard: boolean) {
    if (closing.current) return;
    const row = rail.current!;
    const position =
      target.current ?? Math.round(row.scrollLeft / row.clientWidth);
    const next = Math.max(0, Math.min(sources.length - 1, position + step));
    const instant =
      keyboard || matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.current = instant ? null : next;
    setCurrent(next);
    row.scrollTo({
      left: next * row.clientWidth,
      behavior: instant ? "instant" : "smooth",
    });
  }

  function reset() {
    drag.current = null;
    const row = rail.current!;
    delete row.dataset.tracking;
    row.style.removeProperty("transform");
  }

  function dismiss(keyboard = false) {
    if (closing.current) return;
    closing.current = true;
    reset();
    if (keyboard) {
      close();
      return;
    }
    const node = viewer.current!;
    node.dataset.endingStyle = "";
    const motions = [...node.getAnimations(), ...rail.current!.getAnimations()];
    void Promise.allSettled(motions.map((motion) => motion.finished)).then(() => {
      if (node.isConnected) close();
    });
  }

  function press(event: PointerEvent<HTMLDivElement>) {
    target.current = null;
    if (!event.isPrimary || (window.visualViewport?.scale ?? 1) > 1) {
      reset();
      return;
    }
    if (closing.current || event.button !== 0 || drag.current) return;
    const row = event.currentTarget;
    const transform = getComputedStyle(row).transform;
    const offset = transform === "none" ? 0 : new DOMMatrix(transform).m42;
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      start: event.clientY,
      offset,
      distance: 0,
      time: event.timeStamp,
      speed: 0,
    };
    row.dataset.tracking = "";
    row.style.transform = "translateY(" + offset + "px)";
    row.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const touch = drag.current;
    if (!touch || touch.id !== event.pointerId) return;
    const distance = event.clientY - touch.start;
    const dx = Math.abs(event.clientX - touch.x);
    if (!touch.distance && Math.max(dx, Math.abs(distance)) < 4) return;
    if (dx > Math.abs(distance) || (window.visualViewport?.scale ?? 1) > 1) {
      reset();
      return;
    }
    touch.speed =
      (distance - touch.distance) / Math.max(1, event.timeStamp - touch.time);
    touch.time = event.timeStamp;
    touch.distance = distance;
    const y = Math.max(0, touch.offset + distance);
    event.currentTarget.style.transform = "translateY(" + y + "px)";
  }

  function finish(event: PointerEvent<HTMLDivElement>, cancel = false) {
    const touch = drag.current;
    if (!touch || touch.id !== event.pointerId) return;
    const flick =
      event.timeStamp - touch.time < 90 &&
      touch.speed > 0.55 &&
      touch.distance > 32;
    if (!cancel && (touch.distance > 92 || flick)) dismiss();
    else reset();
  }
  return createPortal(
    <dialog
      className="photo-viewer"
      aria-label={alt}
      ref={viewer}
      onPointerDownCapture={(event) => {
        if (!event.isPrimary && drag.current) reset();
      }}
      onCancel={(event) => {
        event.preventDefault();
        dismiss(true);
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          select(event.key === "ArrowLeft" ? -1 : 1, true);
        }
      }}
    >
      <button
        type="button"
        className="icon-button"
        aria-label={t("close")}
        onClick={(event) => dismiss(!event.detail)}
      >
        <X size={21} />
      </button>
      <div
        className="photo-rail"
        ref={rail}
        onScroll={(event) => {
          const row = event.currentTarget;
          if (target.current !== null) {
            if (Math.abs(row.scrollLeft - target.current * row.clientWidth) > 1)
              return;
            target.current = null;
          }
          const page = Math.round(row.scrollLeft / row.clientWidth);
          setCurrent(Math.max(0, Math.min(sources.length - 1, page)));
        }}
        onWheel={() => {
          target.current = null;
        }}
        onPointerDown={press}
        onPointerMove={move}
        onPointerUp={(event) => finish(event)}
        onPointerCancel={(event) => finish(event, true)}
        onLostPointerCapture={(event) => {
          if (event.target === event.currentTarget) finish(event, true);
        }}
      >
        {sources.map((src) => (
          <img key={src} src={src} alt={alt} draggable={false} />
        ))}
      </div>
      {sources.length > 1 && (
        <div className="photo-position">
          <button
            type="button"
            className="icon-button"
            aria-label={
              language === "pl" ? "Poprzednie zdjęcie" : "Previous photo"
            }
            disabled={!current}
            onClick={(event) => select(-1, !event.detail)}
          >
            <ChevronLeft />
          </button>
          <span aria-live="polite">
            {current + 1} / {sources.length}
          </span>
          <button
            type="button"
            className="icon-button"
            aria-label={language === "pl" ? "Następne zdjęcie" : "Next photo"}
            disabled={current >= sources.length - 1}
            onClick={(event) => select(1, !event.detail)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </dialog>,
    document.body,
  );
}
