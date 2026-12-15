import { Check, RotateCcw, X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";

import { api, ApiError } from "@/lib/api";
import { type Language, shareChoices, translate } from "@/lib/i18n";
import type { List, ShareAccess } from "@/lib/models";
import type { Directory, Group, Person } from "@/lib/social";

import { EmojiPicker, type EmojiPickerMode } from "./EmojiPicker";
import { DialogShell } from "./Sheet";
import { ColorPicker } from "./ui/ColorPicker";
import { Dropdown, Segments } from "./ui/Controls";
import { Reveal } from "./ui/Reveal";
import "./sharing.css";

type Invite = { username: string; role: ShareAccess };
type Target = { id: string; name: string; kind: "group" | "friend" };
type Selection = Invite & { groupId?: string };
type Sharing =
  | { shareWith?: Invite; shareGroup?: never }
  | { shareGroup: { id: string; role: ShareAccess }; shareWith?: never };
type SheetProps = { language: Language; onClose: () => void };
const icons = { shopping: "🛒", wishes: "🔖", checklist: "✅" };

export function defaultInvite(kind: List["kind"]): Invite {
  return { username: "", role: kind === "wishes" ? "completer" : "editor" };
}

export function validUsername(username: string) {
  return /^[a-z0-9_-]{3,24}$/.test(username);
}

export function useSharingAction(language: Language) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (err) {
      const pl = language === "pl";
      const messages: Record<string, string> = {
        not_found: pl
          ? "Nie znaleziono listy lub grupy."
          : "List or group not found.",
        user_not_found: pl
          ? "Nie ma konta o takim loginie."
          : "No account matches that username.",
        already_member: pl
          ? "Ta osoba już jest na liście."
          : "This person is already a member.",
        self_invite: pl ? "To Twoja lista." : "You already own this list.",
      };
      setError(
        (err instanceof ApiError && messages[err.code]) ||
          (err instanceof Error ? err.message : translate(language)("failed")),
      );
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

function useDirectory(active: boolean) {
  const [directory, setDirectory] = useState<Directory>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    api<Directory>("/api/people", { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) {
          setDirectory(result);
          setFailed(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setDirectory(undefined);
          setFailed(true);
        }
      });
    return () => controller.abort();
  }, [active]);
  return { directory, failed };
}

function groupSelection(
  directory: Directory | undefined,
  value: Selection,
  exclude: string[],
) {
  const group = directory?.groups.find((entry) => entry.id === value.groupId);
  const recipients =
    group?.members.filter((person) => !exclude.includes(person.username)) ?? [];
  return { group, recipients };
}

export function useInvite(
  kind: List["kind"],
  active: boolean,
  exclude: string[] = [],
  initialTarget?: Target,
) {
  const [value, onChange] = useState<Selection>(() => ({
    ...defaultInvite(kind),
    ...(initialTarget?.kind === "group"
      ? { groupId: initialTarget.id }
      : { username: initialTarget?.id ?? "" }),
  }));
  const source = useDirectory(active);
  const { recipients } = groupSelection(source.directory, value, exclude);
  const ready = value.groupId
    ? recipients.length > 0
    : validUsername(value.username);
  return {
    value,
    onChange,
    active,
    ready,
    source,
    exclude,
    recipients,
    initialTarget,
  };
}

export function InviteFields({
  language,
  kind,
  value,
  onChange,
  active = true,
  source,
  exclude = [],
  initialTarget,
  onConnections,
}: {
  language: Language;
  kind: List["kind"];
  value: Selection;
  onChange: (value: Selection) => void;
  active?: boolean;
  source?: ReturnType<typeof useDirectory>;
  exclude?: string[];
  initialTarget?: Target;
  onConnections?: () => void;
}) {
  const local = useDirectory(active && !source);
  const { directory, failed } = source ?? local;
  const excluded = new Set(exclude);
  const available = (person: Person) => !excluded.has(person.username);
  const { group, recipients } = groupSelection(directory, value, exclude);
  const friends = directory?.friends.filter(available) ?? [];
  const friendIds = new Set(friends.map((person) => person.id));
  const contacts =
    directory?.people.filter(
      (person) => available(person) && !friendIds.has(person.id),
    ) ?? [];
  const t = translate(language);
  const pl = language === "pl";
  function choose(username: string) {
    onChange({ role: value.role, username });
  }
  function options(label: string, entries: (Person | Group)[]) {
    if (!entries.length) return null;
    return (
      <div className="share-options" role="group" aria-label={label}>
        <small>{label}</small>
        <div className="share-contacts">
          {entries.map((entry) => {
            const isGroup = "members" in entry;
            const selected = isGroup
              ? value.groupId === entry.id
              : value.username === entry.username;
            const name = isGroup ? entry.name : entry.display_name;
            const avatar = isGroup ? entry.emoji : name[0]?.toUpperCase();
            return (
              <button
                type="button"
                className="share-contact"
                key={entry.id}
                aria-pressed={selected}
                onClick={() => {
                  if (selected) choose("");
                  else if (isGroup)
                    onChange({
                      username: "",
                      role: value.role,
                      groupId: entry.id,
                    });
                  else choose(entry.username);
                }}
              >
                <span className="share-avatar" aria-hidden="true">
                  {selected ? <Check size={18} /> : avatar}
                </span>
                <span className="share-name">
                  <strong>{name}</strong>
                  <small>
                    {isGroup
                      ? (pl ? "Osoby" : "Members") +
                        " · " +
                        entry.members.length
                      : "@" + entry.username}
                  </small>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  const selectedPerson =
    directory?.people.find((person) => person.username === value.username) ??
    friends.find((person) => person.username === value.username);
  const selectedName =
    selectedPerson?.display_name ??
    (initialTarget?.kind === "friend" && initialTarget.id === value.username
      ? initialTarget.name
      : undefined);
  const emptyGroupMessage = group
    ? pl
      ? "Nie ma kogo zaprosić."
      : "No one left to invite."
    : failed || directory
      ? pl
        ? "Grupa niedostępna."
        : "Group unavailable."
      : t("loading");
  const permissions = {
    editor: pl
      ? "Można dodawać, zmieniać i usuwać pozycje."
      : "They can add, edit and delete items.",
    completer: pl
      ? "Można oznaczać zachcianki jako spełnione bez edycji ich treści."
      : "They can mark wishes as fulfilled without editing them.",
    viewer: pl
      ? "Można tylko przeglądać listę."
      : "They can read the list without making changes.",
  };
  return (
    <div className="share-fields">
      {failed && !value.groupId && (
        <small role="status">
          {language === "pl"
            ? "Nie udało się wczytać kontaktów. Wpisz login."
            : "Contacts unavailable. Enter a username."}
        </small>
      )}
      {value.groupId ? (
        <div className="share-recipients">
          <div className="share-row">
            <strong>
              {group?.name ??
                (initialTarget?.id === value.groupId
                  ? initialTarget.name
                  : pl
                    ? "Grupa"
                    : "Group")}
            </strong>
            <button
              type="button"
              className="icon-button"
              aria-label={pl ? "Odznacz grupę" : "Clear group"}
              onClick={() => choose("")}
            >
              <X size={18} />
            </button>
          </div>
          <div role="status">
            {recipients.length ? (
              <>
                <span>
                  {recipients.map((person) => "@" + person.username).join(", ")}
                </span>
                <small>
                  {pl
                    ? "Zaprosisz tylko obecnych członków grupy. Późniejsze zmiany w grupie nie zmienią dostępu."
                    : "Only current members are invited. Later group changes won’t affect access."}
                </small>
              </>
            ) : (
              emptyGroupMessage
            )}
          </div>
        </div>
      ) : (
        <label className="field">
          <span>
            {t("inviteUsername")}
            {selectedName && " · " + selectedName}
          </span>
          <input
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            placeholder={language === "pl" ? "@login" : "@username"}
            disabled={!active}
            required={active}
            value={value.username}
            onChange={(event) =>
              choose(event.target.value.trim().replace(/^@/, "").toLowerCase())
            }
          />
        </label>
      )}
      {value.username && !validUsername(value.username) && (
        <small role="status">
          {language === "pl"
            ? "Od 3 do 24 znaków (a–z, 0–9, _ lub -)."
            : "Use 3 to 24 characters (a–z, 0–9, _ or -)."}
        </small>
      )}
      <div className="share-row">
        <span>{t("inviteRole")}</span>
        <Dropdown
          label={t("inviteRole")}
          choices={shareChoices(t, kind)}
          value={value.role}
          onChange={(role) => onChange({ ...value, role })}
        />
      </div>
      <small className="share-permission">{permissions[value.role]}</small>
      <Reveal
        open={!!(directory?.groups.length || friends.length || contacts.length)}
      >
        <div className="share-fields">
          {options(pl ? "Grupy" : "Groups", directory?.groups ?? [])}
          {options(pl ? "Znajomi" : "Friends", friends)}
          {options(pl ? "Kontakty" : "Contacts", contacts)}
        </div>
      </Reveal>
      {onConnections && (
        <button
          type="button"
          className="share-connections"
          onClick={onConnections}
        >
          {pl ? "Zarządzaj znajomymi i grupami" : "Manage friends and groups"}
        </button>
      )}
    </div>
  );
}

function useListFields(
  language: Language,
  initialName: string,
  initialEmoji: string,
  onClose: () => void,
  placeholder?: string,
) {
  const [name, setName] = useState(initialName);
  const [emoji, setEmoji] = useState(initialEmoji);
  const [mode, setMode] = useState<EmojiPickerMode>({ kind: "closed" });
  const picking = mode.kind !== "closed";
  const fields = (
    <EmojiPicker
      language={language}
      value={emoji}
      onChange={setEmoji}
      mode={mode}
      onModeChange={setMode}
    >
      <label className="field grow">
        <span>{translate(language)("title")}</span>
        <input
          required
          placeholder={placeholder}
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
    </EmojiPicker>
  );
  return {
    name: name.trim(),
    emoji,
    setEmoji,
    fields,
    picking,
    onEscape: () => (picking ? setMode({ kind: "closed" }) : onClose()),
  };
}

export function ListEditor({
  language,
  initialKind = "shopping",
  initialTarget,
  onCreated,
  onSave,
  onClose,
}: SheetProps & {
  initialKind?: List["kind"];
  initialTarget?: Target;
  onSave: (
    value: Sharing & {
      name: string;
      kind: List["kind"];
      emoji: string;
    },
  ) => Promise<List | null>;
  onCreated: (created: List | null) => void;
}) {
  const created = useRef<List | null | undefined>(undefined);
  const t = translate(language);
  const [kind, setKind] = useState(initialKind);
  const [shared, setShared] = useState(!!initialTarget);
  const invite = useInvite(kind, shared, [], initialTarget);
  const { username, groupId, role } = invite.value;
  const { busy, error, run } = useSharingAction(language);
  const { name, emoji, setEmoji, fields, picking, onEscape } = useListFields(
    language,
    "",
    icons[kind],
    onClose,
    kind === "shopping"
      ? language === "pl"
        ? "Zakupy na weekend"
        : "Weekend groceries"
      : undefined,
  );
  const ready = name && (!shared || invite.ready);
  const dismissRef = useRef<(() => void) | null>(null);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || picking) return;
    void run(async () => {
      created.current = await onSave({
        name,
        kind,
        emoji,
        ...(!shared
          ? {}
          : groupId
            ? { shareGroup: { id: groupId, role } }
            : { shareWith: { username, role } }),
      });
      dismissRef.current?.();
    });
  }
  return (
    <DialogShell
      dismissRef={dismissRef}
      language={language}
      title={t("newList")}
      onClose={() =>
        created.current === undefined ? onClose() : onCreated(created.current)
      }
      onEscape={onEscape}
      dismissible={!busy}
    >
      <form className="sharing sheet-form" onSubmit={submit} inert={busy}>
        <div inert={picking}>
          <Segments<List["kind"]>
            label={t("listType")}
            value={kind}
            choices={[
              { value: "shopping", label: t("shopping") },
              { value: "wishes", label: t("wishList") },
              { value: "checklist", label: t("checklist") },
            ]}
            onChange={(next) => {
              if (emoji === icons[kind]) setEmoji(icons[next]);
              setKind(next);
              if (role !== "viewer")
                invite.onChange({
                  ...invite.value,
                  role: defaultInvite(next).role,
                });
            }}
          />
        </div>
        {fields}
        <div className="share-fields" inert={picking}>
          <label className="list-share-option share-row">
            <span>{t("shareOnCreate")}</span>
            <input
              type="checkbox"
              className="switch"
              checked={shared}
              onChange={(event) => setShared(event.target.checked)}
            />
          </label>
          <Reveal open={shared} bringIntoView>
            <InviteFields language={language} kind={kind} {...invite} />
          </Reveal>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="primary" disabled={busy || !ready}>
            {busy ? t("saving") : shared ? t("createSharedList") : t("create")}
          </button>
        </div>
      </form>
    </DialogShell>
  );
}

export function ListActionDialog({
  language,
  list,
  action,
  onConfirm,
  onClose,
}: SheetProps & {
  list: List;
  action: "rename" | "delete" | "leave";
  onConfirm: (
    name: string,
    accent: string | null,
    emoji: string,
  ) => Promise<void>;
}) {
  const t = translate(language);
  const editing = action === "rename";
  const [accent, setAccent] = useState(list.accent);
  const { busy, error, run } = useSharingAction(language);
  const { name, emoji, fields, picking, onEscape } = useListFields(
    language,
    list.name,
    list.emoji,
    onClose,
  );
  const colorLabel = language === "pl" ? "Kolor listy" : "List color";
  const dismissRef = useRef<(() => void) | null>(null);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (picking || (editing && !name)) return;
    void run(async () => {
      await onConfirm(name, accent, emoji);
      dismissRef.current?.();
    });
  }
  return (
    <DialogShell
      dismissRef={dismissRef}
      language={language}
      title={t(editing ? "edit" : action)}
      onClose={onClose}
      onEscape={onEscape}
      dismissible={!busy}
    >
      <form className="sharing sheet-form" onSubmit={submit} inert={busy}>
        {editing ? (
          fields
        ) : (
          <p>
            {t(action === "delete" ? "confirmDelete" : "confirmLeave")}{" "}
            <strong>{list.name}</strong>
          </p>
        )}
        <div className="share-fields" inert={picking}>
          {editing && (
            <div className="share-row">
              <div className="share-color">
                <ColorPicker
                  value={accent}
                  label={colorLabel}
                  language={language}
                  onChange={setAccent}
                />
                <span>
                  {colorLabel}
                  <small>
                    {language === "pl" ? "Dla wszystkich" : "For everyone"}
                  </small>
                </span>
              </div>
              <button
                type="button"
                className="icon-button"
                disabled={!accent}
                aria-label={t("reset")}
                title={t("reset")}
                onClick={() => setAccent(null)}
              >
                <RotateCcw size={18} />
              </button>
            </div>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="share-actions">
            <button
              type="button"
              className="secondary"
              autoFocus={!editing}
              onClick={() => dismissRef.current?.()}
            >
              {t("cancel")}
            </button>
            <button
              type="submit"
              className={editing ? "primary" : "secondary danger"}
              disabled={busy || (editing && !name)}
            >
              {busy ? t("saving") : t(editing ? "save" : action)}
            </button>
          </div>
        </div>
      </form>
    </DialogShell>
  );
}
