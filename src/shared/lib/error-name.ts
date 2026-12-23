export function errorNameOf(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}
