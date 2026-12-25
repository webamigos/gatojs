import { fileTypeFromBuffer, type FileTypeResult } from "file-type";
import type {
  ModuleUploadPurpose,
  ModuleUploadTextFormat,
} from "@/shared/lib/modules/define-module";
import { isForbiddenMimeType, mimeTypeEssence } from "./upload-purposes";

export const TYPE_CHECK_BYTES = 1_048_576;
const TEXT_CHECK_BYTES = 4096;

export type UploadRefusal =
  | { ok: false; status: 400; error: "empty" }
  | { ok: false; status: 413; error: "too_large" }
  | { ok: false; status: 415; error: "unsupported_type" };

export type UploadValidation =
  { ok: true; mimeType: string; extension: string } | UploadRefusal;

export function refusedUploadSize(
  size: number,
  purpose: ModuleUploadPurpose,
): UploadRefusal | null {
  if (size === 0) {
    return { ok: false, status: 400, error: "empty" };
  }
  if (size > purpose.maxBytes) {
    return { ok: false, status: 413, error: "too_large" };
  }
  return null;
}

function findTextFormat(
  start: Uint8Array,
  purpose: ModuleUploadPurpose,
  fileName: string | undefined,
  detected: FileTypeResult | undefined,
): ModuleUploadTextFormat | undefined {
  const checked = start.subarray(0, TEXT_CHECK_BYTES);
  if (checked.includes(0)) {
    return undefined;
  }
  const text = new TextDecoder().decode(checked);
  const name = fileName?.toLowerCase();
  return purpose.textFormats?.find(
    ({ mimeType, extension, startsWith = "" }) =>
      name?.endsWith(`.${extension.toLowerCase()}`) &&
      text.startsWith(startsWith) &&
      (!detected || detected.mime === mimeTypeEssence(mimeType)),
  );
}

export async function validateUpload(
  bytes: Uint8Array,
  purpose: ModuleUploadPurpose,
  fileName?: string,
): Promise<UploadValidation> {
  const refusedSize = refusedUploadSize(bytes.length, purpose);
  if (refusedSize) {
    return refusedSize;
  }
  const start = bytes.subarray(0, TYPE_CHECK_BYTES);
  const detected = await fileTypeFromBuffer(
    new Uint8Array(start.buffer, start.byteOffset, start.byteLength),
  );
  if (
    detected &&
    purpose.mimeTypes.includes(detected.mime) &&
    !isForbiddenMimeType(detected.mime)
  ) {
    return { ok: true, mimeType: detected.mime, extension: detected.ext };
  }
  const format = findTextFormat(start, purpose, fileName, detected);
  if (format) {
    return { ok: true, mimeType: format.mimeType, extension: format.extension };
  }
  return { ok: false, status: 415, error: "unsupported_type" };
}
