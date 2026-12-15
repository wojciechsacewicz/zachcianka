import {
  orderWishes,
  type WishFilter,
  type WishSortMode,
  wishSortModes,
} from "@zachcianka/api/order";
import {
  Archive,
  ArchiveRestore,
  ArrowDownUp,
  Bell,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  Pencil,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  lazy,
  startTransition,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { del, patch, post } from "@/lib/api";
import { setAppearance } from "@/lib/appearance";
import { type Key, localeFrom, translate } from "@/lib/i18n";
import type { Item, List } from "@/lib/models";
import { usePanelMotion } from "@/lib/motion";
import { useHome } from "@/lib/useHome";

import { AppNavigation, type Tab } from "./AppNavigation";
import { ChecklistItems, WishRows } from "./Items";
import { ListName } from "./ListName";
import { ActionMenu, Dropdown, Segments } from "./ui/Controls";

const itemEditor = () => import("./ItemEditor");

const ItemActions = lazy(() =>
  import("./ItemActions").then((m) => ({ default: m.ItemActions })),
);
const MemberManager = lazy(() =>
  import("./MemberManager").then((m) => ({ default: m.MemberManager })),
);
const ListEditor = lazy(() =>
  import("./Sharing").then((m) => ({ default: m.ListEditor })),
);
const ListActionDialog = lazy(() =>
  import("./Sharing").then((m) => ({ default: m.ListActionDialog })),
);
const NoteBoard = lazy(() =>
  import("./NoteBoard").then((m) => ({ default: m.NoteBoard })),
);
const SettingsView = lazy(() =>
  import("./SettingsView").then((m) => ({ default: m.SettingsView })),
);
const Connections = lazy(() =>
  import("./Connections").then((m) => ({ default: m.Connections })),
);
const ContactProfile = lazy(() =>
  import("./ProfileView").then((m) => ({ default: m.ContactProfile })),
);
const ProfileView = lazy(() =>
  import("./ProfileView").then((m) => ({ default: m.ProfileView })),
);
const NotificationsCenter = lazy(() =>
  import("./NotificationsCenter").then((m) => ({
    default: m.NotificationsCenter,
  })),
);

type Screen =
  Tab | "inbox" | "profile" | "detail" | "archive" | "people" | "contact";
type ShareTarget = { id: string; name: string; kind: "group" | "friend" };
function initialScreen(): Screen | undefined {
  const query = new URLSearchParams(location.search);
  if (query.has("notification")) return "inbox";
  if (query.has("note")) return "notes";
  if (query.has("friend")) return "people";
  if (query.get("profile")) return "contact";
  if (query.has("item") || query.has("list")) return;
  const view = query.get("view");
  switch (view) {
    case "wishes":
    case "notes":
    case "lists":
    case "people":
    case "settings":
    case "profile":
    case "inbox":
    case "archive":
      return view;
  }
}
function Notice({ value }: { value: string }) {
  const [last, remember] = useState(value);
  useEffect(() => {
    if (value) {
      remember(value);
      return;
    }
    if (!last) return;
    const timer = setTimeout(() => remember(""), 160);
    return () => clearTimeout(timer);
  }, [value, last]);
  return value || last ? (
    <div
      key={value || last}
      role="status"
      className="toast"
      data-ending={!value || undefined}
    >
      {value || last}
    </div>
  ) : null;
}

type Dialog =
  | "create"
  | "people"
  | "rename"
  | "delete"
  | "leave"
  | "note"
  | { mode: "edit"; item?: Item; fromHeight?: number }
  | { mode: "view"; item: Item };
const sortLabels: Record<WishSortMode, Key> = {
  newest: "sortNewest",
  oldest: "sortOldest",
  priority: "sortPriority",
  due: "sortDue",
  alphabetical: "sortAlphabetical",
};

export function ZachciankaApp() {
  const {
    data,
    notes,
    error,
    notice,
    home,
    cancelSelection,
    openList,
    loadingList,
    updateDetail,
    putItem,
    refreshNotes,
    report,
    toast,
    setViewer,
    saveTheme,
    setUnread,
    toggle,
    pending,
  } = useHome();
  const [page, setPage] = useState<Screen | undefined>(initialScreen);
  const [shareTarget, setShareTarget] = useState<ShareTarget>();
  const [composeFor, setComposeFor] = useState<string>();
  const [contactId, setContactId] = useState(() =>
    new URLSearchParams(location.search).get("profile"),
  );
  const linkHandled = useRef(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [editor, setEditor] =
    useState<Awaited<ReturnType<typeof itemEditor>>>();
  const ItemEditor = editor?.ItemEditor;
  const editing =
    typeof dialog === "object" && dialog?.mode === "edit" ? dialog : null;
  const show = useCallback((next: Dialog) => {
    if (typeof next === "object" && next.mode === "edit") setDialog(next);
    else startTransition(() => setDialog(next));
  }, []);
  const viewItem = useCallback(
    (item: Item) => show({ mode: "view", item }),
    [show],
  );
  const [filter, setFilter] = useState<WishFilter>("pending");
  const [sorting, setSorting] = useState(false);
  const [joining, setJoining] = useState(false);
  const [notesError, setNotesError] = useState(false);
  const backTo = useRef<Screen>("wishes");
  const viewer = data?.user;
  const detail = data?.detail;
  const list = detail?.list;
  const requested =
    page ??
    (list && (list.kind !== "wishes" || list.archived_at)
      ? "detail"
      : "wishes");
  const destination =
    requested === "detail" &&
    (!list || (list.kind === "wishes" && !list.archived_at))
      ? "lists"
      : requested;
  const screen = useDeferredValue(destination);
  const depth =
    screen === "contact" || screen === "inbox"
      ? 2
      : screen === "profile" ||
          screen === "detail" ||
          screen === "archive" ||
          screen === "people"
        ? 1
        : 0;
  const scroller = usePanelMotion<HTMLElement>(screen, depth, !!data);
  const originTab = destination === "inbox" ? backTo.current : destination;
  const activeTab: Tab =
    originTab === "inbox"
      ? "wishes"
      : originTab === "profile" ||
          originTab === "people" ||
          originTab === "contact"
        ? "settings"
        : originTab === "archive" || originTab === "detail"
          ? "lists"
          : originTab;
  const language = localeFrom(viewer?.locale ?? "system");
  const pl = language === "pl",
    t = translate(language);
  const wishes = (data?.lists ?? []).filter(
    (l) => l.kind === "wishes" && !l.archived_at,
  );
  const focused = screen === "detail" || screen === "wishes";
  const accent = (focused && list?.accent) || viewer?.accent || "#007aff";
  function close() {
    setDialog(null);
    setShareTarget(undefined);
    const params = new URLSearchParams(location.search);
    if ((params.has("item") || params.get("view") === "members") && list)
      history.replaceState(
        history.state,
        "",
        "/?list=" + encodeURIComponent(list.id),
      );
  }
  useEffect(() => {
    if (!data || linkHandled.current) return;
    linkHandled.current = true;
    const params = new URLSearchParams(location.search);
    const itemId = params.get("item"),
      listId = params.get("list");
    const unavailable = () => {
      toast(
        pl
          ? "Nie masz dostępu albo ten wpis już nie istnieje."
          : "This link is no longer available to you.",
      );
      history.replaceState({ screen: "lists" }, "", "/?view=lists");
      setPage("lists");
    };
    if (itemId) {
      const item = detail?.items.find((i) => i.id === itemId);
      if (!item) {
        unavailable();
        return;
      }
      setFilter(item.completed_at ? "fulfilled" : "pending");
      show({ mode: "view", item });
    } else if (listId) {
      const target = data.lists.find((l) => l.id === listId);
      if (!target) {
        unavailable();
        return;
      }
      const members = params.get("view") === "members";
      if (target.archived_at)
        void openList(target).then((result) => {
          if (result) {
            setPage("detail");
            if (members) show("people");
          }
        });
      else if (members && target.id === list?.id) show("people");
    }
  }, [data, detail, list?.id, pl, show, toast, openList]);

  useLayoutEffect(() => {
    document.documentElement.lang = language;
    if (viewer) setAppearance(viewer.theme, accent);
  }, [language, viewer?.theme, accent]);

  useEffect(() => {
    if (!viewer || screen !== "notes") return;
    setNotesError(false);
    void refreshNotes().catch((reason) => {
      setNotesError(true);
      report(reason);
    });
  }, [viewer?.id, screen, refreshNotes, report]);

  useEffect(() => {
    if (!viewer) return;
    const sync = () => {
      if (
        document.hidden ||
        pending.current.size ||
        dialog ||
        loadingList ||
        sorting
      )
        return;
      if (screen === "notes")
        void refreshNotes()
          .then(() => setNotesError(false))
          .catch(report);
      else if (screen !== "inbox" && !list?.archived_at) void home(list?.id);
    };
    const timer = setInterval(sync, screen === "notes" ? 12000 : 45000);
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("online", sync);
    };
  }, [
    viewer?.id,
    screen,
    list?.id,
    list?.archived_at,
    dialog,
    loadingList,
    sorting,
    refreshNotes,
    home,
    pending,
    report,
  ]);

  useEffect(() => {
    if (!viewer || editor) return;
    if (editing) {
      let current = true;
      void itemEditor()
        .then(setEditor)
        .catch((error) => {
          if (current) {
            setDialog(null);
            report(error);
          }
        });
      return () => {
        current = false;
      };
    }
    const warm = window.setTimeout(() => {
      if (!document.hidden)
        void itemEditor()
          .then(setEditor)
          .catch(() => {});
    }, 700);
    return () => clearTimeout(warm);
  }, [viewer?.id, editing, editor, report]);

  useEffect(() => {
    async function pop(event: PopStateEvent) {
      const target: Screen | undefined = event.state?.screen;
      if (!target) return;
      cancelSelection();
      setDialog(null);
      setShareTarget(undefined);
      setComposeFor(undefined);
      const query = new URLSearchParams(location.search);
      setContactId(query.get("profile"));
      const id = query.get("list");
      if (id && id !== list?.id) {
        const entry = data?.lists.find((candidate) => candidate.id === id);
        if (!entry || !(await openList(entry))) {
          setPage("lists");
          return;
        }
      }
      if (target === "inbox") backTo.current = event.state.parent ?? "wishes";
      setPage(target);
    }
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, [cancelSelection, data?.lists, list?.id, openList]);

  function go(next: Screen, selected?: string) {
    cancelSelection();
    close();
    if (screen === next) scroller.current?.scrollTo({ top: 0 });
    if (next === "inbox") backTo.current = screen;
    const id =
      selected ??
      (next === "detail" || (next === "wishes" && list?.kind === "wishes")
        ? list?.id
        : undefined);
    const url =
      next === "contact" && selected
        ? "/?profile=" + encodeURIComponent(selected)
        : id
          ? "/?list=" + encodeURIComponent(id)
          : next === "wishes"
            ? "/"
            : "/?view=" + next;
    if (next === "contact" && selected) setContactId(selected);
    if (next !== "inbox") setComposeFor(undefined);
    const nested =
      next === "people" ||
      next === "contact" ||
      next === "profile" ||
      next === "archive" ||
      next === "inbox" ||
      next === "detail";
    if (nested && screen !== next) {
      if (history.state?.screen !== screen)
        history.replaceState({ screen }, "", location.href);
      history.pushState({ screen: next, parent: screen }, "", url);
    } else if (destination !== next || selected) {
      history.replaceState({ screen: next }, "", url);
    }
    setPage(next);
  }
  function writeTo(username: string) {
    setComposeFor(username);
    go("inbox");
  }
  function shareWith(target: ShareTarget) {
    setShareTarget(target);
    show("create");
  }
  function back(fallback: Screen) {
    if (history.state?.screen === screen && history.state.parent === fallback)
      history.back();
    else go(fallback);
  }
  async function select(target: List) {
    if (!(await openList(target))) return;
    const isWish = target.kind === "wishes" && !target.archived_at;
    setFilter("pending");
    go(isWish ? "wishes" : "detail", target.id);
  }
  function navigate(tab: Tab) {
    if (
      tab === "wishes" &&
      (!list || list.kind !== "wishes" || list.archived_at) &&
      wishes[0]
    ) {
      void select(wishes[0]);
      return;
    }
    go(tab);
  }
  async function updateList(
    values: Partial<Pick<List, "name" | "accent" | "emoji">> & {
      archived?: boolean;
    },
  ) {
    if (!list) return;
    const { list: saved } = await patch<{ list: List }>(
      "/api/lists/" + list.id,
      values,
    );
    if (values.archived !== undefined)
      go(
        values.archived
          ? "lists"
          : saved.kind === "wishes"
            ? "wishes"
            : "detail",
      );
    await home(saved.id);
  }
  async function leave(deleting = false) {
    if (!list) return;
    if (deleting) await del("/api/lists/" + list.id);
    else await post("/api/lists/" + list.id + "/leave");
    go("lists");
    await home();
  }
  async function respond(id: string, accept: boolean) {
    setJoining(true);
    try {
      await post("/api/invitations/" + id + (accept ? "/accept" : "/decline"));
      await home(list?.id);
    } catch (reason) {
      report(reason);
    } finally {
      setJoining(false);
    }
  }
  async function sort(mode: WishSortMode) {
    if (!list || !detail || sorting) return;
    const previous = detail.sortPreferences[filter];
    const change = (value: WishSortMode) =>
      updateDetail(list.id, (d) => ({
        ...d,
        sortPreferences: { ...d.sortPreferences, [filter]: value },
      }));
    setSorting(true);
    change(mode);
    try {
      await patch("/api/lists/" + list.id + "/sort", { filter, mode });
    } catch (reason) {
      change(previous);
      report(reason);
    } finally {
      setSorting(false);
    }
  }
  async function signOut() {
    try {
      const registration =
        "serviceWorker" in navigator
          ? await navigator.serviceWorker
              .getRegistration()
              .catch(() => undefined)
          : undefined;
      const subscription = await registration?.pushManager
        ?.getSubscription()
        .catch(() => null);
      await post(
        "/api/auth/logout",
        subscription ? { pushEndpoint: subscription.endpoint } : {},
      );
      if (subscription) await subscription.unsubscribe().catch(() => false);
      location.replace("/login");
    } catch (reason) {
      report(reason);
    }
  }
  const ordered = useMemo(
    () =>
      screen === "wishes" &&
      detail?.list.kind === "wishes" &&
      !detail.list.archived_at
        ? orderWishes(detail.items, filter, detail.sortPreferences[filter])
        : [],
    [detail, filter, screen],
  );
  const loading = (
    <div className="loading-screen" role="status">
      {t("loading")}…
    </div>
  );
  if (!data || !viewer)
    return error ? (
      <main className="loading-screen">
        <p role="alert">{error}</p>
        <button
          className="secondary"
          onClick={() =>
            void home(
              new URLSearchParams(location.search).get("list"),
              new URLSearchParams(location.search).get("item"),
            )
          }
        >
          {t("retry")}
        </button>
      </main>
    ) : (
      <div className="loading-screen" role="status">
        <img src="/icon.svg" width="72" height="72" alt={t("loading")} />
      </div>
    );

  const canWrite = list && list.role !== "viewer" && !list.archived_at;
  const archived = screen === "archive";
  const shown = data.lists.filter((l) =>
    archived ? !!l.archived_at : !l.archived_at && l.kind !== "wishes",
  );
  const isWish =
    screen === "wishes" && list?.kind === "wishes" && !list.archived_at;
  const rows = detail && (isWish || screen === "detail") ? detail.items : [];

  const inbox = (
    <button
      type="button"
      className="icon-button inbox-access-button"
      aria-label={
        screen === "inbox"
          ? pl
            ? "Wróć do aplikacji"
            : "Back to app"
          : t("push")
      }
      onClick={() => (screen === "inbox" ? back(backTo.current) : go("inbox"))}
    >
      {screen === "inbox" ? <X size={21} /> : <Bell size={21} />}
      {screen !== "inbox" && data.unread > 0 && (
        <span className="inbox-badge">
          {data.unread > 99 ? "99+" : data.unread}
        </span>
      )}
    </button>
  );
  const contacts = (
    <button
      className="icon-button inbox-access-button"
      aria-label={pl ? "Znajomi i grupy" : "Friends and groups"}
      onClick={() => go("people")}
    >
      <Users size={22} />
      {data.friendRequests > 0 && (
        <span className="inbox-badge">
          {data.friendRequests > 99 ? "99+" : data.friendRequests}
        </span>
      )}
    </button>
  );
  const people = list && !list.archived_at && (
    <button
      type="button"
      className="icon-button"
      aria-label={t("people")}
      onClick={() => show("people")}
    >
      <Users size={22} />
    </button>
  );
  const actions = list && (
    <ActionMenu
      label={t("listOptions")}
      actions={[
        ...(list.role === "owner"
          ? [
              {
                value: "rename",
                label: t("edit"),
                icon: <Pencil size={17} />,
                run: () => show("rename"),
              },
              {
                value: "archive",
                label: t(list.archived_at ? "restore" : "archive"),
                icon: list.archived_at ? (
                  <ArchiveRestore size={17} />
                ) : (
                  <Archive size={17} />
                ),
                run: () =>
                  updateList({ archived: !list.archived_at }).catch(report),
              },
              ...(list.archived_at
                ? [
                    {
                      value: "delete",
                      label: t("delete"),
                      icon: <Trash2 size={17} />,
                      destructive: true,
                      run: () => show("delete"),
                    },
                  ]
                : []),
            ]
          : [
              {
                value: "leave",
                label: t("leave"),
                destructive: true,
                run: () => show("leave"),
              },
            ]),
        ...(screen === "wishes"
          ? [
              {
                value: "create",
                label: t("newList"),
                icon: <Bookmark size={17} />,
                run: () => show("create"),
              },
            ]
          : []),
      ]}
    />
  );
  const create =
    destination === "notes" &&
    (notes?.people.length ||
      data.lists.some((l) => !l.archived_at && l.role !== "viewer"))
      ? { label: t("add"), run: () => show("note") }
      : ((destination === "wishes" && list?.kind === "wishes") ||
            destination === "detail") &&
          canWrite
        ? { label: t("add"), run: () => show({ mode: "edit" }) }
        : { label: t("newList"), run: () => show("create") };
  const backButton = (
    <button
      type="button"
      className="icon-button list-back-mobile"
      aria-label={t("back")}
      onClick={() =>
        back(
          screen === "people"
            ? (history.state?.parent ?? "settings")
            : screen === "contact"
              ? "people"
              : screen === "profile"
                ? "settings"
                : list?.archived_at && screen === "detail"
                  ? "archive"
                  : "lists",
        )
      }
    >
      <ChevronLeft />
    </button>
  );
  return (
    <div className="app-viewport">
      <AppNavigation
        language={language}
        active={activeTab}
        navigate={navigate}
        create={create}
      />
      <Suspense fallback={loading}>
        <main
          ref={scroller}
          key={screen}
          id="app-main"
          className="app-main"
          tabIndex={-1}
        >
          <div className="content">
            {error && (
              <button className="retry-bar" onClick={() => void home(list?.id)}>
                {t("retry")} · {error}
              </button>
            )}
            {screen === "wishes" && data.friendRequests > 0 && (
              <button
                className="friend-request group"
                onClick={() => go("people")}
              >
                <Users size={20} />
                {pl ? "Zaproszenia do znajomych" : "Friend requests"} ·{" "}
                {data.friendRequests}
                <ChevronRight size={17} />
              </button>
            )}
            {data.invitations.length > 0 && (
              <section aria-label={t("invitation")} className="invites group">
                {data.invitations.map((inv) => (
                  <div className="invite" key={inv.id}>
                    <div>
                      <strong>{inv.list_name}</strong>
                      <small>
                        {t("invitedBy")} {inv.inviter_name}
                      </small>
                    </div>
                    <button
                      className="icon-button"
                      disabled={joining}
                      aria-label={t("decline")}
                      onClick={() => void respond(inv.id, false)}
                    >
                      <X size={20} />
                    </button>
                    <button
                      className="secondary"
                      disabled={joining}
                      onClick={() => void respond(inv.id, true)}
                    >
                      <Check size={17} />
                      {t("accept")}
                    </button>
                  </div>
                ))}
              </section>
            )}
            {screen === "people" && (
              <Connections
                viewer={viewer}
                language={language}
                actions={backButton}
                refresh={() => home(list?.id)}
                onShare={shareWith}
                onMessage={writeTo}
                onProfile={(id) => go("contact", id)}
                initialUsername={
                  new URLSearchParams(location.search).get("friend") ??
                  undefined
                }
              />
            )}
            {screen === "contact" && contactId && (
              <ContactProfile
                id={contactId}
                language={language}
                actions={backButton}
                onMessage={writeTo}
                onShare={(id, name) => shareWith({ id, name, kind: "friend" })}
              />
            )}
            {screen === "inbox" && (
              <NotificationsCenter
                language={language}
                onUnread={setUnread}
                exit={inbox}
                composeFor={composeFor}
                onComposeClosed={() => setComposeFor(undefined)}
                onConnections={() => go("people")}
              />
            )}
            {screen === "profile" && (
              <ProfileView
                viewer={viewer}
                language={language}
                refreshVersion={data}
                onUpdated={setViewer}
                onConnections={() => go("people")}
                actions={backButton}
              />
            )}
            {screen === "settings" && (
              <SettingsView
                viewer={viewer}
                language={language}
                onUpdated={setViewer}
                onTheme={saveTheme}
                onSignOut={signOut}
                onProfile={() => go("profile")}
                toast={toast}
                actions={
                  <>
                    {contacts}
                    {inbox}
                  </>
                }
              />
            )}
            {screen === "notes" && (
              <>
                <header className="section-heading">
                  <h1>{t("notes")}</h1>
                  <div className="heading-actions">{inbox}</div>
                </header>
                {notes || dialog === "note" ? (
                  <NoteBoard
                    feed={notes ?? { people: [], notes: [] }}
                    lists={data.lists}
                    language={language}
                    refresh={refreshNotes}
                    onError={toast}
                    create={dialog === "note"}
                    onClose={close}
                  />
                ) : notesError ? (
                  <button
                    className="secondary"
                    onClick={() => void refreshNotes().catch(report)}
                  >
                    {t("retry")}
                  </button>
                ) : (
                  loading
                )}
              </>
            )}
            {(screen === "lists" || archived) && (
              <>
                <header className="section-heading">
                  {archived && backButton}
                  <h1>{t(archived ? "archiveTitle" : "lists")}</h1>
                  <div className="heading-actions">
                    {!archived && contacts}
                    {!archived && (
                      <button
                        type="button"
                        aria-label={t("archiveTitle")}
                        className="icon-button"
                        onClick={() => go("archive")}
                      >
                        <Archive size={21} />
                      </button>
                    )}
                    {inbox}
                  </div>
                </header>
                {shown.length ? (
                  <div className="group list-index">
                    {shown.map((entry) => (
                      <button
                        type="button"
                        className="overview-list"
                        key={entry.id}
                        onClick={() => void select(entry)}
                        aria-busy={loadingList === entry.id}
                      >
                        <span className="item-art" aria-hidden>
                          {entry.emoji}
                        </span>
                        <span className="task-text">
                          <strong>
                            <ListName name={entry.name} />
                          </strong>
                          <span className="row-summary">
                            {entry.owner_name}
                          </span>
                        </span>
                        <span
                          className="count"
                          style={
                            entry.accent
                              ? { borderColor: entry.accent }
                              : undefined
                          }
                        >
                          {entry.item_count - entry.done_count}
                        </span>
                        <ChevronRight className="row-chevron" size={17} />
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="empty">
                    <ListChecks size={37} />
                    {t(archived ? "nothingArchived" : "noLists")}
                  </div>
                )}
              </>
            )}
            {screen === "wishes" && (
              <>
                <header className="section-heading">
                  <h1>{t("wishes")}</h1>
                  <div className="heading-actions">
                    {isWish && people}
                    {inbox}
                  </div>
                </header>
                {wishes.length > 1 && (
                  <div className="owners">
                    {wishes.map((entry) => (
                      <button
                        type="button"
                        aria-pressed={entry.id === list?.id}
                        key={entry.id}
                        onClick={() => void select(entry)}
                      >
                        {entry.emoji}{" "}
                        {entry.name === "Moje zachcianki"
                          ? entry.owner_name
                          : entry.name}
                      </button>
                    ))}
                  </div>
                )}
                {isWish && detail && (
                  <>
                    <Segments
                      label={t("wishStatus")}
                      value={filter}
                      choices={[
                        { value: "pending", label: t("pendingWishes") },
                        { value: "fulfilled", label: t("fulfilledWishes") },
                      ]}
                      onChange={setFilter}
                    />
                    <div className="list-tools">
                      <Dropdown
                        label={t("sort")}
                        value={detail.sortPreferences[filter]}
                        disabled={sorting}
                        choices={wishSortModes.map((value) => ({
                          value,
                          label: t(sortLabels[value]),
                        }))}
                        icon={<ArrowDownUp size={16} />}
                        onChange={sort}
                      />
                      {actions}
                    </div>
                  </>
                )}
                <div className="wish-results" key={list?.id + filter}>
                  {ordered.length && detail ? (
                    <WishRows
                      items={ordered}
                      photos={detail.attachments}
                      language={language}
                      open={viewItem}
                    />
                  ) : (
                    <div className="empty">
                      <Bookmark size={37} />
                      {t(
                        filter === "fulfilled"
                          ? "noFilteredWishes"
                          : "noWishes",
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
            {screen === "detail" && list && detail && (
              <>
                <header className="list-detail-heading">
                  <div className="section-heading">
                    {backButton}
                    <div className="heading-actions">
                      {people}
                      {actions}
                      {inbox}
                    </div>
                  </div>
                  <h1 aria-label={list.name}>
                    <span className="list-heading-emoji" aria-hidden>
                      {list.emoji}{" "}
                    </span>
                    <span className="list-heading-name">
                      <ListName name={list.name} />
                    </span>
                  </h1>
                </header>
                <p className="remaining">
                  {pl
                    ? "Do zrobienia · " +
                      rows.filter((i) => !i.completed_at).length
                    : rows.filter((i) => !i.completed_at).length + " to do"}
                </p>
                {rows.length ? (
                  <ChecklistItems
                    key={list.id}
                    items={rows}
                    photos={detail.attachments}
                    language={language}
                    readonly={!canWrite}
                    toggle={toggle}
                    open={viewItem}
                  />
                ) : (
                  <div className="empty">
                    <ListChecks size={37} />
                    {t("noItems")}
                  </div>
                )}
              </>
            )}
          </div>
        </main>
      </Suspense>
      <Suspense
        fallback={
          <div className="toast" role="status">
            {t("loading")}…
          </div>
        }
      >
        {dialog === "create" && (
          <ListEditor
            language={language}
            initialTarget={shareTarget}
            initialKind={destination === "wishes" ? "wishes" : "shopping"}
            onClose={close}
            onSave={async (input) => {
              const { list: created } = await post<{ list: List }>(
                "/api/lists",
                input,
              );
              return (await home(created.id)) ? created : null;
            }}
            onCreated={(created) => {
              if (!created) return go("lists");
              setFilter("pending");
              go(created.kind === "wishes" ? "wishes" : "detail", created.id);
            }}
          />
        )}
        {list &&
          (dialog === "rename" ||
            dialog === "delete" ||
            dialog === "leave") && (
            <ListActionDialog
              action={dialog}
              list={list}
              language={language}
              onClose={close}
              onConfirm={(name, accent, emoji) =>
                dialog === "rename"
                  ? updateList({ name, emoji, accent })
                  : leave(dialog === "delete")
              }
            />
          )}
        {dialog === "people" && detail && list && (
          <MemberManager
            viewer={viewer}
            detail={detail}
            language={language}
            onClose={close}
            onConnections={() => go("people")}
            onSend={async (username, role) => {
              await post("/api/lists/" + list.id + "/invite", {
                username,
                role,
              });
            }}
            onInvitesChanged={async () => {
              await openList(list);
            }}
            onRemove={async (userId) => {
              await post("/api/lists/" + list.id + "/members", { userId });
              await openList(list);
            }}
            onRoleChange={async (userId, role) => {
              await patch("/api/lists/" + list.id + "/members/" + userId, {
                role,
              });
              await openList(list);
            }}
            onTransfer={async (userId) => {
              await post("/api/lists/" + list.id + "/transfer", { userId });
              close();
              await home(list.id);
            }}
            onLeave={() => leave()}
          />
        )}
        {typeof dialog === "object" && dialog?.mode === "view" && detail && (
          <ItemActions
            language={language}
            detail={detail}
            item={dialog.item}
            close={close}
            edit={async (fromHeight) => {
              try {
                if (!ItemEditor) setEditor(await itemEditor());
                setDialog((current) =>
                  current === dialog
                    ? { mode: "edit", item: dialog.item, fromHeight }
                    : current,
                );
              } catch (reason) {
                report(reason);
              }
            }}
            update={putItem}
          />
        )}
        {editing && !ItemEditor && (
          <div className="toast" role="status">
            {t("loading")}…
          </div>
        )}
        {editing && detail && list && ItemEditor && (
          <ItemEditor
            list={list}
            item={editing.item}
            fromHeight={editing.fromHeight}
            viewer={viewer}
            language={language}
            onViewerUpdated={setViewer}
            attachments={detail.attachments}
            onClose={close}
            onAttachmentsChanged={() => openList(list)}
            onSave={async (value, retry) => {
              const id = editing.item?.id ?? retry;
              const { item } = id
                ? await patch<{ item: Item }>("/api/items/" + id, value)
                : await post<{ item: Item }>(
                    "/api/lists/" + list.id + "/items",
                    value,
                  );
              putItem(item);
              if (isWish)
                setFilter(item.completed_at ? "fulfilled" : "pending");
              return item.id;
            }}
            onDelete={
              editing.item
                ? async () => {
                    await del("/api/items/" + editing.item!.id);
                    updateDetail(list.id, (d) => ({
                      ...d,
                      items: d.items.filter((i) => i.id !== editing.item!.id),
                      attachments: d.attachments.filter(
                        (a) => a.item_id !== editing.item!.id,
                      ),
                    }));
                  }
                : undefined
            }
          />
        )}
      </Suspense>
      <Notice value={notice} />
    </div>
  );
}
