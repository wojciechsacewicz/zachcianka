import { X } from "lucide-react";
import { type ClipboardEvent, useEffect, useRef, useState } from "react";

import { api, ApiError, del } from "@/lib/api";
import { imagesFromClipboard, imagesFromPaste } from "@/lib/clipboard-images";
import { type Language, translate } from "@/lib/i18n";
import { compressWishImage, type QueuedImage } from "@/lib/wish-images";

import { ImagePicker } from "./ImagePicker";
import { Photo } from "./Photo";

type StoredPhoto = { id: string; width: number; height: number };
type LocalPhoto = QueuedImage & { uploaded?: boolean; attempted?: boolean };

export function usePhotos(
  language: Language,
  kind: "item" | "note",
  existing: StoredPhoto[],
  wish = false,
  onPreparing?: (value: boolean) => void,
) {
  const t = translate(language);
  const base = kind === "item" ? "/api/attachments/" : "/api/note-attachments/";
  const [queue, setQueue] = useState<LocalPhoto[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [error, setError] = useState("");
  const urls = useRef(new Set<string>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const active = urls.current;
    return () => {
      mounted.current = false;
      active.forEach((url) => URL.revokeObjectURL(url));
      active.clear();
    };
  }, []);
  const photos = [
    ...existing
      .filter(
        (photo) =>
          !removed.includes(photo.id) &&
          !queue.some((local) => local.id === photo.id),
      )
      .map((photo) => ({ id: photo.id, url: base + photo.id })),
    ...queue,
  ];
  const alt = wish ? t("wishPhoto") : language === "pl" ? "Zdjęcie" : "Photo";

  function remove(id: string) {
    const local = queue.find((photo) => photo.id === id);
    if (!local || local.attempted) setRemoved((current) => [...current, id]);
    if (local) {
      URL.revokeObjectURL(local.url);
      urls.current.delete(local.url);
      setQueue((current) => current.filter((photo) => photo.id !== id));
    }
    setError("");
  }

  async function add(files?: File[]) {
    if (preparing) return;
    setPreparing(true);
    onPreparing?.(true);
    setError("");
    try {
      const selection = files ?? (await imagesFromClipboard());
      if (!selection.length) {
        setFallback(true);
        setError(t("clipboardEmpty"));
        return;
      }
      setFallback(false);
      if (selection.length + photos.length > 3) {
        setError(t("imageLimit"));
        return;
      }
      for (const file of selection) {
        try {
          const image = await compressWishImage(file, {
            tooLarge: t("imageInputTooLarge"),
            failed: t("imagePrepareFailed"),
            tooDetailed: t("imageTooDetailed"),
          });
          if (!mounted.current) {
            URL.revokeObjectURL(image.url);
            return;
          }
          urls.current.add(image.url);
          setQueue((current) => [...current, image]);
        } catch (reason) {
          setError(
            reason instanceof Error ? reason.message : t("imagePrepareFailed"),
          );
        }
      }
    } catch {
      setError(t("clipboardUnavailable"));
      setFallback(true);
    } finally {
      setPreparing(false);
      onPreparing?.(false);
    }
  }

  function paste(event: ClipboardEvent) {
    const files = imagesFromPaste(event.clipboardData);
    if (files.length) {
      event.preventDefault();
      void add(files);
    }
  }

  async function upload(id: string) {
    try {
      for (const photoId of removed) {
        try {
          await del(base + photoId);
        } catch (reason) {
          if (!(reason instanceof ApiError && reason.status === 404))
            throw reason;
        }
      }
      for (const photo of queue) {
        if (photo.uploaded) continue;
        const mark = (changes: Partial<LocalPhoto>) =>
          setQueue((current) =>
            current.map((entry) =>
              entry.id === photo.id ? { ...entry, ...changes } : entry,
            ),
          );
        mark({ attempted: true });
        await api(`/api/${kind}s/${id}/attachments`, {
          method: "POST",
          body: photo.blob,
          headers: {
            "Content-Type": photo.blob.type,
            "X-Attachment-Id": photo.id,
          },
        });
        mark({ uploaded: true });
      }
    } catch (reason) {
      const message =
        reason instanceof ApiError && reason.code === "attachment_limit"
          ? t("imageStorageFull")
          : reason instanceof ApiError && reason.code === "image_too_large"
            ? t("imageTooDetailed")
            : t("imageUploadFailed");
      throw new Error(
        (wish
          ? t("imageRetrySaved")
          : language === "pl"
            ? "Zmiany zapisane."
            : "Changes saved.") +
          " " +
          message,
      );
    }
  }

  const field = (
    <div className="composer-photos" aria-busy={preparing}>
      {!!photos.length && (
        <div className="composer-thumbs">
          {photos.map((photo, index) => (
            <figure key={photo.id}>
              <Photo
                sources={photos.map((image) => image.url)}
                index={index}
                language={language}
                alt={alt}
              >
                <img src={photo.url} alt={alt} />
              </Photo>
              <button
                type="button"
                className="icon-button"
                disabled={preparing}
                aria-label={t("removePhoto")}
                onClick={() => remove(photo.id)}
              >
                <X size={16} />
              </button>
            </figure>
          ))}
        </div>
      )}
      {photos.length < 3 && (
        <>
          <ImagePicker
            language={language}
            disabled={preparing}
            kind={kind}
            onUpload={add}
          />
          {fallback && (
            <div
              className="composer-paste"
              role="textbox"
              aria-label={t("pasteHere")}
              data-placeholder={t("pasteHere")}
              contentEditable="plaintext-only"
              spellCheck={false}
              onInput={(event) => {
                event.currentTarget.textContent = "";
              }}
              onPaste={(event) => {
                event.preventDefault();
                event.stopPropagation();
                void add(imagesFromPaste(event.clipboardData));
              }}
            />
          )}
        </>
      )}
      {preparing && <small role="status">{t("loading")}</small>}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
  return {
    field,
    preparing,
    paste,
    upload,
    changed: !!(queue.length || removed.length),
    count: photos.length,
  };
}
