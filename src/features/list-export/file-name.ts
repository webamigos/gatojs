import type { ExportFormat } from "@/shared/lib/list/list-export";

const NAME_WITHOUT_LATIN_LETTERS = "export";

function dashed(text: string, otherSigns: RegExp): string {
  return text.toLowerCase().replace(otherSigns, "-").replace(/^-|-$/g, "");
}

function withoutAccents(text: string): string {
  return text
    .replace(/ł/gi, "l")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

export function exportFileName(
  title: string,
  day: string,
  format: ExportFormat,
): string {
  const ending = `-${day}.${format}`;
  const latin = dashed(withoutAccents(title), /[^a-z0-9]+/g);
  const full = latin || dashed(title.toWellFormed(), /[^\p{L}\p{M}\p{N}]+/gu);
  const ascii = `${latin || NAME_WITHOUT_LATIN_LETTERS}${ending}`;
  const utf8 = `${full || NAME_WITHOUT_LATIN_LETTERS}${ending}`;
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(utf8)}`;
}
