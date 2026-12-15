import { decodeImage, encodeType } from "./decode-image";

export type QueuedImage = { id: string; blob: Blob; url: string };

const TARGET_BYTES = 160 * 1024;
const MAX_EDGE = 1440;
const MAX_INPUT_BYTES = 60 * 1024 * 1024;

export async function compressWishImage(
  file: File,
  messages: { tooLarge: string; failed: string; tooDetailed: string },
): Promise<QueuedImage> {
  if (file.size > MAX_INPUT_BYTES) throw new Error(messages.tooLarge);
  const image = await decodeImage(file).catch(() => {
    throw new Error(messages.failed);
  });
  try {
    const type = await encodeType();
    const canvas = document.createElement("canvas"),
      context = canvas.getContext("2d");
    if (!context) throw new Error(messages.failed);
    let scale = Math.min(1, MAX_EDGE / Math.max(image.width, image.height));
    for (let step = 0; step < 8; step++, scale *= 0.8) {
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingQuality = "high";
      context.drawImage(image.source, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.8, 0.72, 0.64]) {
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, type, quality),
        );
        if (blob?.type === type && blob.size <= TARGET_BYTES)
          return {
            id: crypto.randomUUID(),
            blob,
            url: URL.createObjectURL(blob),
          };
      }
    }
    throw new Error(messages.tooDetailed);
  } finally {
    image.close();
  }
}
