import { Popover } from "@base-ui/react/popover";
import { Check } from "lucide-react";
import { useContext, useState } from "react";

import { type Language, translate } from "@/lib/i18n";
import { PortalHost } from "@/lib/overlay";

const colors = [
  ["#007aff", "Niebieski", "Blue"],
  ["#5856d6", "Indygo", "Indigo"],
  ["#af52de", "Fioletowy", "Purple"],
  ["#df2864", "Różowy", "Pink"],
  ["#e63832", "Czerwony", "Red"],
  ["#ed7717", "Pomarańczowy", "Orange"],
  ["#d99b00", "Bursztynowy", "Amber"],
  ["#289e45", "Zielony", "Green"],
  ["#008a83", "Morski", "Teal"],
  ["#647385", "Grafitowy", "Graphite"],
] as const;

export function ColorPicker({
  value,
  label,
  language,
  onChange,
}: {
  value: string | null;
  label: string;
  language: Language;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [hex, setHex] = useState("");
  const valid = /^#?[a-f\d]{6}$/i.test(hex);
  function choose(color: string) {
    setOpen(false);
    if (color !== value) onChange(color);
  }
  function apply() {
    if (valid) choose("#" + hex.replace("#", "").toLowerCase());
  }
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (next) setHex(value ?? "");
        setOpen(next);
      }}
    >
      <Popover.Trigger className="color-control" aria-label={label}>
        <span style={{ backgroundColor: value ?? "var(--accent)" }} />
      </Popover.Trigger>
      <Popover.Portal container={useContext(PortalHost)}>
        <Popover.Positioner
          className="controls-positioner"
          sideOffset={6}
          collisionPadding={12}
        >
          <Popover.Popup
            className="dropdown-popup palette"
            initialFocus={false}
            aria-label={label}
          >
            {colors.map(([color, pl, en]) => (
              <button
                type="button"
                className="color-control"
                key={color}
                aria-label={language === "pl" ? pl : en}
                aria-pressed={value?.toLowerCase() === color}
                onClick={() => choose(color)}
              >
                <span style={{ backgroundColor: color }} />
              </button>
            ))}
            <div className="palette-hex">
              <input
                maxLength={7}
                aria-label="HEX"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                value={hex}
                placeholder="#007aff"
                onChange={(event) => setHex(event.target.value.trim())}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    apply();
                  }
                }}
              />
              <button
                type="button"
                className="icon-button"
                disabled={!valid}
                aria-label={translate(language)("save")}
                onClick={apply}
              >
                <Check size={19} />
              </button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
