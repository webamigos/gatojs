import type { Flag } from "./define-flag";

export function isPastRemoval(
  { removeBy }: Pick<Flag, "removeBy">,
  today: string,
): boolean {
  return removeBy !== undefined && removeBy < today;
}
