import type { ModuleUploadPurpose } from "@/shared/lib/modules/define-module";

const JPEG_QUALITY = 82;
const MAX_INPUT_PIXELS = 40_000_000;

export class InvalidImageError extends Error {
  constructor(options?: ErrorOptions) {
    super("Invalid image", options);
    this.name = "InvalidImageError";
  }
}

export class ResizeUnavailableError extends Error {
  name = "ResizeUnavailableError";

  constructor(options?: ErrorOptions) {
    super("Images cannot be resized in this process", options);
  }
}

async function loadSharp() {
  try {
    const { default: sharp } = await import("sharp");
    return sharp;
  } catch (error) {
    throw new ResizeUnavailableError({ cause: error });
  }
}

export interface DetectedUploadType {
  mimeType: string;
  extension: string;
}

export async function prepareUploadBody(
  bytes: Uint8Array,
  purpose: ModuleUploadPurpose,
  detected: DetectedUploadType,
): Promise<{ bytes: Uint8Array; mimeType: string; extension: string }> {
  if (!purpose.resizeImage || !detected.mimeType.startsWith("image/")) {
    return { bytes, ...detected };
  }
  const sharp = await loadSharp();
  try {
    const resized = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .flatten({ background: "#ffffff" })
      .resize({ width: purpose.resizeImage.maxWidth, withoutEnlargement: true })
      .jpeg({ quality: JPEG_QUALITY })
      .toBuffer();
    return {
      bytes: new Uint8Array(resized),
      mimeType: "image/jpeg",
      extension: "jpg",
    };
  } catch (error) {
    throw new InvalidImageError({ cause: error });
  }
}
