import {
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { SheetOverlay } from "./Sheet";
import "./controls.css";
import { isValidEmoji, MAX_EMOJI_LENGTH } from "@zachcianka/api/emoji";

import { type Language, translate } from "@/lib/i18n";

export type EmojiPickerMode =
  | { kind: "closed" }
  | { kind: "presets" }
  | { kind: "custom"; draft: string; error: boolean };

const presets = [
  { emoji: "💛", name: "emojiHeart" },
  { emoji: "🍫", name: "emojiChocolate" },
  { emoji: "🎁", name: "emojiGift" },
  { emoji: "✨", name: "emojiSparkles" },
  { emoji: "🛒", name: "emojiCart" },
  { emoji: "🍓", name: "emojiStrawberry" },
  { emoji: "☕", name: "emojiCoffee" },
  { emoji: "✅", name: "emojiCheck" },
] satisfies {
  emoji: string;
  name: Parameters<ReturnType<typeof translate>>[0];
}[];

export function EmojiPicker({
  value,
  onChange,
  mode,
  onModeChange,
  language,
  children,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  mode: EmojiPickerMode;
  onModeChange: (mode: EmojiPickerMode) => void;
  language: Language;
  children: ReactNode;
  error?: string;
}) {
  const t = translate(language);
  const overlay = useContext(SheetOverlay);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const previousMode = useRef(mode.kind);
  useEffect(() => {
    if (mode.kind === "closed" && previousMode.current !== "closed")
      trigger.current?.focus({ preventScroll: true });
    previousMode.current = mode.kind;
    if (mode.kind === "presets")
      panel.current
        ?.querySelector<HTMLButtonElement>(".emoji-sector[tabindex='0']")
        ?.focus({ preventScroll: true });
    if (mode.kind === "custom")
      panel.current
        ?.querySelector<HTMLInputElement>("input")
        ?.focus({ preventScroll: true });
  }, [mode.kind]);
  function close() {
    onModeChange({ kind: "closed" });
  }
  function choose(emoji: string) {
    onChange(emoji);
    close();
  }
  function confirmCustom() {
    if (mode.kind !== "custom") return;
    if (isValidEmoji(mode.draft)) choose(mode.draft);
    else onModeChange({ ...mode, error: true });
  }
  const picker = mode.kind !== "closed" && (
    <div
      ref={panel}
      id={id}
      className="emoji-panel"
      role="group"
      aria-label={t("chooseEmoji")}
    >
      <button
        type="button"
        className="emoji-panel-close secondary"
        onClick={close}
      >
        {t("cancel")}
      </button>
      <div className="emoji-panel-content" key={mode.kind}>
        {mode.kind === "presets" ? (
          <>
            <div
              className="emoji-wheel"
              onKeyDown={(event) => {
                const delta =
                  event.key === "ArrowRight" || event.key === "ArrowDown"
                    ? 1
                    : event.key === "ArrowLeft" || event.key === "ArrowUp"
                      ? -1
                      : 0;
                if (!delta && event.key !== "Home" && event.key !== "End")
                  return;
                event.preventDefault();
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? presets.length - 1
                      : (active + delta + presets.length) % presets.length;
                setActive(next);
                panel.current
                  ?.querySelectorAll<HTMLButtonElement>(".emoji-sector")
                  [next]?.focus({ preventScroll: true });
              }}
            >
              {presets.map((preset, index) => {
                const angle = (index * Math.PI) / 4;
                return (
                  <button
                    key={preset.emoji}
                    type="button"
                    className="emoji-sector"
                    tabIndex={index === active ? 0 : -1}
                    aria-label={t(preset.name)}
                    aria-pressed={value === preset.emoji}
                    style={{
                      left: `${50 + 37 * Math.sin(angle)}%`,
                      top: `${50 - 37 * Math.cos(angle)}%`,
                    }}
                    onFocus={() => setActive(index)}
                    onClick={() => choose(preset.emoji)}
                  >
                    <span aria-hidden="true">{preset.emoji}</span>
                  </button>
                );
              })}
              <span className="emoji-wheel-center" aria-hidden="true">
                {value}
              </span>
            </div>
            <button
              type="button"
              className="secondary"
              onClick={() =>
                onModeChange({ kind: "custom", draft: value, error: false })
              }
            >
              {t("customEmoji")}
            </button>
          </>
        ) : (
          <>
            <label className="field">
              <span>{t("customEmoji")}</span>
              <input
                value={mode.draft}
                maxLength={MAX_EMOJI_LENGTH}
                aria-invalid={mode.error}
                aria-describedby={mode.error ? `${id}-error` : undefined}
                onChange={(event) =>
                  onModeChange({
                    kind: "custom",
                    draft: event.target.value,
                    error: false,
                  })
                }
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    confirmCustom();
                  }
                }}
              />
            </label>
            {mode.error && (
              <p id={`${id}-error`} className="error" role="alert">
                {t("invalidEmoji")}
              </p>
            )}
            <div className="emoji-custom-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => onModeChange({ kind: "presets" })}
              >
                {t("back")}
              </button>
              <button type="button" className="primary" onClick={confirmCustom}>
                {t("useEmoji")}
              </button>
            </div>
          </>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
  return (
    <div className="emoji-picker">
      <div className="item-title-row" inert={mode.kind !== "closed"}>
        <div className="field emoji-field">
          <span>{t("emoji")}</span>
          <button
            ref={trigger}
            type="button"
            className="emoji-trigger"
            aria-label={`${t("chooseEmoji")}: ${value}`}
            aria-expanded={mode.kind !== "closed"}
            aria-controls={mode.kind !== "closed" ? id : undefined}
            onClick={() =>
              mode.kind === "closed"
                ? onModeChange({ kind: "presets" })
                : close()
            }
          >
            {value}
          </button>
        </div>
        {children}
      </div>
      {overlay?.current ? createPortal(picker, overlay.current) : picker}
    </div>
  );
}
