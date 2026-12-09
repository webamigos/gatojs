import { contentDisposition } from "./content-disposition";

const PUBLIC_IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";
const PRIVATE_CACHE_CONTROL = "private, no-store";

export type DownloadHeadersInput = {
  fileName: string;
  contentType: string;
  disposition?: "inline" | "attachment";
  cacheability?: "private" | "public-immutable";
};

export function downloadHeaders({
  fileName,
  contentType,
  disposition = "attachment",
  cacheability = "private",
}: DownloadHeadersInput): Record<string, string> {
  return {
    "Content-Type": contentType,
    "Content-Disposition": contentDisposition(fileName, disposition),
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox; default-src 'none'",
    "Cache-Control":
      cacheability === "public-immutable"
        ? PUBLIC_IMMUTABLE_CACHE_CONTROL
        : PRIVATE_CACHE_CONTROL,
  };
}
