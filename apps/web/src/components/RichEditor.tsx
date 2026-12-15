import {
  Bold,
  Check,
  Heading2,
  Italic,
  Link2,
  List,
  ListOrdered,
  X,
} from "lucide-react";
import { useId, useRef, useState } from "react";

import { type Language, translate } from "@/lib/i18n";
import { pasteMarkdown, safeLink } from "@/lib/paste-markdown";

import { Description } from "./WishDescription";

export function RichEditor({
  language,
  value,
  onChange,
  note = false,
  messageLabel,
}: {
  language: Language;
  value: string;
  onChange: (value: string) => void;
  note?: boolean;
  messageLabel?: string;
}) {
  const pl = language === "pl";
  const t = translate(language);
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState("");
  const [url, setUrl] = useState<string>();
  const label = messageLabel ?? t("note");
  const limit = messageLabel ? 2000 : note ? 20000 : 10000;
  const placeholder =
    messageLabel ??
    (note ? t("note") : pl ? "Kolor, rozmiar, link…" : "Color, size, link…");
  function insert(
    text: string,
    selectStart = text.length,
    selectEnd = selectStart,
  ) {
    const input = field.current!;
    const start = input.selectionStart;
    const next = value.slice(0, start) + text + value.slice(input.selectionEnd);
    if (next.length > limit) {
      setError(
        pl ? `Maksymalnie ${limit} znaków.` : `Limit of ${limit} characters.`,
      );
      return;
    }
    setError("");
    input.focus();
    input.setRangeText(text, start, input.selectionEnd, "end");
    input.setSelectionRange(start + selectStart, start + selectEnd);
    onChange(next);
  }
  function format(marker: string) {
    const input = field.current!;
    const selected = value.slice(input.selectionStart, input.selectionEnd);
    if (marker === "[") {
      setUrl(safeLink(selected) || "");
    } else if (marker.endsWith(" ")) {
      const start = input.selectionStart;
      input.selectionStart = value.slice(0, start).lastIndexOf("\n") + 1;
      const lines = value
        .slice(input.selectionStart, input.selectionEnd)
        .split("\n");
      insert(
        lines
          .map((line, i) => (marker === "1. " ? i + 1 + ". " : marker) + line)
          .join("\n"),
      );
    } else
      insert(
        marker + selected + marker,
        marker.length,
        marker.length + selected.length,
      );
  }
  function addLink() {
    const link = safeLink(url?.trim() || "");
    if (!link) {
      setError(pl ? "Nieprawidłowy adres." : "Invalid URL.");
      return;
    }
    const input = field.current!;
    const text = value.slice(input.selectionStart, input.selectionEnd) || link;
    insert("[" + text + "](<" + link + ">)", 1, 1 + text.length);
    setUrl(undefined);
  }
  function cancelLink() {
    setUrl(undefined);
    setError("");
    field.current?.focus();
  }
  const actions = [
    [Bold, pl ? "Pogrubienie" : "Bold", "**"],
    [Italic, pl ? "Kursywa" : "Italic", "*"],
    [Heading2, pl ? "Nagłówek" : "Heading", "## "],
    [List, pl ? "Lista punktowana" : "Bulleted list", "- "],
    [ListOrdered, pl ? "Lista numerowana" : "Numbered list", "1. "],
    [Link2, "Link", "["],
  ] as const;
  return (
    <section className="rich-editor">
      <div className="composer-label">
        <label htmlFor={id}>
          {label} {!note && !messageLabel && <small>{t("optional")}</small>}
        </label>
        <button
          type="button"
          aria-pressed={preview}
          onClick={() => {
            setUrl(undefined);
            setPreview(!preview);
          }}
        >
          {preview ? t("edit") : pl ? "Podgląd" : "Preview"}
        </button>
      </div>
      {preview ? (
        <div className="composer-preview">
          {value ? (
            <Description body={value} language={language} />
          ) : (
            <small>{placeholder}</small>
          )}
        </div>
      ) : (
        <>
          <textarea
            id={id}
            ref={field}
            aria-label={label}
            required={!!messageLabel}
            rows={messageLabel ? 4 : note ? 6 : 3}
            maxLength={limit}
            value={value}
            placeholder={placeholder}
            onChange={(event) => {
              setError("");
              onChange(event.target.value);
            }}
            onPaste={(event) => {
              const plain = event.clipboardData.getData("text/plain");
              let text = plain;
              try {
                text =
                  pasteMarkdown(event.clipboardData.getData("text/html")) ||
                  plain;
              } catch {
                if (!text) return;
              }
              const target = event.currentTarget;
              if (
                text !== plain ||
                text.length +
                  value.length -
                  target.selectionEnd +
                  target.selectionStart >
                  limit
              ) {
                event.preventDefault();
                insert(text);
              }
            }}
            onKeyDown={(event) => {
              if (
                !(event.metaKey || event.ctrlKey) ||
                event.altKey ||
                event.nativeEvent.isComposing
              )
                return;
              const marker = (
                { b: "**", i: "*", k: "[" } as Record<string, string>
              )[event.key.toLowerCase()];
              if (marker) {
                event.preventDefault();
                format(marker);
              }
            }}
          />
          {url !== undefined ? (
            <div className="composer-tools link-entry">
              <input
                autoFocus
                aria-label={pl ? "Adres linku" : "Link URL"}
                placeholder="https://"
                value={url}
                autoCapitalize="none"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setUrl(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== "Escape") return;
                  event.preventDefault();
                  event.stopPropagation();
                  if (event.key === "Enter") addLink();
                  else cancelLink();
                }}
              />
              <button
                type="button"
                aria-label={t("cancel")}
                onClick={cancelLink}
              >
                <X size={18} />
              </button>
              <button
                type="button"
                aria-label={pl ? "Dodaj link" : "Insert link"}
                onClick={addLink}
              >
                <Check size={18} />
              </button>
            </div>
          ) : (
            <div
              className="composer-tools"
              role="group"
              aria-label={pl ? "Formatowanie" : "Formatting"}
            >
              {actions.map(([Icon, name, marker]) => (
                <button
                  key={marker}
                  type="button"
                  title={name}
                  aria-label={name}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => format(marker)}
                >
                  <Icon size={18} />
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
    </section>
  );
}
