const FULLY_MASKED = "***";
const MAX_VISIBLE = 2;

export function maskEmail(email: string): string {
  const atIndex = email.indexOf("@");
  if (atIndex < 0) {
    return FULLY_MASKED;
  }
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex);
  if (local.length === 0) {
    return `${FULLY_MASKED}${domain}`;
  }
  const visibleLength = Math.min(MAX_VISIBLE, local.length - 1);
  return `${local.slice(0, visibleLength)}${"*".repeat(local.length - visibleLength)}${domain}`;
}
