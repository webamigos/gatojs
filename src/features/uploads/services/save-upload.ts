import { saveUploadSchema } from "../contracts/server-upload.schemas";
import type {
  SaveUploadInput,
  SaveUploadResult,
  ServerUploadContext,
  ServerUploadOptions,
} from "../contracts/server-upload.types";
import { storeUpload, storeUploadWithId } from "./store-upload";
import { contentOfBody, contentOfBytes } from "./upload-content";

export async function saveUpload(
  context: ServerUploadContext,
  input: SaveUploadInput,
  { tx }: ServerUploadOptions = {},
): Promise<SaveUploadResult> {
  const parsed = saveUploadSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, code: "uploads.invalid-input" };
  }
  const { content, fileName, id, purpose } = parsed.data;
  const finished = new AbortController();
  const incoming = {
    fileName,
    purpose,
    content:
      content instanceof Uint8Array
        ? contentOfBytes(content)
        : contentOfBody(content.stream, content.size, finished.signal),
  };
  try {
    return id === undefined
      ? await storeUpload(context, incoming, tx)
      : await storeUploadWithId(context, { ...incoming, id }, tx);
  } finally {
    // WHY: this cancels the rest of a stream whose content was refused.
    finished.abort();
  }
}
