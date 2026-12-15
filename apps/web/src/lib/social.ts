export type Person = {
  id: string;
  avatar?: string | null;
  username: string;
  display_name: string;
};
export type Group = {
  id: string;
  name: string;
  emoji: string;
  members: Person[];
};
export type Directory = {
  people: Person[];
  friends: Person[];
  incoming: Person[];
  outgoing: Person[];
  groups: Group[];
};
