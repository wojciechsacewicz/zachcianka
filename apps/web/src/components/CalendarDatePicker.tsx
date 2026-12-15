import {
  Calendar,
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
  createCalendarController,
} from "@ui-sdk/react/calendar";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { displayDay, parseDay, todayDay } from "@/lib/calendar";
import { type Language, translate } from "@/lib/i18n";

import { Reveal } from "./ui/Reveal";

export function CalendarDatePicker({
  language,
  value,
  onChange,
  label,
  optional,
}: {
  language: Language;
  value: string;
  onChange: (day: string) => void;
  label: string;
  optional: string;
}) {
  const t = translate(language),
    id = useId();
  const trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLDivElement>(null);
  const [calendar] = useState(createCalendarController);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const selected = parseDay(value) ? value : "";
  const today = todayDay();

  function dismiss(restoreFocus = true) {
    setOpen(false);
    if (restoreFocus) trigger.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!open) return;
    if (document.documentElement.hasAttribute("data-keyboard"))
      calendar.focus(selected || today);
    function outside(event: MouseEvent) {
      if (
        event.target instanceof Node &&
        !panel.current?.contains(event.target) &&
        !trigger.current?.contains(event.target)
      )
        dismiss(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    }
    document.addEventListener("click", outside);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("click", outside);
      document.removeEventListener("keydown", escape, true);
    };
  }, [calendar, open, selected, today]);

  return (
    <div className="field date-picker-field">
      <span className="sr-only" id={id + "-label"}>
        {label} <small>{optional}</small>
      </span>
      <button
        ref={trigger}
        type="button"
        className={"date-trigger " + (selected ? "has-date" : "")}
        aria-labelledby={id + "-label " + id + "-value"}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? id + "-panel" : undefined}
        onClick={() => {
          if (open) dismiss();
          else {
            setDraft(selected || null);
            setOpen(true);
          }
        }}
      >
        <CalendarDays size={19} aria-hidden="true" />
        <span id={id + "-value"}>
          {selected ? displayDay(selected, language) : t("chooseDate")}
        </span>
        <ChevronRight className="date-chevron" size={17} aria-hidden="true" />
      </button>
      <Reveal open={open} bringIntoView>
        <div
          className="date-panel"
          ref={panel}
          role="dialog"
          aria-label={t("chooseDate")}
          id={id + "-panel"}
        >
          <Calendar
            controller={calendar}
            value={draft}
            defaultMonth={(selected || today).slice(0, 7)}
            today={today}
            locale={language === "pl" ? "pl-PL" : "en-GB"}
            weekStartsOn={1}
            fixedWeeks
            showOutsideDays={false}
            onValueChange={(next) =>
              setDraft(typeof next === "string" ? next : null)
            }
          >
            <div className="date-month-bar">
              <CalendarPrevious
                className="date-nav"
                aria-label={t("previousMonth")}
              >
                <ChevronLeft size={19} aria-hidden="true" />
              </CalendarPrevious>
              <CalendarHeading className="date-month-heading" />
              <CalendarNext className="date-nav" aria-label={t("nextMonth")}>
                <ChevronRight size={19} aria-hidden="true" />
              </CalendarNext>
            </div>
            <CalendarGrid className="date-grid">
              <CalendarWeekdays>
                {(index) => (
                  <CalendarWeekday className="date-weekday" index={index} />
                )}
              </CalendarWeekdays>
              <CalendarWeeks>
                {(cell) => (
                  <CalendarDay
                    className="date-day"
                    data-day={cell.date}
                    value={cell.date}
                  />
                )}
              </CalendarWeeks>
            </CalendarGrid>
          </Calendar>
          <div className="date-shortcuts">
            <button
              type="button"
              className="date-link"
              onClick={() => {
                setDraft(today);
                calendar.focus(today);
              }}
            >
              {t("today")}
            </button>
            <button
              type="button"
              className="date-link"
              onClick={() => {
                onChange("");
                dismiss();
              }}
            >
              <X size={15} aria-hidden="true" />
              {t("clearDate")}
            </button>
          </div>
          <div className="date-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => dismiss()}
            >
              {t("cancel")}
            </button>
            <button
              type="button"
              className="primary"
              disabled={!draft}
              onClick={() => {
                if (draft) onChange(draft);
                dismiss();
              }}
            >
              {t("applyDate")}
            </button>
          </div>
        </div>
      </Reveal>
    </div>
  );
}
