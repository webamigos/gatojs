export type SenderAddress = { name?: string; address: string };

type ParsedSender = { name: string | null; address: string };

const NAMED_SENDER = /^\s*"?([^"<>]*?)"?\s*<([^<>\s]+)>\s*$/;
// WHY: control and line-separator characters in a sender name enable header injection.
// eslint-disable-next-line no-control-regex
const FORBIDDEN_NAME_CHARACTER = /[\x00-\x1f\x7f\u0085\u2028\u2029<>"]/;
const QUOTE_REQUIRED = /[,;:@()[\]\\]/;
const SENDER_NAME_MAX_LENGTH = 100;

export function parseSender(from: string): ParsedSender {
  const named = NAMED_SENDER.exec(from);
  if (named === null) {
    return { name: null, address: from.trim() };
  }
  const name = (named[1] ?? "").trim();
  return { name: name === "" ? null : name, address: named[2] ?? "" };
}

export function isValidSenderName(name: string): boolean {
  return (
    name.length > 0 &&
    name.length <= SENDER_NAME_MAX_LENGTH &&
    !FORBIDDEN_NAME_CHARACTER.test(name)
  );
}

export function buildFrom(from: string, senderName?: string): SenderAddress {
  const parsed = parseSender(from);
  const name = senderName ?? parsed.name;
  return name === null
    ? { address: parsed.address }
    : { name, address: parsed.address };
}

export function formatSender(sender: string | SenderAddress): string {
  if (typeof sender === "string") {
    return sender;
  }
  if (sender.name === undefined) {
    return sender.address;
  }
  const name = QUOTE_REQUIRED.test(sender.name)
    ? `"${sender.name.replace(/\\/g, "\\\\")}"`
    : sender.name;
  return `${name} <${sender.address}>`;
}
