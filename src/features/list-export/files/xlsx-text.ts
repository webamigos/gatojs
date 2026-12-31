const NOT_ALLOWED_IN_XML =
  /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu;
const HALF_OF_AN_EMOJI_AT_THE_END = /[\uD800-\uDBFF]$/;
const LOOKS_LIKE_AN_ESCAPE = /_(?=x[0-9A-Fa-f]{4}_)/g;
const NOT_ALLOWED_IN_SHEET_NAME = /[[\]:*?/\\\t\r\n]/g;
const APOSTROPHES_AND_SPACES_AT_THE_ENDS = /^[\s']+|[\s']+$/g;

const MAX_TEXT_LENGTH = 32_767;
const MAX_SHEET_NAME_LENGTH = 31;
const SHEET_NAME_WITHOUT_TEXT = "List";

const XML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "\r": "&#13;",
};

function cut(text: string, length: number): string {
  return text.slice(0, length).replace(HALF_OF_AN_EMOJI_AT_THE_END, "");
}

function escapeXml(text: string): string {
  return text.replace(/[&<>"\r]/g, (sign) => XML_ENTITIES[sign]);
}

export function xlsxText(text: string): string {
  const allowed = cut(text.replace(NOT_ALLOWED_IN_XML, ""), MAX_TEXT_LENGTH);
  // WHY: Excel reads _x0041_ in a file as the letter A, so its first sign is written as an escape.
  return escapeXml(allowed.replace(LOOKS_LIKE_AN_ESCAPE, "_x005F_"));
}

export function xlsxSheetName(name: string): string {
  const allowed = name
    .replace(NOT_ALLOWED_IN_XML, "")
    .replace(NOT_ALLOWED_IN_SHEET_NAME, "");
  const shown = cut(allowed, MAX_SHEET_NAME_LENGTH).replace(
    APOSTROPHES_AND_SPACES_AT_THE_ENDS,
    "",
  );
  return escapeXml(shown || SHEET_NAME_WITHOUT_TEXT);
}
