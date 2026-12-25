export function wireName(key: string): string {
  return key.replaceAll(".", "_");
}
