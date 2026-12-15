import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Info,
  Pin,
} from "lucide-react";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { displayDay, todayDay } from "@/lib/calendar";
import { type Language, translate } from "@/lib/i18n";
import type { Attachment, Item } from "@/lib/models";

import { Reveal } from "./ui/Reveal";

type Props = {
  items: Item[];
  photos: Attachment[];
  language: Language;
  open: (item: Item) => void;
};
function summary(note: string) {
  return note
    .slice(0, 200)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*#_`>~]/g, "")
    .trim();
}

function DateLabel({ date, language }: { date: string; language: Language }) {
  return (
    <time dateTime={date} className={date < todayDay() ? "late" : ""}>
      <CalendarDays size={13} aria-hidden />
      {displayDay(date, language, { day: "numeric", month: "short" })}
    </time>
  );
}

export const WishRows = memo(function WishRows({
  items,
  photos,
  language,
  open,
}: Props) {
  const t = translate(language);
  const pictures = new Map(photos.map((photo) => [photo.item_id, photo]));
  return (
    <div className="wishes-list group">
      {items.map((item) => {
        const image = pictures.get(item.id);
        const priority = [t("low"), t("medium"), t("high")][item.priority - 1];
        return (
          <button
            type="button"
            className={"wish-row" + (item.completed_at ? " fulfilled" : "")}
            key={item.id}
            onClick={() => open(item)}
          >
            {image ? (
              <img
                className="item-art"
                src={"/api/attachments/" + image.id}
                alt=""
                decoding="async"
                loading="lazy"
              />
            ) : (
              <span className="item-art" aria-hidden>
                {item.emoji}
              </span>
            )}
            <span className="wish-info">
              <strong>
                {item.pinned_at && (
                  <Pin
                    className="wish-pin-marker"
                    size={14}
                    aria-label={t("pinned")}
                  />
                )}
                <span>{item.title}</span>
              </strong>
              {item.note && (
                <span className="row-summary">{summary(item.note)}</span>
              )}
              {item.due_date && (
                <DateLabel date={item.due_date} language={language} />
              )}
            </span>
            {item.completed_at ? (
              <span className="complete-mark">
                <CircleCheck size={20} />
                <span className="sr-only">{t("fulfilled")}</span>
              </span>
            ) : (
              <span
                className="importance"
                role="img"
                aria-label={priority}
                title={priority}
              >
                {[1, 2, 3].map((step) => (
                  <i key={step} data-on={step <= item.priority} />
                ))}
              </span>
            )}
            <ChevronRight className="row-chevron" aria-hidden size={16} />
          </button>
        );
      })}
    </div>
  );
});

function useChecklistOrder(completed: string) {
  const [settled, setSettled] = useState(completed);
  const visible = useRef(new Set<Element>());
  const rows = useRef(new Map<string, HTMLDivElement>());
  const animations = useRef(new Set<Animation>());
  const [observer] = useState(
    () =>
      new IntersectionObserver((entries) => {
        for (const { target, isIntersecting } of entries) {
          if (isIntersecting && target.isConnected) visible.current.add(target);
          else visible.current.delete(target);
        }
      }),
  );
  const observe = useCallback(
    (row: HTMLDivElement) => {
      const id = row.dataset.task!;
      rows.current.set(id, row);
      observer.observe(row);
      return () => {
        rows.current.delete(id);
        observer.unobserve(row);
        visible.current.delete(row);
      };
    },
    [observer],
  );
  const stop = useCallback(() => {
    for (const animation of animations.current) animation.cancel();
    animations.current.clear();
  }, []);
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    window.addEventListener("keydown", stop);
    media.addEventListener("change", stop);
    return () => {
      window.removeEventListener("keydown", stop);
      media.removeEventListener("change", stop);
      stop();
    };
  }, [stop]);
  useEffect(() => {
    if (settled === completed) return;
    const skipMotion = () =>
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.dataset.keyboard;
    const timer = setTimeout(
      () => {
        if (skipMotion()) {
          stop();
          const focused =
            document.activeElement?.closest<HTMLElement>("[data-task]");
          const id = focused?.dataset.task;
          flushSync(() => setSettled(completed));
          if (id && !focused?.isConnected) {
            rows.current
              .get(id)
              ?.querySelector("button")
              ?.focus({ preventScroll: true });
          }
          return;
        }
        const before = Array.from(visible.current, (row) => ({
          id: row.getAttribute("data-task")!,
          top: row.getBoundingClientRect().top,
        }));
        stop();
        flushSync(() => setSettled(completed));
        const moves = before.flatMap(({ id, top }) => {
          const row = rows.current.get(id);
          return row
            ? [{ row, dy: top - row.getBoundingClientRect().top }]
            : [];
        });
        const easing = getComputedStyle(document.documentElement)
          .getPropertyValue("--ease-out")
          .trim();
        for (const { row, dy } of moves) {
          if (!dy) continue;
          const animation = row.animate(
            [
              { transform: "translateY(" + dy + "px)" },
              { transform: "translateY(0px)" },
            ],
            { duration: 180, easing },
          );
          animations.current.add(animation);
          animation.onfinish = () => animations.current.delete(animation);
        }
      },
      skipMotion() ? 0 : 160,
    );
    return () => clearTimeout(timer);
  }, [completed, settled, stop]);
  return { settled, observe };
}

export function ChecklistItems({
  items,
  photos,
  language,
  open,
  readonly,
  toggle,
}: Props & { readonly: boolean; toggle: (item: Item) => void }) {
  const t = translate(language);
  const [expanded, setExpanded] = useState(true);
  const completed = items
    .filter((item) => item.completed_at)
    .map((item) => item.id)
    .join(",");
  const { settled, observe } = useChecklistOrder(completed);
  const parked = new Set(settled.split(","));
  const images = new Set(photos.map((photo) => photo.item_id));
  const pending = items.filter((i) => !parked.has(i.id));
  const done = items.filter((i) => parked.has(i.id));
  const render = (item: Item) => (
    <div
      ref={observe}
      className="checklist-row"
      data-task={item.id}
      key={item.id}
    >
      <button
        type="button"
        role="checkbox"
        className="check-task"
        aria-checked={!!item.completed_at}
        disabled={readonly}
        onClick={() => toggle(item)}
      >
        <span className="tick">
          <Check size={16} strokeWidth={3} aria-hidden />
        </span>
        <span className="task-text">
          <span className="task-title">
            {!["✅", "🛒", "✓"].includes(item.emoji) && item.emoji + " "}
            {item.title}
          </span>
          {item.note && (
            <span className="row-summary">{summary(item.note)}</span>
          )}
          {item.due_date && (
            <DateLabel date={item.due_date} language={language} />
          )}
        </span>
      </button>
      <button
        type="button"
        className="icon-button row-info"
        aria-label={
          (language === "pl" ? "Szczegóły" : "Details") + " · " + item.title
        }
        onClick={() => open(item)}
      >
        <Info size={20} fill={images.has(item.id) ? "var(--tint)" : "none"} />
      </button>
    </div>
  );
  const rows = pending.map(render);
  if (done.length) {
    rows.push(
      <button
        key="completed-toggle"
        type="button"
        className="checklist-completed-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {t("completed")} {done.length} <ChevronDown size={17} aria-hidden />
      </button>,
    );
    rows.push(
      <Reveal key="completed-items" open={expanded}>
        {done.map(render)}
      </Reveal>,
    );
  }
  return <div className="checklist-items group">{rows}</div>;
}
