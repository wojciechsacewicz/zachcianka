import { X } from "lucide-react";
import {
  createContext,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from "react";
import { createPortal } from "react-dom";

import { type Language, translate } from "@/lib/i18n";
import { motionAllowed } from "@/lib/motion";
import { PortalHost } from "@/lib/overlay";
import "./sheet.css";

export const SheetOverlay = createContext<
  RefObject<HTMLDivElement | null> | undefined
>(undefined);
type Drag = {
  id: number;
  start: number;
  offset: number;
  opacity: number;
  height: number;
  y: number;
  time: number;
  speed: number;
  moved: boolean;
};

export function DialogShell({
  title,
  language,
  children,
  onClose,
  onEscape,
  dismissible = true,
  dismissRef,
  fromHeight,
}: {
  title: string;
  fromHeight?: number;
  language: Language;
  children: ReactNode;
  onClose: () => void;
  onEscape?: () => void;
  dismissible?: boolean;
  dismissRef?: RefObject<(() => void) | null>;
}) {
  const t = translate(language);
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const portals = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const closing = useRef(false);
  const resizeMotion = useRef<Animation | undefined>(undefined);
  useLayoutEffect(() => {
    const node = dialog.current!;
    const viewport = window.visualViewport;
    let frame = 0;
    function fit() {
      frame = 0;
      const active = document.activeElement;
      const editing =
        active &&
        node.contains(active) &&
        active.matches(
          'textarea, input:not([type="checkbox"],[type="radio"],[type="file"]), [contenteditable="true"]',
        );
      const visible =
        editing && viewport && Math.abs(viewport.scale - 1) < 0.01;
      const top = visible ? Math.max(0, viewport.offsetTop) : 0;
      const inset = visible
        ? Math.max(0, node.clientHeight - viewport.height - top)
        : 0;
      node.style.setProperty("--drawer-top", top + "px");
      node.style.setProperty("--drawer-keyboard-inset", inset + "px");
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(fit);
    }
    const panel = popup.current!;
    if (fromHeight) node.dataset.replacing = "";
    node.showModal();
    fit();
    if (fromHeight) {
      const delta = Math.max(0, panel.offsetHeight - fromHeight);
      delete node.dataset.replacing;
      if (motionAllowed()) {
        const easing = "cubic-bezier(.22,.78,.2,1)";
        if (innerWidth < 900 && delta) {
          resizeMotion.current = panel.animate(
            [
              { transform: "translateY(" + delta + "px)" },
              { transform: "none" },
            ],
            { duration: 280, easing },
          );
        }
        panel.querySelector(".sheet-stack")?.animate(
          [
            { opacity: 0, transform: "translateX(20px)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: 220, easing },
        );
      }
    }
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    node.addEventListener("focusin", schedule);
    node.addEventListener("focusout", schedule);
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      node.removeEventListener("focusin", schedule);
      node.removeEventListener("focusout", schedule);
      node.close();
    };
  }, []);

  function dismiss(escape = false) {
    if (!dismissible || closing.current) return;
    if (escape && onEscape && overlay.current?.hasChildNodes()) {
      onEscape();
      return;
    }
    close(onClose);
  }

  useImperativeHandle(dismissRef, () => () => close(onClose));

  function resume() {
    drag.current = null;
    const panel = popup.current!;
    const backdrop = shade.current!;
    delete panel.dataset.swiping;
    delete backdrop.dataset.swiping;
    panel.style.removeProperty("transform");
    panel.style.removeProperty("opacity");
    backdrop.style.removeProperty("opacity");
  }

  function close(complete: () => void) {
    if (closing.current) return;
    closing.current = true;
    if (drag.current) resume();
    const panel = popup.current!;
    if (resizeMotion.current?.playState === "running") {
      const position = getComputedStyle(panel).transform;
      resizeMotion.current.cancel();
      panel.style.transform = position;
      void panel.offsetHeight;
      panel.style.removeProperty("transform");
    }
    panel.inert = true;
    panel.dataset.endingStyle = "";
    shade.current!.dataset.endingStyle = "";
    const motions = [
      ...panel.getAnimations(),
      ...shade.current!.getAnimations(),
    ];
    void Promise.allSettled(motions.map((motion) => motion.finished)).then(
      () => {
        if (panel.isConnected) complete();
      },
    );
  }
  function press(event: PointerEvent<HTMLDivElement>) {
    if (
      !dismissible ||
      closing.current ||
      drag.current ||
      event.button !== 0 ||
      !event.isPrimary ||
      (event.target as Element).closest(".sheet-close") ||
      matchMedia("(min-width:900px)").matches
    )
      return;
    const panel = popup.current!;
    const backdrop = shade.current!;
    const style = getComputedStyle(panel);
    const offset =
      style.transform === "none" ? 0 : new DOMMatrix(style.transform).m42;
    const opacity = Number(getComputedStyle(backdrop).opacity);
    const panelOpacity = style.opacity;
    drag.current = {
      id: event.pointerId,
      start: event.clientY,
      offset,
      opacity,
      height: panel.offsetHeight,
      y: event.clientY,
      time: event.timeStamp,
      speed: 0,
      moved: false,
    };
    resizeMotion.current?.cancel();
    panel.dataset.swiping = backdrop.dataset.swiping = "";
    panel.style.transform = "translate3d(0," + offset + "px,0)";
    panel.style.opacity = panelOpacity;
    backdrop.style.opacity = String(opacity);
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const touch = drag.current;
    if (!touch || touch.id !== event.pointerId) return;
    if (!touch.moved && Math.abs(event.clientY - touch.y) < 4) return;
    touch.moved = true;
    touch.speed =
      (event.clientY - touch.y) / Math.max(1, event.timeStamp - touch.time);
    touch.time = event.timeStamp;
    touch.y = event.clientY;
    const delta = touch.y - touch.start;
    const distance = touch.offset + delta;
    const limit = Math.min(0, touch.offset);
    const y =
      distance < limit
        ? Math.max(-12, limit + (distance - limit) * 0.09)
        : distance;
    popup.current!.style.transform = "translate3d(0," + y + "px,0)";
    shade.current!.style.opacity = String(touch.opacity - delta / touch.height);
  }
  function release(event: PointerEvent<HTMLDivElement>, cancel = false) {
    const touch = drag.current;
    if (!touch || touch.id !== event.pointerId) return;
    resume();
    if (!touch.moved || cancel) return;
    const distance = touch.y - touch.start;
    const flick =
      event.timeStamp - touch.time < 90 && distance > 32 && touch.speed > 0.55;
    if (flick || distance > Math.min(120, touch.height * 0.33)) dismiss();
  }
  return createPortal(
    <dialog
      className="sheet-viewport"
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!portals.current?.hasChildNodes()) dismiss(true);
      }}
    >
      <div className="sheet-backdrop" ref={shade} onClick={() => dismiss()} />
      <div className="sheet-dialog" ref={popup}>
        <div
          className="sheet-chrome"
          onPointerDown={press}
          onPointerMove={move}
          onPointerUp={(event) => release(event)}
          onPointerCancel={(event) => release(event, true)}
          onLostPointerCapture={(event) => {
            if (event.target === event.currentTarget) release(event, true);
          }}
        >
          <div className="sheet-grip">
            <button
              type="button"
              className="sheet-handle"
              aria-label={t("dragClose")}
              disabled={!dismissible}
              onClick={(event) => {
                if (!event.detail) dismiss();
              }}
            />
          </div>
          <header className="sheet-head">
            <h2 id={titleId}>{title}</h2>
            <button
              type="button"
              className="sheet-close"
              aria-label={t("close")}
              disabled={!dismissible}
              onClick={() => dismiss()}
            >
              <X size={19} aria-hidden="true" />
            </button>
          </header>
        </div>
        <div className="sheet-stack">
          <div className="sheet-body">
            <PortalHost.Provider value={portals}>
              <SheetOverlay.Provider value={overlay}>
                {children}
              </SheetOverlay.Provider>
            </PortalHost.Provider>
          </div>
          <div ref={overlay} className="sheet-overlay" />
        </div>
      </div>
      <div ref={portals} className="sheet-portals" />
    </dialog>,
    document.body,
  );
}
