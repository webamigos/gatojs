import type { UploadResponse } from "../contracts/upload.types";

export function uploadResponse({
  id,
  fileName,
  mimeType,
  size,
}: Omit<UploadResponse, "url">): UploadResponse {
  return { id, url: `/api/uploads/${id}`, fileName, mimeType, size };
}
