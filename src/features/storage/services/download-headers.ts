import { contentDisposition } from "./content-disposition";

export type Cacheability = "private" | "public-immutable";

const CACHE_CONTROL: Record<Cacheability, string> = {
  private: "private, no-store",
  "public-immutable": "public, max-age=31536000, immutable",
};

export type DownloadHeadersInput = {
  fileName: string;
  contentType: string;
  disposition?: "inline" | "attachment";
  cacheability?: Cacheability;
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
    "Cache-Control": CACHE_CONTROL[cacheability],
  };
}
