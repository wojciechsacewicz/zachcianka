import { Menu } from "@base-ui/react/menu";
import { Select } from "@base-ui/react/select";
import { Check, ChevronDown, Ellipsis } from "lucide-react";
import { useContext } from "react";
import type { ReactNode } from "react";

import { PortalHost } from "@/lib/overlay";
import "../controls.css";

type Choice<T extends string> = { value: T; label: string };

export function Segments<T extends string>({
  label,
  value,
  choices,
  onChange,
}: {
  label: string;
  value: T;
  choices: Choice<T>[];
  onChange: (value: T) => void;
}) {
  const selected = choices.findIndex((option) => option.value === value);
  return (
    <div role="radiogroup" aria-label={label} className="segments">
      <div
        className="segments-indicator"
        style={{
          width: "calc((100% - 6px) / " + choices.length + ")",
          transform: "translateX(" + selected * 100 + "%)",
        }}
      />
      {choices.map((choice, index) => (
        <button
          key={choice.value}
          type="button"
          className="segments-item"
          role="radio"
          aria-checked={selected === index}
          tabIndex={selected === index ? 0 : -1}
          onClick={() => {
            if (index !== selected) onChange(choice.value);
          }}
          onKeyDown={(event) => {
            const next = {
              Home: 0,
              End: choices.length - 1,
              ArrowRight: index + 1,
              ArrowDown: index + 1,
              ArrowLeft: index - 1,
              ArrowUp: index - 1,
            }[event.key];
            if (next === undefined) return;
            event.preventDefault();
            const position = (next + choices.length) % choices.length;
            event.currentTarget.parentElement
              ?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
              [position]?.focus();
            onChange(choices[position]!.value);
          }}
        >
          {choice.label}
        </button>
      ))}
    </div>
  );
}

export function Dropdown<T extends string>({
  label,
  value,
  choices,
  onChange,
  disabled,
  icon,
  showLabel,
  placeholder,
  required,
}: {
  label: string;
  value: T;
  choices: Choice<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  icon?: ReactNode;
  showLabel?: boolean;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <Select.Root
      items={choices}
      value={value || null}
      disabled={disabled}
      required={required}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      {showLabel && (
        <Select.Label className="dropdown-label">{label}</Select.Label>
      )}
      <Select.Trigger
        className="dropdown-trigger"
        aria-label={showLabel ? undefined : label}
      >
        {icon}
        <Select.Value className="dropdown-value" placeholder={placeholder} />
        <ChevronDown size={16} aria-hidden="true" />
      </Select.Trigger>
      <Select.Portal container={useContext(PortalHost)}>
        <Select.Positioner
          className="controls-positioner"
          align="end"
          sideOffset={6}
          alignItemWithTrigger={false}
        >
          <Select.Popup className="dropdown-popup">
            {choices.map((choice) => (
              <Select.Item
                className="dropdown-item"
                value={choice.value}
                key={choice.value}
              >
                <Select.ItemText>{choice.label}</Select.ItemText>
                <Select.ItemIndicator>
                  <Check size={17} aria-hidden="true" />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}

export function ActionMenu({
  label,
  actions,
}: {
  label: string;
  actions: {
    value: string;
    label: string;
    icon?: ReactNode;
    destructive?: boolean;
    run: () => unknown;
  }[];
}) {
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={label}
        className="icon-button action-menu-trigger"
      >
        <Ellipsis size={21} aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal container={useContext(PortalHost)}>
        <Menu.Positioner
          className="controls-positioner"
          align="end"
          sideOffset={6}
        >
          <Menu.Popup className="dropdown-popup action-menu-popup">
            {actions.map((action) => (
              <Menu.Item
                className={
                  "dropdown-item" + (action.destructive ? " danger" : "")
                }
                onClick={() => action.run()}
                key={action.value}
              >
                {action.icon}
                <span>{action.label}</span>
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
