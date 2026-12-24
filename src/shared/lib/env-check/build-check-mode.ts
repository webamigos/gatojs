export type BuildCheckMode = "off" | "tolerant" | "strict";

const MODES = new Map<string, BuildCheckMode>([
  ["", "off"],
  ["false", "off"],
  ["true", "tolerant"],
  ["strict", "strict"],
]);

export function buildCheckMode(
  value: string | undefined,
): BuildCheckMode | null {
  return MODES.get((value ?? "").trim().toLowerCase()) ?? null;
}
