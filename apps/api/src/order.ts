/** Shared ordering rules for wishes. The view chooses its own mode; pins belong to the list. */
export const wishSortModes = ["newest", "oldest", "priority", "due", "alphabetical"] as const;
export type WishSortMode = (typeof wishSortModes)[number];
export type WishFilter = "pending" | "fulfilled";
export type WishSortPreferences = Record<WishFilter, WishSortMode>;
export const defaultWishSortPreferences: WishSortPreferences = { pending: "newest", fulfilled: "newest" };

type OrderedWish = {
  id: string;
  title: string;
  priority: number;
  due_date: string | null;
  completed_at: string | null;
  pinned_at: string | null;
  created_at: string;
};

const polish = new Intl.Collator("pl", { sensitivity: "base", numeric: true });

/** One comparator for pins and unpinned items; returns a new array, never modifies source data. */
export function orderWishes<T extends OrderedWish>(items: readonly T[], filter: WishFilter, mode: WishSortMode): T[] {
  return items
    .filter(item => filter === "fulfilled" ? item.completed_at !== null : item.completed_at === null)
    .sort((a, b) => {
      // Only pending wishes can be pinned. Pin order is fixed regardless of sort mode.
      if (filter === "pending") {
        if (!!a.pinned_at !== !!b.pinned_at) return a.pinned_at ? -1 : 1;
        if (a.pinned_at && b.pinned_at) {
          // A millisecond tie must not let a personal sort mode reshuffle shared pins.
          return a.pinned_at === b.pinned_at ? a.id.localeCompare(b.id) : a.pinned_at < b.pinned_at ? -1 : 1;
        }
      }
      if (mode === "priority" && a.priority !== b.priority) return b.priority - a.priority;
      if (mode === "due") {
        if (!a.due_date !== !b.due_date) return a.due_date ? -1 : 1;
        if (a.due_date !== b.due_date) return a.due_date! < b.due_date! ? -1 : 1;
      }
      if (mode === "alphabetical") {
        const result = polish.compare(a.title, b.title);
        if (result) return result;
      }
      if (a.created_at !== b.created_at)
        return (mode === "oldest" ? a.created_at.localeCompare(b.created_at) : b.created_at.localeCompare(a.created_at));
      return a.id.localeCompare(b.id);
    });
}
