export type DecodedImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  close(): void;
};

const heifBrands = /^ftyp(heic|heix|hevc|hevx|heim|heis|mif1|msf1)/;

async function isHeif(file: File) {
  if (/^image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name))
    return true;
  const head = new Uint8Array(await file.slice(4, 12).arrayBuffer());
  return heifBrands.test(String.fromCharCode(...head));
}

async function decodeNatively(file: File): Promise<DecodedImage> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
  } finally {
    URL.revokeObjectURL(url);
  }
  if (!image.naturalWidth || !image.naturalHeight) throw new Error();
  return {
    source: image,
    width: image.naturalWidth,
    height: image.naturalHeight,
    close: () => {
      image.src = "";
    },
  };
}

export async function decodeImage(file: File): Promise<DecodedImage> {
  if (file.type === "image/svg+xml") throw new Error();
  try {
    return await decodeNatively(file);
  } catch (error) {
    if (!(await isHeif(file))) throw error;
    const { heicTo } = await import("heic-to/csp");
    const bitmap = await heicTo({ blob: file, type: "bitmap" });
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      close: () => bitmap.close(),
    };
  }
}

let encoding: Promise<"image/webp" | "image/jpeg"> | undefined;

export function encodeType() {
  encoding ??= new Promise((resolve) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    canvas.toBlob(
      (blob) =>
        resolve(blob?.type === "image/webp" ? "image/webp" : "image/jpeg"),
      "image/webp",
    );
  });
  return encoding;
}
