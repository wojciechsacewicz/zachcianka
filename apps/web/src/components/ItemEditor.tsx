import { isValidEmoji } from "@zachcianka/api/emoji";
import { Bell, BellOff, Check, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";

import { patch } from "@/lib/api";
import { type Language, translate } from "@/lib/i18n";
import type { Attachment, Item, List, Viewer } from "@/lib/models";

import { CalendarDatePicker } from "./CalendarDatePicker";
import { usePhotos } from "./EditorPhotos";
import { EmojiPicker, type EmojiPickerMode } from "./EmojiPicker";
import { PrioritySlider } from "./PrioritySlider";
import { RichEditor } from "./RichEditor";
import { DialogShell } from "./Sheet";
import { useConfirmation } from "./ui/Confirmation";
import { WishDescription } from "./WishDescription";
import "./composer.css";

export function ItemEditor({
  language,
  list,
  item,
  viewer,
  onViewerUpdated,
  attachments = [],
  onSave,
  onDelete,
  onClose,
  onAttachmentsChanged,
  fromHeight,
}: {
  language: Language;
  list: List;
  item?: Item;
  fromHeight?: number;
  viewer: Viewer;
  onViewerUpdated: (user: Viewer) => void;
  attachments?: Attachment[];
  onAttachmentsChanged: () => Promise<unknown>;
  onSave: (
    value: {
      title: string;
      emoji: string;
      note?: string;
      rich?: null;
      priority: number;
      dueDate: string | null;
      notify?: boolean;
      completed?: boolean;
    },
    savedId?: string,
  ) => Promise<string>;
  onDelete?: () => Promise<void>;
  onClose: () => void;
}) {
  const { ask, prompt } = useConfirmation(language);
  const t = translate(language);
  const pl = language === "pl";
  const wish = list.kind === "wishes";
  const [title, setTitle] = useState(item?.title ?? "");
  const [emoji, setEmoji] = useState(
    item?.emoji ?? (wish ? "🔖" : list.kind === "shopping" ? "🛒" : "✅"),
  );
  const [mode, setMode] = useState<EmojiPickerMode>({ kind: "closed" });
  const [note, setNote] = useState(item?.note ?? "");
  const [convert, setConvert] = useState(false);
  const [priority, setPriority] = useState(item?.priority ?? 2);
  const [dueDate, setDueDate] = useState(item?.due_date ?? "");
  const [completed, setCompleted] = useState(!!item?.completed_at);
  const [notify, setNotify] = useState(wish && viewer.notifyNewWishes);
  const [notifySaving, setNotifySaving] = useState(false);
  const [notifyError, setNotifyError] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<{
    id: string;
    fields: string;
    completed: boolean;
  }>();
  const photos = usePhotos(
    language,
    "item",
    attachments.filter((photo) => photo.item_id === (item?.id ?? saved?.id)),
    wish,
  );
  const busy = saving || photos.preparing || notifySaving;
  const writable = list.role !== "viewer" && !list.archived_at;
  useEffect(
    () => setNotify(wish && viewer.notifyNewWishes),
    [viewer.id, viewer.notifyNewWishes, wish],
  );

  async function changeNotify(next: boolean) {
    setNotify(next);
    if (!wish) return;
    setNotifySaving(true);
    setNotifyError("");
    try {
      const { user } = await patch<{ user: Viewer }>("/api/settings", {
        notifyNewWishes: next,
      });
      onViewerUpdated(user);
    } catch {
      setNotify(viewer.notifyNewWishes);
      setNotifyError(t("notifyPreferenceFailed"));
    } finally {
      setNotifySaving(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !writable || !title.trim()) return;
    if (mode.kind === "custom") {
      if (!isValidEmoji(mode.draft)) setMode({ ...mode, error: true });
      else setError(t("confirmEmoji"));
      return;
    }
    if (mode.kind !== "closed") return;
    setSaving(true);
    setError("");
    const fields = {
      title: title.trim(),
      emoji,
      priority,
      dueDate: dueDate || null,
      ...(item?.rich_content && !convert ? {} : { note }),
      ...(convert ? { rich: null } : {}),
      ...(item &&
      wish &&
      completed !== (saved?.completed ?? !!item.completed_at)
        ? { completed }
        : {}),
    };
    const snapshot = JSON.stringify({ ...fields, completed });
    try {
      const id =
        saved?.fields === snapshot
          ? saved.id
          : await onSave(
              { ...fields, ...(!item && !saved ? { notify } : {}) },
              saved?.id,
            );
      setSaved({ id, fields: snapshot, completed });
      await photos.upload(id);
      if (photos.changed) await onAttachmentsChanged();
      dismissRef.current?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("failed"));
      if (photos.changed) await onAttachmentsChanged().catch(() => {});
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!onDelete || !writable || busy) return;
    setSaving(true);
    setError("");
    try {
      await onDelete();
      dismissRef.current?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("failed"));
    } finally {
      setSaving(false);
    }
  }

  const dismissRef = useRef<(() => void) | null>(null);
  return (
    <DialogShell
      language={language}
      fromHeight={fromHeight}
      dismissible={!busy}
      onClose={onClose}
      dismissRef={dismissRef}
      onEscape={() =>
        mode.kind === "closed" ? onClose() : setMode({ kind: "closed" })
      }
      title={item ? t("edit") : wish ? t("newWish") : t("newItem")}
    >
      <form
        className="sheet-form composer editor-frame"
        onSubmit={submit}
        onPaste={photos.paste}
        inert={saving}
        aria-busy={busy}
      >
        <EmojiPicker
          language={language}
          mode={mode}
          onModeChange={setMode}
          value={emoji}
          onChange={(value) => {
            setEmoji(value);
            setError("");
          }}
          error={error}
        >
          <label className="field grow">
            <span>{t("title")}</span>
            <input
              required
              value={title}
              maxLength={180}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={
                wish
                  ? "Kinder Bueno"
                  : list.kind === "shopping"
                    ? pl
                      ? "Mleko"
                      : "Milk"
                    : pl
                      ? "Zadanie"
                      : "Task"
              }
            />
          </label>
        </EmojiPicker>
        <div className="composer-fields" inert={mode.kind !== "closed"}>
          {wish && (
            <PrioritySlider
              value={priority}
              onChange={setPriority}
              language={language}
            />
          )}
          <div className="composer-group">
            <CalendarDatePicker
              language={language}
              label={t("when")}
              optional={t("optional")}
              value={dueDate}
              onChange={setDueDate}
            />
            {item && wish && (
              <label className="setting-row completion-row">
                <Check size={18} />
                <span className="setting-row-label">
                  {completed ? t("undoFulfilled") : t("markFulfilled")}
                </span>
                <input
                  className="switch"
                  type="checkbox"
                  aria-label={t("fulfilled")}
                  checked={completed}
                  onChange={(event) => setCompleted(event.target.checked)}
                />
              </label>
            )}
            {!item && !saved && (
              <label className="setting-row notify-row">
                {notify ? <Bell size={18} /> : <BellOff size={18} />}
                <span className="setting-row-label">{t("notify")}</span>
                <input
                  className="switch"
                  type="checkbox"
                  checked={notify}
                  disabled={notifySaving}
                  onChange={(event) => void changeNotify(event.target.checked)}
                />
              </label>
            )}
          </div>
          {notifySaving && (
            <small role="status">{t("notifyPreferenceSaving")}</small>
          )}
          {notifyError && (
            <div className="error" role="alert">
              {notifyError}
            </div>
          )}
          <div className="composer-group">
            {item?.rich_content && !convert ? (
              <>
                <div className="composer-label">
                  <span>{pl ? "Opis OpenUI" : "OpenUI description"}</span>
                  <button type="button" onClick={() => setConvert(true)}>
                    {pl ? "Edytuj jako tekst" : "Edit as text"}
                  </button>
                </div>
                <WishDescription item={item} language={language} />
              </>
            ) : (
              <RichEditor language={language} value={note} onChange={setNote} />
            )}
            {convert && (
              <div className="composer-label">
                <small>
                  {pl
                    ? "Zapis zastąpi układ OpenUI tekstem."
                    : "Saving replaces the OpenUI layout with text."}
                </small>
                <button type="button" onClick={() => setConvert(false)}>
                  {t("cancel")}
                </button>
              </div>
            )}
            {photos.field}
          </div>
          {error && mode.kind === "closed" && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          <button
            className="primary"
            type="submit"
            disabled={!writable || busy || !title.trim()}
          >
            {saving
              ? t("saving")
              : saved
                ? t("retry")
                : item
                  ? t("save")
                  : t("add")}{" "}
            <Check size={18} />
          </button>
          {item && onDelete && writable && (
            <button
              type="button"
              className="secondary danger"
              disabled={busy}
              onClick={() =>
                ask({
                  title: t("confirmDelete"),
                  label: t("delete"),
                  danger: true,
                  run: remove,
                })
              }
            >
              <Trash2 size={16} />
              {t("delete")}
            </button>
          )}
        </div>
      </form>
      {prompt}
    </DialogShell>
  );
}
