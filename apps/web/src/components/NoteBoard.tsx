import { Check, Pencil, Trash2, Type } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";

import { ApiError, del, patch, post } from "@/lib/api";
import { type Language, translate } from "@/lib/i18n";
import type { List, Note, NotesFeed } from "@/lib/models";
import { usePanelMotion } from "@/lib/motion";

import { usePhotos } from "./EditorPhotos";
import { Photo } from "./Photo";
import { RichEditor } from "./RichEditor";
import { DialogShell } from "./Sheet";
import { useConfirmation } from "./ui/Confirmation";
import { Dropdown } from "./ui/Controls";
import { Description } from "./WishDescription";
import "./composer.css";

type BoardProps = {
  language: Language;
  feed: NotesFeed;
  lists: List[];
  refresh: () => Promise<unknown>;
  onError: (message: string) => void;
  create: boolean;
  onClose: () => void;
};
type Destination = {
  value: string;
  label: string;
  partner?: string;
  list?: string;
};
type Mode = "read" | "rename" | "edit";
const colors = {
  yellow: "colorYellow",
  pink: "colorPink",
  blue: "colorBlue",
  green: "colorGreen",
  lilac: "colorLilac",
} as const;
const paperColors = Object.keys(colors) as Note["color"][];
const group = (note: Note) =>
  note.partner_id ? "person:" + note.partner_id : "list:" + note.list_id;
const imageUrl = (id: string) => "/api/note-attachments/" + id;

export function NoteBoard({
  language,
  feed,
  lists,
  refresh,
  onError,
  create,
  onClose,
}: BoardProps) {
  const t = translate(language);
  const pl = language === "pl";
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<string | undefined>(
    () => new URLSearchParams(location.search).get("note") ?? "",
  );
  const people = feed.people.map((person) => ({
    value: "person:" + person.id,
    label: person.displayName,
    partner: person.id,
  }));
  const names = new Map<string, number>();
  for (const list of lists)
    names.set(list.name, (names.get(list.name) ?? 0) + 1);
  const listLabel = (list: List) =>
    names.get(list.name)! > 1 ? list.name + " · " + list.owner_name : list.name;
  const groups = lists.map((list) => ({
    value: "list:" + list.id,
    label: list.emoji + " " + listLabel(list),
    list: list.id,
    writable: !list.archived_at && list.role !== "viewer",
  }));
  const writable = groups.filter((entry) => entry.writable);
  const destinations = [...writable, ...people];
  const active = [...people, ...groups].some(
    (option) => option.value === filter,
  )
    ? filter
    : "";
  const visible = feed.notes.filter(
    (note) => !active || active === group(note),
  );
  const note = feed.notes.find((entry) => entry.id === selected);
  return (
    <>
      <div className="paper-scope">
        <Dropdown
          value={active || "all"}
          label={pl ? "Filtruj notatki" : "Filter notes"}
          choices={[
            { value: "all", label: pl ? "Wszystkie notatki" : "All notes" },
            ...groups,
            ...people,
          ]}
          onChange={(value) => setFilter(value === "all" ? "" : value)}
        />
      </div>
      <div className="paper-grid" key={active}>
        {visible.map((entry) => {
          const image = entry.attachments?.[0];
          const cover = image
            ? imageUrl(image.id)
            : entry.cover_url?.startsWith("https://")
              ? entry.cover_url
              : null;
          const source =
            groups.find((option) => option.list === entry.list_id)?.label ??
            entry.list_name ??
            people.find((person) => person.partner === entry.partner_id)?.label;
          return (
            <button
              className="sticky paper-note"
              type="button"
              key={entry.id}
              data-paper={entry.color}
              style={{
                transform: `rotate(${Math.max(-1.5, Math.min(1.5, entry.rotation))}deg)`,
              }}
              onClick={() => setSelected(entry.id)}
            >
              {cover && (
                <img
                  src={cover}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                />
              )}
              <h3>{entry.title || t("note")}</h3>
              <span>
                {entry.body
                  .slice(0, 400)
                  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
                  .replace(/[#*_~`]/g, "")}
              </span>
              {source && <small>{source}</small>}
            </button>
          );
        })}
      </div>
      {!visible.length && <p className="paper-empty">{t("noNotes")}</p>}
      {(create || selected) && (
        <NoteSheet
          key={create ? "create" : selected}
          language={language}
          note={create ? undefined : note}
          create={create}
          refresh={refresh}
          onError={onError}
          destinations={destinations}
          initial={active}
          onClose={() => {
            if (new URLSearchParams(location.search).has("note"))
              history.replaceState(history.state, "", "/?view=notes");
            setSelected(undefined);
            if (create) onClose();
          }}
          onCreated={(destination) => {
            if (active && active !== destination) setFilter(destination);
          }}
        />
      )}
    </>
  );
}

function NoteSheet({
  language,
  note,
  create,
  refresh,
  onError,
  destinations,
  initial,
  onClose,
  onCreated,
}: Omit<BoardProps, "feed" | "lists"> & {
  note?: Note;
  destinations: Destination[];
  initial: string;
  onCreated: (destination: string) => void;
}) {
  const { ask, prompt } = useConfirmation(language);
  const t = translate(language);
  const pl = language === "pl";
  const dismissRef = useRef<(() => void) | null>(null);
  const photos = note?.attachments ?? [];
  const sources = photos.map((photo) => imageUrl(photo.id));
  const alt = pl ? "Zdjęcie notatki" : "Note photo";
  const [mode, setMode] = useState<Mode>(create ? "edit" : "read");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [baseline, setBaseline] = useState<Note>();
  function edit(next: Mode) {
    if (!note?.can_edit) return;
    if (next === "edit" && note.rich_content) {
      ask({
        title: pl
          ? "Edycja tekstu usunie interaktywny układ OpenUI."
          : "Editing the text will remove the interactive OpenUI layout.",
        label: t("edit"),
        run: () => {
          setBaseline(note);
          setError("");
          setMode(next);
        },
      });
      return;
    }
    setBaseline(note);
    setError("");
    setMode(next);
  }
  async function reload() {
    setBusy(true);
    try {
      await refresh();
      setConflict(false);
      setError("");
      setMode("read");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("failed"));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!note?.can_edit || busy) return;
    setBusy(true);
    try {
      await del(`/api/notes/${note.id}?revision=${note.revision}`);
      dismissRef.current?.();
      await refresh().catch(() => onError(t("failed")));
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "note_conflict")
        setConflict(true);
      else setError(reason instanceof Error ? reason.message : t("failed"));
    } finally {
      setBusy(false);
    }
  }
  const panel = usePanelMotion<HTMLDivElement>(mode, mode === "read" ? 0 : 1);
  return (
    <DialogShell
      dismissRef={dismissRef}
      language={language}
      title={
        create
          ? t("newNote")
          : mode === "read"
            ? note?.title || t("note")
            : t("edit")
      }
      dismissible={!busy && !preparing}
      onClose={onClose}
    >
      <div ref={panel} tabIndex={-1} className="note-pane">
        {mode !== "read" ? (
          <NoteForm
            language={language}
            create={create}
            rename={mode === "rename"}
            note={note}
            baseline={baseline}
            initial={initial}
            destinations={destinations}
            busy={busy}
            setBusy={setBusy}
            setPreparing={setPreparing}
            refresh={refresh}
            onCancel={() => (create ? dismissRef.current?.() : setMode("read"))}
            onSaved={(destination) => {
              if (create) {
                onCreated(destination);
                dismissRef.current?.();
              } else setMode("read");
            }}
          />
        ) : !note ? (
          <p role="alert">
            {pl ? "Notatka jest niedostępna." : "This note is unavailable."}
          </p>
        ) : (
          <div className="sticky-expanded">
            <article className="sticky-content" data-paper={note.color}>
              <Description
                body={note.body}
                source={note.rich_content}
                language={language}
              />
              {photos.map((photo, index) => (
                <Photo
                  key={photo.id}
                  sources={sources}
                  index={index}
                  language={language}
                  alt={alt}
                >
                  <img
                    className="paper-photo"
                    src={sources[index]}
                    width={photo.width}
                    height={photo.height}
                    alt={alt}
                  />
                </Photo>
              ))}
            </article>
            {!!note.can_edit && (
              <div className="sticky-expanded-bar">
                <button
                  type="button"
                  className="secondary"
                  disabled={busy || conflict}
                  onClick={() => edit("edit")}
                >
                  <Pencil size={17} />
                  {t("edit")}
                </button>
                <button
                  type="button"
                  className="icon-button"
                  disabled={busy || conflict}
                  onClick={() => edit("rename")}
                  aria-label={pl ? "Zmień nazwę" : "Rename"}
                >
                  <Type size={20} />
                </button>
                <button
                  type="button"
                  className="icon-button danger"
                  disabled={busy || conflict}
                  onClick={() =>
                    ask({
                      title: t("confirmDelete"),
                      label: t("delete"),
                      danger: true,
                      run: remove,
                    })
                  }
                  aria-label={t("delete")}
                >
                  <Trash2 size={19} />
                </button>
              </div>
            )}
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
            {conflict && (
              <>
                <p role="alert">{t("notesChanged")}</p>
                <button className="secondary" disabled={busy} onClick={reload}>
                  {t("reloadNote")}
                </button>
              </>
            )}
          </div>
        )}
      </div>
      {prompt}
    </DialogShell>
  );
}

function NoteForm({
  language,
  create,
  rename,
  note,
  baseline,
  initial,
  destinations,
  busy,
  setBusy,
  setPreparing,
  refresh,
  onCancel,
  onSaved,
}: {
  language: Language;
  create: boolean;
  rename: boolean;
  note?: Note;
  baseline?: Note;
  initial: string;
  destinations: Destination[];
  busy: boolean;
  setBusy: (busy: boolean) => void;
  setPreparing: (value: boolean) => void;
  refresh: BoardProps["refresh"];
  onCancel: () => void;
  onSaved: (destination: string) => void;
}) {
  const t = translate(language);
  const pl = language === "pl";
  const [destination, setDestination] = useState(
    () =>
      destinations.find((entry) => entry.value === initial)?.value ??
      destinations[0]?.value ??
      "",
  );
  const target = destinations.find((entry) => entry.value === destination);
  const [title, setTitle] = useState(baseline?.title ?? "");
  const [body, setBody] = useState(baseline?.body ?? "");
  const [color, setColor] = useState(baseline?.color ?? "yellow");
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [saved, setSaved] = useState<{ note: Note; fields: string }>();
  const current = saved?.note ?? baseline;
  const conflict =
    stale ||
    (!create && (!note?.can_edit || note.revision > (current?.revision ?? 0)));
  const photos = usePhotos(
    language,
    "note",
    note?.attachments ?? [],
    false,
    setPreparing,
  );
  const disabled = busy || photos.preparing || conflict || (create && !target);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (disabled) return;
    if (rename && !title.trim()) {
      setError(pl ? "Nazwa nie może być pusta." : "Title cannot be empty.");
      return;
    }
    setBusy(true);
    setError("");
    const changes = rename
      ? { title: title.trim() }
      : { title: title.trim(), body, color };
    const fields = JSON.stringify(changes);
    try {
      let result = current;
      if (!current && target) {
        result = (
          await post<{ note: Note }>(
            target.partner ? "/api/notes" : `/api/lists/${target.list}/notes`,
            { ...changes, partnerId: target.partner },
          )
        ).note;
      } else if (current && saved?.fields !== fields) {
        result = (
          await patch<{ note: Note }>(`/api/notes/${current.id}`, {
            ...changes,
            expectedRevision: current.revision,
            ...(!rename && current.rich_content ? { rich: null } : {}),
          })
        ).note;
      }
      if (!result) throw new Error(t("notesNotAvailable"));
      setSaved({ note: result, fields });
      await photos.upload(result.id);
      await refresh();
      onSaved(destination);
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "note_conflict")
        setStale(true);
      else setError(reason instanceof Error ? reason.message : t("failed"));
    } finally {
      setBusy(false);
    }
  }

  async function reload() {
    setBusy(true);
    try {
      await refresh();
      onCancel();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="sheet-form composer sticky-edit"
      onSubmit={submit}
      onPaste={rename ? undefined : photos.paste}
      inert={busy}
    >
      {create && (
        <div className="field">
          <Dropdown
            value={destination}
            label={pl ? "Lista lub osoba" : "List or person"}
            showLabel
            disabled={!!saved}
            onChange={setDestination}
            choices={destinations}
            placeholder={pl ? "Wybierz" : "Choose"}
          />
          {!target && <small role="alert">{t("notesNotAvailable")}</small>}
        </div>
      )}
      <label className="field">
        <span>{t("title")}</span>
        <input
          value={title}
          maxLength={120}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={pl ? "Małe przypomnienie" : "A little reminder"}
        />
      </label>
      {!rename && (
        <>
          <div className="composer-group">
            <RichEditor
              language={language}
              value={body}
              onChange={setBody}
              note
            />
            {photos.field}
          </div>
          {baseline?.rich_content && (
            <small>
              {pl
                ? "Po zapisaniu notatka będzie w formacie Markdown."
                : "Saving converts this note to Markdown."}
            </small>
          )}
          <div
            className="paper-colors"
            role="group"
            aria-label={t("noteColor")}
          >
            {paperColors.map((value) => (
              <button
                key={value}
                type="button"
                aria-label={t(colors[value])}
                aria-pressed={value === color}
                onClick={() => setColor(value)}
              >
                <span data-paper={value}>
                  {value === color && <Check size={16} />}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {conflict && (
        <>
          <div className="error" role="alert">
            {t("notesChanged")}
          </div>
          <button
            type="button"
            className="secondary"
            disabled={busy || photos.preparing}
            onClick={reload}
          >
            {t("reloadNote")}
          </button>
        </>
      )}
      <button
        type="submit"
        className="primary"
        disabled={
          disabled ||
          (!rename && !title.trim() && !body.trim() && !photos.count)
        }
      >
        {busy
          ? t("saving")
          : saved
            ? t("retry")
            : create
              ? t("add")
              : t("save")}
      </button>
      {!create && (
        <button
          type="button"
          className="secondary"
          disabled={busy || photos.preparing}
          onClick={onCancel}
        >
          {t("cancel")}
        </button>
      )}
    </form>
  );
}
