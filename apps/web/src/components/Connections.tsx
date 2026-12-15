import {
  Check,
  ChevronRight,
  Ellipsis,
  Link2,
  ListPlus,
  MessageCircle,
  Plus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";

import { api, ApiError, del, patch, post } from "@/lib/api";
import { type Language, translate } from "@/lib/i18n";
import type { Viewer } from "@/lib/models";
import type { Directory, Group, Person } from "@/lib/social";

import { EmojiPicker, type EmojiPickerMode } from "./EmojiPicker";
import { validUsername } from "./Sharing";
import { DialogShell } from "./Sheet";
import { useConfirmation } from "./ui/Confirmation";
import "./account.css";
import "./connections.css";

type Props = {
  language: Language;
  viewer: Viewer;
  actions: ReactNode;
  refresh: () => Promise<unknown>;
  onShare: (target: {
    id: string;
    name: string;
    kind: "group" | "friend";
  }) => void;
  onMessage: (username: string) => void;
  onProfile: (id: string) => void;
  initialUsername?: string;
};
type Panel =
  | { kind: "invite"; username: string }
  | { kind: "friend"; person: Person }
  | { kind: "group"; group?: Group };

function handle(value: string) {
  return value.trim().replace(/^@/, "").toLowerCase();
}

function Username({
  language,
  value,
  onChange,
}: {
  language: Language;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="field">
      <span>{translate(language)("username")}</span>
      <input
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder={language === "pl" ? "@login" : "@username"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && !validUsername(handle(value)) && (
        <small>
          {language === "pl"
            ? "3–24 znaki: a–z, 0–9, _ lub -"
            : "3–24 characters: a–z, 0–9, _ or -"}
        </small>
      )}
    </label>
  );
}

function Identity({
  person,
  onProfile,
}: {
  person: Person;
  onProfile?: Props["onProfile"];
}) {
  const content = (
    <>
      <span className="account-avatar" aria-hidden>
        {person.avatar ?? Array.from(person.display_name)[0]?.toUpperCase()}
      </span>
      <span className="connection-label">
        <strong>{person.display_name}</strong>
        <small>@{person.username}</small>
      </span>
    </>
  );
  return onProfile ? (
    <button
      className="connection-identity"
      onClick={() => onProfile(person.id)}
    >
      {content}
    </button>
  ) : (
    <div className="connection-identity">{content}</div>
  );
}

export function Connections({
  language,
  viewer,
  actions,
  refresh,
  onShare,
  onMessage,
  onProfile,
  initialUsername,
}: Props) {
  const t = translate(language),
    pl = language === "pl";
  const dismissRef = useRef<(() => void) | null>(null);
  const [directory, setDirectory] = useState<Directory>();
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [panel, setPanel] = useState<Panel | undefined>(() =>
    initialUsername ? { kind: "invite", username: initialUsername } : undefined,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const { ask, prompt } = useConfirmation(language);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(timer);
  }, [copied]);
  useEffect(() => {
    const controller = new AbortController();
    void api<Directory>("/api/people", { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setDirectory(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setRefreshing(false);
      });
    return () => controller.abort();
  }, [attempt, viewer.id]);

  function reload() {
    setRefreshing(true);
    setFailed(false);
    setAttempt((n) => n + 1);
  }
  function open(next?: Panel) {
    if (!next && new URLSearchParams(location.search).has("friend"))
      history.replaceState(history.state, "", "/?view=people");
    setPanel(next);
    setError("");
    setCopied(false);
  }
  async function mutate(task: () => Promise<unknown>, updateHome = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await task();
      if (dismissRef.current) dismissRef.current();
      else open();
      reload();
      if (updateHome)
        void refresh().catch(() =>
          setError(
            pl ? "Nie udało się odświeżyć list." : "Could not refresh lists.",
          ),
        );
    } catch (err) {
      const messages: Record<string, string> = {
        user_not_found: pl
          ? "Nie znaleziono konta. Sprawdź login."
          : "Account not found. Check the username.",
        self_invite: pl
          ? "To Twój login. Podaj login innej osoby."
          : "That’s your username. Enter someone else’s.",
        friendship_exists: pl
          ? "Jesteście już znajomymi lub zaproszenie czeka na odpowiedź."
          : "Already friends or a request is pending.",
        not_found: pl
          ? "To zaproszenie lub grupa już nie istnieje."
          : "This request or group no longer exists.",
      };
      setError((err instanceof ApiError && messages[err.code]) || t("failed"));
      if (
        err instanceof ApiError &&
        ["not_found", "friendship_exists"].includes(err.code)
      )
        reload();
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    const url = new URL(
      "/?friend=" + encodeURIComponent(viewer.username),
      location.origin,
    );
    setError("");
    try {
      await navigator.clipboard.writeText(url.href);
      setCopied(true);
    } catch {
      setCopied(false);
      setError(
        pl ? "Nie udało się skopiować linku." : "Could not copy the link.",
      );
    }
  }
  const add = pl ? "Dodaj znajomego" : "Add friend";
  const create = pl ? "Nowa grupa" : "New group";
  const remove = pl ? "Usuń ze znajomych" : "Remove friend";
  const known = new Set(
    [
      ...(directory?.friends ?? []),
      ...(directory?.incoming ?? []),
      ...(directory?.outgoing ?? []),
    ].map((p) => p.id),
  );
  const profileIds = new Set(directory?.people.map((p) => p.id));
  const contacts = directory?.people.filter((p) => !known.has(p.id)) ?? [];
  const warning = error && (
    <p className="error" role="alert">
      {error}
    </p>
  );
  function rows(
    title: string,
    people: Person[],
    kind: "incoming" | "outgoing" | "friends" | "contacts",
  ) {
    if (!people.length) return null;
    return (
      <section className={"connections-" + kind}>
        <h2 className="account-caption">
          {title} · {people.length}
        </h2>
        <ul className="account-group">
          {people.map((person) => {
            const path = "/api/friends/" + encodeURIComponent(person.id);
            return (
              <li className="connection-row" key={person.id}>
                <Identity
                  person={person}
                  onProfile={
                    kind === "friends" || profileIds.has(person.id)
                      ? onProfile
                      : undefined
                  }
                />
                {kind === "incoming" ? (
                  <div className="connection-decision">
                    <button
                      className="secondary"
                      onClick={() => void mutate(() => del(path), true)}
                    >
                      {t("decline")}
                    </button>
                    <button
                      className="primary"
                      onClick={() =>
                        void mutate(() => post(path + "/accept"), true)
                      }
                    >
                      {t("accept")}
                    </button>
                  </div>
                ) : kind === "outgoing" ? (
                  <button
                    className="account-link"
                    onClick={() => void mutate(() => del(path), true)}
                  >
                    {pl ? "Wycofaj" : "Withdraw"}
                  </button>
                ) : kind === "contacts" ? (
                  <button
                    className="icon-button"
                    aria-label={add + " @" + person.username}
                    onClick={() =>
                      open({ kind: "invite", username: person.username })
                    }
                  >
                    <UserPlus size={20} />
                  </button>
                ) : (
                  <>
                    <button
                      className="icon-button"
                      aria-label={
                        (pl ? "Napisz do @" : "Message @") + person.username
                      }
                      onClick={() => onMessage(person.username)}
                    >
                      <MessageCircle size={21} />
                    </button>
                    <button
                      className="icon-button"
                      aria-label={
                        (pl ? "Opcje @" : "Options @") + person.username
                      }
                      onClick={() => open({ kind: "friend", person })}
                    >
                      <Ellipsis size={22} />
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    );
  }
  return (
    <section className="content-view connections">
      <div className="section-heading">
        <h1>{pl ? "Znajomi" : "Friends"}</h1>
        <div className="heading-actions">{actions}</div>
      </div>
      <div inert={busy || refreshing} aria-busy={busy || refreshing}>
        <div className="account-group">
          <button
            className="account-row"
            onClick={() => open({ kind: "invite", username: "" })}
          >
            <UserPlus size={21} />
            {add}
            <ChevronRight size={17} />
          </button>
          <button className="account-row" onClick={() => void copy()}>
            {copied ? <Check size={21} /> : <Link2 size={21} />}
            <span role="status">
              {copied
                ? pl
                  ? "Skopiowano link"
                  : "Link copied"
                : pl
                  ? "Kopiuj link do zaproszenia"
                  : "Copy invite link"}
            </span>
          </button>
        </div>
        {!panel && warning}
        {failed ? (
          <div className="account-status" role="alert">
            {pl
              ? "Nie udało się pobrać kontaktów."
              : "Could not load contacts."}
            <button className="secondary" onClick={reload}>
              {t("retry")}
            </button>
          </div>
        ) : !directory ? (
          <p className="account-status" role="status">
            {t("loading")}…
          </p>
        ) : (
          <>
            {rows(
              pl ? "Zaproszenia" : "Friend requests",
              directory.incoming,
              "incoming",
            )}
            <h2 className="account-caption">
              {pl ? "Moje grupy" : "My groups"}
            </h2>
            <div className="account-group">
              {directory.groups.map((group) => (
                <div key={group.id} className="connection-row">
                  <button
                    className="connection-identity"
                    aria-label={t("edit") + " " + group.name}
                    onClick={() => open({ kind: "group", group })}
                  >
                    <span className="connection-emoji" aria-hidden>
                      {group.emoji}
                    </span>
                    <span className="connection-label">
                      <strong>{group.name}</strong>
                      <small>
                        {group.members.map((p) => p.display_name).join(", ")}
                      </small>
                    </span>
                    <ChevronRight size={16} />
                  </button>
                  <button
                    className="icon-button"
                    disabled={!group.members.length}
                    aria-label={t("newList") + " · " + group.name}
                    onClick={() =>
                      onShare({ id: group.id, name: group.name, kind: "group" })
                    }
                  >
                    <ListPlus size={23} />
                  </button>
                </div>
              ))}
              <button
                className="account-row"
                onClick={() => open({ kind: "group" })}
              >
                <Users size={21} />
                {create}
              </button>
            </div>
            {!directory.groups.length && (
              <p className="account-foot">
                {pl
                  ? "Zapisz grupę, żeby zapraszać kilka osób do nowej listy jednym ruchem."
                  : "Save a group to invite several people to a new list at once."}
              </p>
            )}
            {rows(pl ? "Znajomi" : "Friends", directory.friends, "friends")}
            {rows(
              pl ? "Wysłane zaproszenia" : "Sent requests",
              directory.outgoing,
              "outgoing",
            )}
            {rows(
              pl ? "Ze wspólnych list" : "From shared lists",
              contacts,
              "contacts",
            )}
          </>
        )}
      </div>
      {panel?.kind === "invite" && (
        <DialogShell
          dismissRef={dismissRef}
          language={language}
          title={add}
          onClose={() => open()}
          dismissible={!busy}
        >
          <form
            className="sheet-form sharing"
            inert={busy}
            onSubmit={(event) => {
              event.preventDefault();
              const username = handle(panel.username);
              if (validUsername(username))
                void mutate(() => post("/api/friends", { username }));
            }}
          >
            <Username
              language={language}
              value={panel.username}
              onChange={(username) => open({ kind: "invite", username })}
            />
            {warning}
            <button
              className="primary"
              disabled={!validUsername(handle(panel.username))}
            >
              {pl ? "Wyślij zaproszenie" : "Send friend request"}
            </button>
          </form>
        </DialogShell>
      )}
      {panel?.kind === "friend" && (
        <DialogShell
          dismissRef={dismissRef}
          language={language}
          title={"@" + panel.person.username}
          onClose={() => open()}
          dismissible={!busy}
        >
          <div className="sheet-form" inert={busy}>
            <button
              className="primary"
              onClick={() => {
                open();
                onShare({
                  kind: "friend",
                  id: panel.person.username,
                  name: panel.person.display_name,
                });
              }}
            >
              <ListPlus size={22} />
              {t("newList")}
            </button>
            <button
              className="secondary danger"
              onClick={() =>
                ask({
                  title: pl
                    ? "Usunąć @" + panel.person.username + " ze znajomych?"
                    : "Remove @" + panel.person.username + " from friends?",
                  label: t("delete"),
                  danger: true,
                  run: () =>
                    mutate(
                      () =>
                        del(
                          "/api/friends/" + encodeURIComponent(panel.person.id),
                        ),
                      true,
                    ),
                })
              }
            >
              {remove}
            </button>
            {warning}
          </div>
          {prompt}
        </DialogShell>
      )}
      {panel?.kind === "group" && (
        <GroupEditor
          dismissRef={dismissRef}
          language={language}
          group={panel.group}
          people={directory?.people ?? []}
          busy={busy}
          warning={warning}
          onClose={() => open()}
          mutate={mutate}
        />
      )}
    </section>
  );
}

function GroupEditor({
  dismissRef,
  language,
  group,
  people,
  busy,
  warning,
  onClose,
  mutate,
}: {
  language: Language;
  group?: Group;
  dismissRef: RefObject<(() => void) | null>;
  people: Person[];
  busy: boolean;
  warning: ReactNode;
  onClose: () => void;
  mutate: (task: () => Promise<unknown>) => Promise<void>;
}) {
  const pl = language === "pl",
    t = translate(language);
  const [mode, setMode] = useState<EmojiPickerMode>({ kind: "closed" });
  const [name, setName] = useState(group?.name ?? "");
  const [emoji, setEmoji] = useState(group?.emoji ?? "👋");
  const [members, setMembers] = useState(
    () => group?.members.map((p) => p.username) ?? [],
  );
  const [draft, setDraft] = useState("");
  const { ask, prompt } = useConfirmation(language);
  const path =
    "/api/groups" + (group ? "/" + encodeURIComponent(group.id) : "");
  const username = handle(draft);
  const duplicate = members.includes(username);
  const canAdd = validUsername(username) && !duplicate && members.length < 20;
  const available = people.filter((p) => !members.includes(p.username));
  const title = group
    ? pl
      ? "Edytuj grupę"
      : "Edit group"
    : pl
      ? "Nowa grupa"
      : "New group";
  const picking = mode.kind !== "closed";
  function save() {
    const data = { name: name.trim(), emoji, usernames: members };
    void mutate(() => (group ? patch(path, data) : post(path, data)));
  }
  return (
    <DialogShell
      dismissRef={dismissRef}
      language={language}
      title={title}
      onClose={onClose}
      dismissible={!busy}
      onEscape={() => (picking ? setMode({ kind: "closed" }) : onClose())}
    >
      <div className="sharing sheet-form" inert={busy}>
        <EmojiPicker
          language={language}
          value={emoji}
          onChange={setEmoji}
          mode={mode}
          onModeChange={setMode}
        >
          <label className="field grow">
            <span>{pl ? "Nazwa grupy" : "Group name"}</span>
            <input
              placeholder={pl ? "Rodzina" : "Family"}
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
        </EmojiPicker>
        <small>
          {pl
            ? "Tylko Ty widzisz grupę. Zaproszenia wyślesz przy tworzeniu listy. Zmiany w grupie nie wpłyną na istniejące listy."
            : "Only you see this group. Invitations go out when you create a list. Group changes leave existing lists untouched."}
        </small>
        <div className="connection-members">
          <small>
            {pl ? "Osoby" : "Members"} · {members.length}/20
          </small>
          {members.map((member) => (
            <button
              key={member}
              className="secondary"
              aria-label={t("delete") + " @" + member}
              onClick={() =>
                setMembers(members.filter((item) => item !== member))
              }
            >
              @{member}
              <X size={15} />
            </button>
          ))}
        </div>
        {members.length < 20 && (
          <>
            {available.length > 0 && (
              <div
                className="share-contacts"
                role="group"
                aria-label={pl ? "Kontakty" : "Contacts"}
              >
                {available.map((person) => (
                  <button
                    key={person.id}
                    className="share-contact"
                    onClick={() => {
                      setMembers([...members, person.username]);
                      if (username === person.username || members.length === 19)
                        setDraft("");
                    }}
                  >
                    <Plus size={18} />
                    <span className="share-name">
                      <strong>{person.display_name}</strong>
                      <small>@{person.username}</small>
                    </span>
                  </button>
                ))}
              </div>
            )}
            <form
              className="connection-add"
              onSubmit={(event) => {
                event.preventDefault();
                if (canAdd) {
                  setMembers([...members, username]);
                  setDraft("");
                }
              }}
            >
              <Username value={draft} onChange={setDraft} language={language} />
              <button className="secondary" disabled={!canAdd}>
                {t("add")}
              </button>
            </form>
            {duplicate && (
              <small>
                {pl ? "Ta osoba jest już w grupie." : "Already in this group."}
              </small>
            )}
          </>
        )}
        {warning}
        <button
          className="primary"
          disabled={
            !name.trim() || !members.length || !!draft.trim() || picking
          }
          onClick={save}
        >
          {t("save")}
        </button>
        {group && (
          <button
            className="secondary danger"
            onClick={() =>
              ask({
                title: pl
                  ? "Usunąć grupę „" + group.name + "”?"
                  : "Delete “" + group.name + "”?",
                label: t("delete"),
                danger: true,
                run: () => mutate(() => del(path)),
              })
            }
          >
            {pl ? "Usuń grupę" : "Delete group"}
          </button>
        )}
      </div>
      {prompt}
    </DialogShell>
  );
}
