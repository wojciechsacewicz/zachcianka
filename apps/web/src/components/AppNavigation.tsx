import { TabBar } from "@onlymoein/liquidglass";
import {
  Bookmark,
  ListChecks,
  NotebookText,
  Plus,
  Settings,
} from "lucide-react";
import { useSyncExternalStore } from "react";

import { type Language, translate } from "@/lib/i18n";

const tabs = ["wishes", "lists", "notes", "settings"] as const;
const icons = {
  wishes: Bookmark,
  lists: ListChecks,
  notes: NotebookText,
  settings: Settings,
};
export type Tab = (typeof tabs)[number];

const desktop = matchMedia("(min-width: 900px)");
function subscribe(change: () => void) {
  desktop.addEventListener("change", change);
  return () => desktop.removeEventListener("change", change);
}

export function AppNavigation({
  active,
  language,
  navigate,
  create,
}: {
  active: Tab;
  language: Language;
  navigate: (tab: Tab) => void;
  create: { label: string; run: () => void };
}) {
  const t = translate(language);
  const wide = useSyncExternalStore(subscribe, () => desktop.matches);
  const items = tabs.map((value) => {
    const Icon = icons[value];
    return {
      value,
      label: t(value),
      icon: <Icon aria-hidden strokeWidth={2} />,
    };
  });
  return (
    <nav className="dock" aria-label="Zachcianka">
      {wide ? (
        <>
          <div className="dock-brand">
            <img src="/icon.svg" width="36" height="36" alt="" />
            Zachcianka
          </div>
          <div
            className="side-tabs"
            role="tablist"
            aria-label="Zachcianka"
            aria-orientation="vertical"
            onKeyDown={(event) => {
              const index = tabs.indexOf(active);
              const next = {
                Home: 0,
                End: tabs.length - 1,
                ArrowDown: (index + 1) % tabs.length,
                ArrowUp: (index + tabs.length - 1) % tabs.length,
              }[event.key];
              if (next === undefined) return;
              event.preventDefault();
              event.currentTarget.querySelectorAll("button")[next]?.focus();
              navigate(tabs[next]!);
            }}
          >
            {items.map(({ value, label, icon }) => (
              <button
                type="button"
                role="tab"
                key={value}
                aria-selected={value === active}
                tabIndex={value === active ? 0 : -1}
                onClick={() => navigate(value)}
              >
                {icon}
                {label}
              </button>
            ))}
          </div>
        </>
      ) : (
        <TabBar
          className="tab-strip"
          aria-label="Zachcianka"
          items={items}
          value={active}
          onValueChange={(value) => {
            const next = tabs.find((tab) => tab === value);
            if (next) navigate(next);
          }}
        />
      )}
      <button
        className="dock-create"
        type="button"
        aria-label={create.label}
        onClick={create.run}
      >
        <Plus size={27} strokeWidth={2.25} />
        <span>{create.label}</span>
      </button>
    </nav>
  );
}
