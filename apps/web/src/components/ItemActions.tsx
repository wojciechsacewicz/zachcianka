import { Check, Pencil, Pin, PinOff, Undo2 } from "lucide-react";
import { useRef, useState } from "react";

import { ApiError, patch } from "@/lib/api";
import { displayDay } from "@/lib/calendar";
import { type Language, translate } from "@/lib/i18n";
import type { Detail, Item } from "@/lib/models";

import { Photo } from "./Photo";
import { DialogShell } from "./Sheet";
import "./composer.css";
import { WishDescription } from "./WishDescription";

export function ItemActions({
  language,
  item,
  detail,
  close,
  edit,
  update,
}: {
  language: Language;
  item: Item;
  detail: Detail;
  close: () => void;
  edit: (height: number) => void;
  update: (item: Item) => void;
}) {
  const dismissRef = useRef<(() => void) | null>(null);
  const t = translate(language);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { list } = detail;
  const photos = detail.attachments.filter(
    (photo) => photo.item_id === item.id,
  );
  const sources = photos.map((photo) => "/api/attachments/" + photo.id);
  const alt =
    list.kind === "wishes"
      ? t("wishPhoto")
      : language === "pl"
        ? "Zdjęcie"
        : "Photo";
  const writable = !list.archived_at && list.role !== "viewer";
  const canFinish =
    !list.archived_at &&
    (writable || !!list.can_complete) &&
    list.kind === "wishes";
  async function change(pin: boolean) {
    setBusy(true);
    setError("");
    try {
      const result = await patch<{ item: Item }>(
        "/api/items/" + item.id + (pin ? "/pin" : ""),
        pin ? { pinned: !item.pinned_at } : { completed: !item.completed_at },
      );
      update(result.item);
      dismissRef.current?.();
    } catch (reason) {
      setError(
        reason instanceof ApiError && reason.code === "pin_limit"
          ? t("pinLimit")
          : reason instanceof Error
            ? reason.message
            : t("failed"),
      );
      setBusy(false);
    }
  }
  return (
    <DialogShell
      dismissRef={dismissRef}
      title={item.title}
      language={language}
      dismissible={!busy}
      onClose={close}
    >
      <div className="item-details">
        <div className="item-meta">
          <span aria-hidden>{item.emoji}</span>
          {list.kind === "wishes"
            ? [t("low"), t("medium"), t("high")][item.priority - 1]
            : item.completed_at
              ? t("completed")
              : list.name}
          {item.due_date && (
            <time dateTime={item.due_date}>
              {displayDay(item.due_date, language)}
            </time>
          )}
        </div>
        <WishDescription item={item} language={language} />
        {photos.map((photo, index) => (
          <Photo
            key={photo.id}
            sources={sources}
            index={index}
            language={language}
            alt={alt}
          >
            <img
              alt={alt}
              width={photo.width}
              height={photo.height}
              src={sources[index]}
            />
          </Photo>
        ))}
        {writable && (
          <div className="dialog-actions">
            <button
              className="secondary"
              disabled={busy}
              onClick={(event) =>
                edit(
                  event.currentTarget.closest<HTMLElement>(".sheet-dialog")!
                    .offsetHeight,
                )
              }
            >
              <Pencil size={17} />
              {t("edit")}
            </button>
            {!item.completed_at && list.kind === "wishes" && (
              <button
                className="secondary"
                disabled={busy}
                onClick={() => void change(true)}
              >
                {item.pinned_at ? <PinOff size={17} /> : <Pin size={17} />}{" "}
                {t(item.pinned_at ? "unpin" : "pin")}
              </button>
            )}
          </div>
        )}
        {canFinish && (
          <button
            className="primary"
            disabled={busy}
            onClick={() => void change(false)}
          >
            {item.completed_at ? <Undo2 size={19} /> : <Check size={19} />}
            {t(item.completed_at ? "undoFulfilled" : "markFulfilled")}
          </button>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
    </DialogShell>
  );
}
