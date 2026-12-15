import type { WishSortPreferences } from "@zachcianka/api/order";

export type Viewer = {
  id: string;
  username: string;
  displayName: string;
  avatar: string | null;
  bio: string;
  theme: "light" | "dark" | "system";
  locale: "pl" | "en" | "system";
  accent: string;
  notifyNewWishes: boolean;
};
export type ShareAccess = "completer" | "viewer" | "editor";
export type List = {
  id: string;
  accent: string | null;
  owner_id: string;
  owner_name: string;
  name: string;
  kind: "wishes" | "shopping" | "checklist";
  emoji: string;
  role: "owner" | "editor" | "viewer";
  can_complete: number;
  archived_at: string | null;
  item_count: number;
  done_count: number;
};
export type Item = {
  id: string;
  list_id: string;
  creator_id: string;
  creator_name?: string;
  title: string;
  emoji: string;
  note: string;
  rich_content: string | null;
  priority: number;
  due_date: string | null;
  completed_at: string | null;
  pinned_at: string | null;
  created_at: string;
};
export type Note = {
  id: string;
  attachments?: {
    id: string;
    note_id: string;
    width: number;
    height: number;
  }[];
  list_id: string | null;
  creator_id: string;
  title: string;
  body: string;
  rich_content: string | null;
  cover_url: string | null;
  color: "yellow" | "pink" | "blue" | "green" | "lilac";
  rotation: number;
  revision: number;
  created_at: string;
  updated_at: string;
  scope?: "shared" | "list";
  partner_id?: string | null;
  list_name?: string | null;
  can_edit?: number;
};
export type NotesFeed = {
  notes: Note[];
  people: { id: string; displayName: string }[];
};
export type Member = {
  user_id: string;
  username: string;
  display_name: string;
  role: "owner" | "editor" | "viewer";
  can_complete: number;
};
export type Invitation = {
  id: string;
  list_id: string;
  list_name: string;
  inviter_name: string;
  role: string;
};
export type Dashboard = { lists: List[]; invitations: Invitation[] };
export type Attachment = {
  id: string;
  item_id: string;
  content_type: "image/jpeg" | "image/webp";
  byte_size: number;
  width: number;
  height: number;
  created_at: string;
};
export type PendingInvite = {
  id: string;
  role: "editor" | "viewer";
  username: string;
  display_name: string;
};
export type Detail = {
  list: List;
  items: Item[];
  members: Member[];
  pendingInvites: PendingInvite[];
  attachments: Attachment[];
  sortPreferences: WishSortPreferences;
};

export type ProfileStats = {
  registeredAt: string;
  total: number;
  addedThisMonth: number;
  completed: number;
  pending: number;
};
