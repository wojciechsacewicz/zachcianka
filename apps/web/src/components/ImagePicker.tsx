import { Camera, ClipboardPaste, ImagePlus } from "lucide-react";
import { useRef, type ChangeEvent } from "react";

import { translate, type Language } from "@/lib/i18n";
import "./image-picker.css";

type PickerProps = {
  language: Language;
  disabled: boolean;
} & (
  | { kind: "icon"; onUpload: (file: File) => void }
  | { kind: "item" | "note" | "message"; onUpload: (files?: File[]) => void }
);

export function ImagePicker(props: PickerProps) {
  const { language, disabled, kind } = props;
  const t = translate(language);
  const gallery = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const custom = language === "pl" ? "Własna ikona" : "Custom icon";

  function select(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (!files[0]) return;
    if (props.kind === "icon") props.onUpload(files[0]);
    else props.onUpload(files);
  }

  return (
    <div className={kind === "icon" ? "message-upload" : "composer-add"}>
      <input
        hidden
        ref={gallery}
        type="file"
        accept="image/*,.heic,.heif"
        multiple={kind === "item" || kind === "note"}
        aria-label={kind === "icon" ? custom : t("addPhoto")}
        onChange={select}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => gallery.current?.click()}
      >
        <ImagePlus size={18} />
        {kind === "icon" ? custom : t("addPhoto")}
      </button>
      <input
        hidden
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={select}
      />
      <button
        type="button"
        className="take-photo"
        disabled={disabled}
        onClick={() => camera.current?.click()}
      >
        <Camera size={18} />
        {t("takePhoto")}
      </button>
      {props.kind !== "icon" && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => props.onUpload()}
        >
          <ClipboardPaste size={18} />
          {t("pastePhoto")}
        </button>
      )}
    </div>
  );
}
