export function nameKeyOf(name: string): string {
  return name.normalize("NFC").toLowerCase();
}
