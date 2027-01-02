const FIRST_NUMBER = /\+?\d[\d\s().-]*/;

export function phoneHref(phone: string): string | null {
  const [number] = FIRST_NUMBER.exec(phone) ?? [];
  return number === undefined ? null : `tel:${number.replace(/[^+\d]/g, "")}`;
}
