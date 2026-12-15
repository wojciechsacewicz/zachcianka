const isImage = (type: string) =>
  type.startsWith("image/") && type !== "image/svg+xml";

export function imagesFromPaste(data: DataTransfer | null): File[] {
  if (!data) return [];
  const files = Array.from(data.files ?? []).filter((file) =>
    isImage(file.type),
  );
  if (files.length) return files;
  return Array.from(data.items ?? []).flatMap((item) => {
    const file = item.kind === "file" && item.getAsFile();
    return file && (isImage(file.type) || isImage(item.type)) ? [file] : [];
  });
}

export async function imagesFromClipboard(): Promise<File[]> {
  if (!navigator.clipboard?.read) throw new Error("clipboard_unsupported");
  const items = await navigator.clipboard.read();
  return Promise.all(
    items.flatMap((item) => {
      const type = item.types.find(isImage);
      if (!type) return [];
      return [
        item
          .getType(type)
          .then((blob) => new File([blob], "pasted-photo", { type })),
      ];
    }),
  );
}
