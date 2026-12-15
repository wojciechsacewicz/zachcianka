import { ChevronDown } from "lucide-react";
import { useRef, useState } from "react";

import { decodeImage } from "@/lib/decode-image";
import type { Language } from "@/lib/i18n";

import { ImagePicker } from "./ImagePicker";
import { Reveal } from "./ui/Reveal";

const icons = {
  message: ["Wiadomość", "Message"],
  heart: ["Serce", "Heart"],
  gift: ["Prezent", "Gift"],
  cart: ["Koszyk", "Cart"],
  bell: ["Dzwonek", "Bell"],
  star: ["Gwiazdka", "Star"],
  calendar: ["Kalendarz", "Calendar"],
  check: ["Gotowe", "Check"],
  coffee: ["Kawa", "Coffee"],
  home: ["Dom", "Home"],
};

export function MessageIcon({ icon, id }: { icon: string; id?: string }) {
  const src =
    id && icon === "custom"
      ? `/api/notifications/${encodeURIComponent(id)}/icon`
      : !id && icon.startsWith("data:image/")
        ? icon
        : `/push/${Object.hasOwn(icons, icon) ? icon : "message"}.png`;
  return (
    <img className="message-icon" src={src} alt="" width={44} height={44} />
  );
}

export async function cropIcon(file: File) {
  const image = await decodeImage(file);
  try {
    const size = Math.min(image.width, image.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(128, size);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error();
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(
      image.source,
      (image.width - size) / 2,
      (image.height - size) / 2,
      size,
      size,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    for (const type of ["image/webp", "image/jpeg"]) {
      for (const quality of [0.9, 0.7, 0.5]) {
        const url = canvas.toDataURL(type, quality);
        if (!url.startsWith("data:" + type + ";base64,")) break;
        if (url.split(",")[1]!.length <= 32768) return url;
      }
    }
    throw new Error();
  } finally {
    image.close();
  }
}

export function MessageIconPicker({
  language,
  disabled,
  value,
  onChange,
  onUpload,
}: {
  language: Language;
  disabled: boolean;
  value: string;
  onChange: (icon: string) => void;
  onUpload: (file: File) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const pl = language === "pl";
  const label = pl ? "Wybierz ikonę" : "Choose icon";
  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  return (
    <div
      className="message-picker"
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}
    >
      <button
        type="button"
        disabled={disabled}
        ref={trigger}
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <MessageIcon icon={value} />
        <ChevronDown size={16} aria-hidden />
      </button>
      <Reveal open={open} className="icon-reveal">
        <div className="message-icons" role="group" aria-label={label}>
          {Object.entries(icons).map(([key, names]) => (
            <button
              type="button"
              disabled={disabled}
              key={key}
              aria-label={names[pl ? 0 : 1]}
              aria-pressed={key === value}
              onClick={() => {
                onChange(key);
                close();
              }}
            >
              <MessageIcon icon={key} />
            </button>
          ))}
          <ImagePicker
            language={language}
            disabled={disabled}
            kind="icon"
            onUpload={(file) => {
              close();
              onUpload(file);
            }}
          />
        </div>
      </Reveal>
    </div>
  );
}
