const BACKUP_CODE_WITHOUT_HYPHEN = /^([a-zA-Z0-9]{5})([a-zA-Z0-9]{5})$/;

function withoutWhiteSpace(value: string): string {
  return value.replace(/\s/g, "");
}

export function normalizeTotpCode(value: string): string {
  return withoutWhiteSpace(value);
}

export function normalizeBackupCode(value: string): string {
  return withoutWhiteSpace(value).replace(BACKUP_CODE_WITHOUT_HYPHEN, "$1-$2");
}
