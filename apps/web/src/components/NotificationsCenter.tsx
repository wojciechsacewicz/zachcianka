import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Inbox,
  SquarePen,
  X,
} from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { api, ApiError, post } from "@/lib/api";
import { imagesFromClipboard, imagesFromPaste } from "@/lib/clipboard-images";
import { type Language, translate } from "@/lib/i18n";
import { usePanelMotion } from "@/lib/motion";
import { compressWishImage } from "@/lib/wish-images";

import { ImagePicker } from "./ImagePicker";
import { cropIcon, MessageIcon, MessageIconPicker } from "./MessageIcon";
import { Photo } from "./Photo";
import { RichEditor } from "./RichEditor";
import { Dropdown } from "./ui/Controls";
import { Reveal } from "./ui/Reveal";
import { Description } from "./WishDescription";
import "./account.css";
import "./composer.css";
import "./messages.css";

export type Notification = {
  id: string;
  icon: string;
  sender_name: string;
  sender_username: string;
  title: string;
  message: string;
  image_type: string | null;
  redirect_url: string | null;
  created_at: string;
  read_at: string | null;
};
type Inbox = {
  notifications: Notification[];
  nextCursor: string | null;
  unread: number;
};
type Recipient = { id: string; username: string; display_name: string };

const copy = {
  pl: {
    one: "Możesz dodać jedno zdjęcie.",
    photo: "Zdjęcie w wiadomości",
    inbox: "Powiadomienia",
    newMessage: "Nowa wiadomość",
    to: "Do kogo",
    subject: "Tytuł",
    message: "Wiadomość",
    link: "Link po kliknięciu (opcjonalnie)",
    send: "Wyślij",
    older: "Starsze wiadomości",
    empty: "Brak wiadomości",
    from: "Od",
    back: "Wróć",
    open: "Otwórz link",
    unread: "Nieprzeczytane",
    sent: "Zapisano w skrzynce odbiorcy",
    noRecipients: "Dodaj znajomego lub udostępnij listę.",
    connections: "Znajomi",
    extras: "Zdjęcie i link",
    unknown: "Nie udało się pobrać powiadomień.",
    choose: "Wybierz odbiorcę",
  },
  en: {
    one: "You can attach one photo.",
    photo: "Message photo",
    inbox: "Notifications",
    newMessage: "New message",
    to: "Recipient",
    subject: "Title",
    message: "Message",
    link: "Link when opened (optional)",
    send: "Send",
    older: "Older messages",
    empty: "No messages yet",
    from: "From",
    back: "Back",
    open: "Open link",
    unread: "Unread",
    sent: "Saved to recipient's inbox",
    noRecipients: "Add a friend or share a list first.",
    connections: "Friends",
    extras: "Photo and link",
    unknown: "Couldn't load notifications.",
    choose: "Choose a recipient",
  },
};

type Props = {
  language: Language;
  onUnread: (count: number) => void;
  exit: ReactNode;
  composeFor?: string;
  onConnections?: () => void;
  onComposeClosed?: () => void;
};
const blank = {
  recipientUsername: "",
  title: "",
  message: "",
  redirectUrl: "",
};

function imagePayload(url: string) {
  if (!url) return;
  return { mime_type: url.slice(5, url.indexOf(";")), data: url.split(",")[1] };
}

function recipientLink(value: string | null) {
  if (!value || value.includes("\\") || value.startsWith("//")) return null;
  try {
    const url = new URL(value, location.origin);
    if (value.startsWith("/"))
      return url.origin === location.origin ? value : null;
    return /^https:\/\//i.test(value) && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function Timestamp({
  value,
  language,
  full = false,
}: {
  value: string;
  language: Language;
  full?: boolean;
}) {
  const date = new Date(value);
  const today = date.toDateString() === new Date().toDateString();
  return (
    <time dateTime={value}>
      {date.toLocaleString(language === "pl" ? "pl-PL" : "en-GB", {
        dateStyle: full ? "medium" : today ? undefined : "short",
        timeStyle: full || today ? "short" : undefined,
      })}
    </time>
  );
}

export function NotificationsCenter({
  language,
  onUnread,
  exit,
  composeFor,
  onConnections,
  onComposeClosed,
}: Props) {
  const t = copy[language];
  const ui = translate(language);
  const [rows, setRows] = useState<Notification[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [people, setPeople] = useState<Recipient[]>();
  const [selected, setSelected] = useState<Notification>();
  const [writing, setWriting] = useState(!!composeFor);
  const [draft, setDraft] = useState({
    ...blank,
    recipientUsername: composeFor ?? "",
  });
  const [icon, setIcon] = useState("message");
  const [expanded, setExpanded] = useState(false);
  const [photo, setPhoto] = useState("");
  const [preparing, setPreparing] = useState(false);
  const operation = useRef<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!composeFor) return;
    setWriting(true);
    setSelected(undefined);
    setSent(false);
    setError("");
    setDraft({ ...blank, recipientUsername: composeFor });
    operation.current = null;
    setPhoto("");
    setIcon("message");
    setExpanded(false);
  }, [composeFor]);

  function closeCompose() {
    setWriting(false);
    setPeople(undefined);
    setError("");
    onComposeClosed?.();
  }

  useEffect(() => {
    if (!sent) return;
    const timer = window.setTimeout(() => setSent(false), 3600);
    return () => window.clearTimeout(timer);
  }, [sent]);

  const load = useCallback(
    async (after?: string) => {
      const params = new URLSearchParams({ limit: "20" });
      if (after) params.set("cursor", after);
      const page = await api<Inbox>("/api/notifications?" + params);
      setRows((old) =>
        after
          ? old.concat(
              page.notifications.filter(
                (row) => !old.some((item) => item.id === row.id),
              ),
            )
          : page.notifications,
      );
      setCursor(page.nextCursor);
      onUnread(page.unread);
    },
    [onUnread],
  );

  const open = useCallback(async (id: string, follow = false) => {
    const { notification } = await post<{ notification: Notification }>(
      "/api/notifications/" + encodeURIComponent(id) + "/read",
    );
    setSelected(notification);
    setRows((old) => old.map((row) => (row.id === id ? notification : row)));
    const link = recipientLink(notification.redirect_url);
    if (follow && link?.startsWith("/")) location.assign(link);
  }, []);

  useEffect(() => {
    let active = true;
    const url = new URL(location.href);
    const id = url.searchParams.get("notification");
    async function start() {
      if (id) {
        try {
          await open(id, url.searchParams.get("open") === "1");
          if (!active) return;
          url.searchParams.delete("notification");
          url.searchParams.delete("open");
          url.searchParams.set("view", "inbox");
          history.replaceState(history.state, "", url);
        } catch {
          if (active) setError(t.unknown);
        }
      }
      if (active) await load();
    }
    void start()
      .catch(() => {
        if (active) setError(t.unknown);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [load, open, retry, t.unknown]);

  useEffect(() => {
    if (!writing) return;
    const controller = new AbortController();
    void api<{ people: Recipient[] }>("/api/notifications/recipients", {
      signal: controller.signal,
    })
      .then((data) => setPeople(data.people))
      .catch(() => {
        if (!controller.signal.aborted) setError(t.unknown);
      });
    return () => controller.abort();
  }, [writing, retry, t.unknown]);

  async function browse(action: () => Promise<void>) {
    setLoading(true);
    setSent(false);
    setError("");
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t.unknown);
    } finally {
      setLoading(false);
    }
  }

  function edit(field: keyof typeof blank, value: string) {
    operation.current = null;
    setError("");
    setDraft((old) => ({ ...old, [field]: value }));
  }

  function changeIcon(value: string) {
    operation.current = null;
    setIcon(value);
    setError("");
  }

  async function uploadIcon(file: File) {
    if (file.size > 20 * 1024 * 1024) return setError(ui("imageInputTooLarge"));
    setPreparing(true);
    try {
      changeIcon(await cropIcon(file));
    } catch {
      setError(ui("imagePrepareFailed"));
    } finally {
      setPreparing(false);
    }
  }

  function changePhoto(value: string) {
    operation.current = null;
    setPhoto(value);
    setExpanded(true);
    setError("");
  }

  async function addPhoto(files?: File[]) {
    if (sending || preparing) return;
    setPreparing(true);
    setError("");
    try {
      const selection = files ?? (await imagesFromClipboard());
      if (!selection.length) return setError(ui("clipboardEmpty"));
      if (photo || selection.length !== 1) return setError(t.one);
      const image = await compressWishImage(selection[0]!, {
        tooLarge: ui("imageInputTooLarge"),
        failed: ui("imagePrepareFailed"),
        tooDetailed: ui("imageTooDetailed"),
      });
      URL.revokeObjectURL(image.url);
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error(ui("imagePrepareFailed")));
        reader.readAsDataURL(image.blob);
      });
      changePhoto(url);
    } catch (reason) {
      setError(
        reason instanceof Error &&
          !(reason instanceof DOMException) &&
          reason.message !== "clipboard_unsupported"
          ? reason.message
          : ui("clipboardUnavailable"),
      );
    } finally {
      setPreparing(false);
    }
  }

  const recipient = people?.find(
    (person) => person.username === draft.recipientUsername,
  );
  const canSend =
    !sending &&
    !preparing &&
    !!draft.title.trim() &&
    !!draft.message.trim() &&
    !!recipient;

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSend) return;
    setSending(true);
    setError("");
    operation.current ??= crypto.randomUUID();
    try {
      const result = await post<{ saved: boolean }>("/api/notifications", {
        image: imagePayload(photo),
        icon: icon.startsWith("data:") ? "custom" : icon,
        iconImage: icon.startsWith("data:") ? imagePayload(icon) : undefined,
        ...draft,
        redirectUrl: draft.redirectUrl.trim() || null,
        idempotencyKey: operation.current,
      });
      if (!result.saved) throw new Error(ui("failed"));
      operation.current = null;
      setPhoto("");
      setDraft({ ...blank, recipientUsername: draft.recipientUsername });
      setIcon("message");
      setExpanded(true);
      closeCompose();
      setSent(true);
      await load();
    } catch (reason) {
      setError(
        reason instanceof ApiError && reason.code === "attachment_limit"
          ? ui("imageStorageFull")
          : reason instanceof Error
            ? reason.message
            : ui("failed"),
      );
    } finally {
      setSending(false);
    }
  }

  const pane = writing ? "compose" : selected ? "detail" : "inbox";
  const panel = usePanelMotion<HTMLElement>(pane, pane === "inbox" ? 0 : 1);
  const link = recipientLink(selected?.redirect_url ?? null);
  return (
    <section ref={panel} tabIndex={-1} className="content-view inbox-page">
      <div className="section-heading">
        {selected && !writing ? (
          <button
            className="account-link"
            onClick={() => setSelected(undefined)}
          >
            <ChevronLeft size={20} />
            {t.back}
          </button>
        ) : (
          <h1>{writing ? t.newMessage : t.inbox}</h1>
        )}
        <div className="heading-actions">
          <button
            type="button"
            className="icon-button"
            disabled={sending || preparing || (!writing && loading)}
            aria-label={writing ? t.back : t.newMessage}
            onClick={() => {
              if (writing) return closeCompose();
              setWriting(true);
              setExpanded(!!(photo || draft.redirectUrl));
              setPeople(undefined);
              setSelected(undefined);
              setSent(false);
              setError("");
            }}
          >
            {writing ? <ChevronLeft size={22} /> : <SquarePen size={21} />}
          </button>
          {exit}
        </div>
      </div>
      {sent && (
        <p className="toast" role="status">
          <Check size={18} />
          {t.sent}
        </p>
      )}
      {error && (
        <div role="alert" className="error">
          {error}
          {(!writing || !people) && (
            <button
              className="account-link"
              onClick={() => {
                setError("");
                setLoading(true);
                setRetry(retry + 1);
              }}
            >
              {ui("retry")}
            </button>
          )}
        </div>
      )}
      <div key={pane} className="inbox-panel">
        {writing ? (
          <form
            className="inbox-compose"
            onSubmit={send}
            onPasteCapture={(event) => {
              const files = imagesFromPaste(event.clipboardData);
              if (!files.length) return;
              event.preventDefault();
              void addPhoto(files);
            }}
          >
            {!people ? (
              !error && <p role="status">{ui("loading")}…</p>
            ) : !people.length ? (
              <div className="account-status">
                <p>{t.noRecipients}</p>
                {onConnections && (
                  <button
                    type="button"
                    className="account-link"
                    onClick={() => {
                      closeCompose();
                      onConnections();
                    }}
                  >
                    {t.connections}
                  </button>
                )}
              </div>
            ) : (
              <fieldset className="account-group" disabled={sending}>
                <div className="account-recipient">
                  <Dropdown
                    label={t.to}
                    showLabel
                    placeholder={t.choose}
                    required
                    disabled={sending}
                    choices={people.map((person) => ({
                      value: person.username,
                      label:
                        person.display_name + " (@" + person.username + ")",
                    }))}
                    value={recipient?.username ?? ""}
                    onChange={(value) => edit("recipientUsername", value)}
                  />
                </div>
                <div className="message-heading">
                  <MessageIconPicker
                    language={language}
                    disabled={preparing}
                    value={icon}
                    onChange={changeIcon}
                    onUpload={uploadIcon}
                  />
                  <label className="account-input">
                    <input
                      aria-label={t.subject}
                      placeholder={t.subject}
                      maxLength={120}
                      required
                      value={draft.title}
                      onChange={(e) => edit("title", e.target.value)}
                    />
                  </label>
                </div>
                <div className="composer inbox-editor">
                  <RichEditor
                    language={language}
                    value={draft.message}
                    messageLabel={t.message}
                    onChange={(value) => edit("message", value)}
                  />
                </div>
                <div className="message-extras">
                  <button
                    type="button"
                    className="disclosure-toggle"
                    aria-expanded={expanded}
                    onClick={() => setExpanded(!expanded)}
                  >
                    {t.extras} <ChevronRight size={17} aria-hidden />
                  </button>
                  <Reveal open={expanded} bringIntoView>
                    <div className="composer inbox-editor">
                      <div className="composer-photos" aria-busy={preparing}>
                        {photo ? (
                          <div className="composer-thumbs">
                            <figure>
                              <Photo
                                language={language}
                                sources={[photo]}
                                alt={t.photo}
                              >
                                <img src={photo} alt={t.photo} />
                              </Photo>
                              <button
                                type="button"
                                className="icon-button"
                                aria-label={ui("removePhoto")}
                                onClick={() => changePhoto("")}
                              >
                                <X size={16} />
                              </button>
                            </figure>
                          </div>
                        ) : (
                          <ImagePicker
                            language={language}
                            disabled={preparing}
                            kind="message"
                            onUpload={addPhoto}
                          />
                        )}
                      </div>
                    </div>
                    <label className="account-input">
                      <span>{t.link}</span>
                      <input
                        inputMode="url"
                        autoCapitalize="none"
                        maxLength={2048}
                        value={draft.redirectUrl}
                        onChange={(e) => edit("redirectUrl", e.target.value)}
                      />
                    </label>
                  </Reveal>
                </div>
                {preparing && (
                  <small className="account-status" role="status">
                    {ui("loading")}…
                  </small>
                )}
              </fieldset>
            )}
            {!!people?.length && (
              <button className="primary" type="submit" disabled={!canSend}>
                {sending ? "…" : t.send}
              </button>
            )}
          </form>
        ) : selected ? (
          <article className="account-message">
            <div className="message-sender">
              <MessageIcon icon={selected.icon} id={selected.id} />
              <div>
                <small>
                  {t.from} {selected.sender_name} (@{selected.sender_username})
                </small>
                <Timestamp
                  value={selected.created_at}
                  language={language}
                  full
                />
              </div>
            </div>
            <h2>{selected.title}</h2>
            <Description body={selected.message} language={language} />
            {selected.image_type && (
              <Photo
                language={language}
                sources={[`/api/notifications/${selected.id}/image`]}
                alt={t.photo}
              >
                <img
                  className="inbox-photo"
                  src={`/api/notifications/${selected.id}/image`}
                  alt={t.photo}
                />
              </Photo>
            )}
            {link && (
              <a
                className="account-link"
                href={link}
                target={link.startsWith("/") ? "_self" : "_blank"}
                rel="noopener noreferrer"
              >
                {t.open}
                <ArrowUpRight size={17} />
              </a>
            )}
          </article>
        ) : rows.length ? (
          <div className="account-group" aria-busy={loading}>
            {rows.map((row) => (
              <button
                key={row.id}
                className="inbox-row"
                disabled={loading}
                onClick={() =>
                  void browse(async () => {
                    await open(row.id);
                    const data = await api<Pick<Inbox, "unread">>(
                      "/api/notifications?limit=1",
                    );
                    onUnread(data.unread);
                  })
                }
              >
                <MessageIcon icon={row.icon} id={row.id} />
                <span className="account-preview">
                  <span>
                    <strong>{row.sender_name}</strong>
                    <Timestamp value={row.created_at} language={language} />
                  </span>
                  <b>{row.title}</b>
                  <span>
                    {row.message
                      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
                      .replace(/(\*\*|__|`|\*)([^\n]+?)\1/g, "$2")
                      .replace(/^#{1,6}\s+/gm, "")}
                  </span>
                </span>
                {!row.read_at && (
                  <span
                    role="img"
                    aria-label={t.unread}
                    className="account-unread"
                  />
                )}
                <ChevronRight size={16} aria-hidden />
              </button>
            ))}
            {cursor && (
              <button
                className="account-row"
                disabled={loading}
                onClick={() => void browse(() => load(cursor))}
              >
                {t.older}
              </button>
            )}
          </div>
        ) : (
          !error && (
            <div className="account-status" role="status">
              {loading ? (
                ui("loading")
              ) : (
                <>
                  <Inbox size={24} />
                  {t.empty}
                </>
              )}
            </div>
          )
        )}
      </div>
    </section>
  );
}
