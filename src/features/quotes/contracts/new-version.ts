import { isInWork, type QuoteStatus } from "./quote-status";

export function newVersionRefusal(
  versions: readonly { status: QuoteStatus }[],
): string | null {
  throw new Error("not implemented");
}
