import {
  startTransition,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { api, ApiError, homePath, patch } from "./api";
import type {
  Dashboard,
  Detail,
  Item,
  List,
  NotesFeed,
  Viewer,
} from "./models";

type Home = Dashboard & {
  user: Viewer;
  detail: Detail | null;
  unread: number;
  friendRequests: number;
};
type Job = { desired: boolean; confirmed: Item };
const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export function useHome() {
  const [data, setData] = useState<Home>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [notes, setNotes] = useState<NotesFeed>();
  const [loadingList, setLoadingList] = useState<string>();
  const timer = useRef<number>(0);
  const requests = useRef({ home: 0, notes: 0, list: 0, theme: 0 });
  const themeJob = useRef<{
    desired: Viewer["theme"];
    confirmed: Viewer["theme"];
  } | undefined>(undefined);
  const pending = useRef(new Map<string, Job>());
  const toast = useCallback((value: string) => {
    clearTimeout(timer.current);
    setNotice(value);
    timer.current = window.setTimeout(() => setNotice(""), 3200);
  }, []);
  const report = useCallback(
    (reason: unknown) => {
      if (reason instanceof ApiError && reason.status === 401) {
        location.replace(
          "/login?next=" +
            encodeURIComponent(location.pathname + location.search),
        );
      } else toast(message(reason));
    },
    [toast],
  );
  const account = useRef<string>(undefined);
  const home = useCallback(
    async (id?: string | null, item?: string | null) => {
      const seq = ++requests.current.home;
      const themeRevision = requests.current.theme;
      try {
        const result = await api<Home>(homePath(id, item));
        if (seq !== requests.current.home) return;
        if (account.current && account.current !== result.user.id) {
          location.reload();
          return;
        }
        account.current = result.user.id;
        setError("");
        if (themeJob.current || themeRevision !== requests.current.theme) {
          setData((prev) => prev
            ? { ...result, user: { ...result.user, theme: prev.user.theme } }
            : result,
          );
        } else setData(result);
        return result;
      } catch (reason) {
        if (seq !== requests.current.home) return;
        if (reason instanceof ApiError && reason.status === 401) report(reason);
        else setError(message(reason));
      }
    },
    [report],
  );
  const refreshNotes = useCallback(async () => {
    const seq = ++requests.current.notes;
    const result = await api<NotesFeed>("/api/notes");
    if (seq === requests.current.notes) startTransition(() => setNotes(result));
    return result;
  }, []);
  const cancelSelection = useCallback(() => {
    ++requests.current.list;
    setLoadingList(undefined);
  }, []);
  const openList = useCallback(
    async (list: List) => {
      ++requests.current.home;
      const seq = ++requests.current.list;
      setLoadingList(list.id);
      try {
        const detail = await api<Detail>("/api/lists/" + list.id);
        if (seq !== requests.current.list) return;
        setData(
          (prev) =>
            prev && {
              ...prev,
              detail,
              lists: prev.lists.map((l) =>
                l.id === list.id ? detail.list : l,
              ),
            },
        );
        return detail;
      } catch (reason) {
        if (seq === requests.current.list) report(reason);
      } finally {
        if (seq === requests.current.list) setLoadingList(undefined);
      }
    },
    [report],
  );
  function updateDetail(id: string, change: (value: Detail) => Detail) {
    ++requests.current.home;
    setData((prev) => {
      if (!prev?.detail || prev.detail.list.id !== id) return prev;
      const detail = change(prev.detail);
      return {
        ...prev,
        detail,
        lists: prev.lists.map((l) =>
          l.id !== id
            ? l
            : {
                ...l,
                item_count: detail.items.length,
                done_count: detail.items.filter((i) => i.completed_at).length,
              },
        ),
      };
    });
  }
  function putItem(item: Item) {
    updateDetail(item.list_id, (detail) => ({
      ...detail,
      items: detail.items.some((i) => i.id === item.id)
        ? detail.items.map((i) => (i.id === item.id ? item : i))
        : [item, ...detail.items],
    }));
  }
  function setViewer(user: Viewer) {
    ++requests.current.home;
    setData(
      (prev) => prev && { ...prev, user: { ...user, theme: prev.user.theme } },
    );
  }
  function updateTheme(theme: Viewer["theme"]) {
    setData((prev) => prev && { ...prev, user: { ...prev.user, theme } });
  }
  async function saveTheme(theme: Viewer["theme"]) {
    if (!data) return;
    updateTheme(theme);
    if (themeJob.current) {
      themeJob.current.desired = theme;
      return;
    }
    const job = { desired: theme, confirmed: data.user.theme };
    themeJob.current = job;
    try {
      while (job.desired !== job.confirmed) {
        const desired = job.desired;
        try {
          await patch("/api/settings", { theme: desired });
          job.confirmed = desired;
        } catch (reason) {
          if (job.desired === desired) {
            report(reason);
            break;
          }
        }
      }
    } finally {
      themeJob.current = undefined;
      ++requests.current.theme;
      updateTheme(job.confirmed);
    }
  }
  const setUnread = useCallback(
    (unread: number) => setData((prev) => prev && { ...prev, unread }),
    [],
  );
  async function toggle(item: Item) {
    const desired = !item.completed_at;
    const running = pending.current.get(item.id);
    putItem({
      ...item,
      completed_at: desired ? new Date().toISOString() : null,
    });
    if (running) {
      running.desired = desired;
      return;
    }
    const job = { desired, confirmed: item };
    pending.current.set(item.id, job);
    try {
      while (true) {
        const completed = job.desired;
        try {
          const reply = await patch<{ item: Item }>("/api/items/" + item.id, {
            completed,
          });
          job.confirmed = reply.item;
        } catch (reason) {
          if (job.desired === completed) {
            report(reason);
            break;
          }
        }
        if (job.desired === completed) break;
      }
    } finally {
      pending.current.delete(item.id);
      putItem(job.confirmed);
    }
  }
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    void home(query.get("list"), query.get("item"));
    return () => {
      ++requests.current.home;
      ++requests.current.notes;
      ++requests.current.list;
      clearTimeout(timer.current);
    };
  }, [home]);
  return {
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
  };
}
