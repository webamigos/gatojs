import { isInWork, type QuoteStatus } from "./quote-status";

export function newVersionRefusal(
  versions: readonly { status: QuoteStatus }[],
): string | null {
  if (versions.some(({ status }) => status === "accepted")) {
    return "quotes.already-accepted";
  }
  return versions.some(({ status }) => isInWork(status))
    ? "quotes.version-in-work"
    : null;
}
