export { isSensitiveKey } from "@/shared/lib/redaction/sensitive-keys";

export const SENSITIVE_KEY_PATTERN =
  /(password|secret|token|apikey|api_key|authorization|cookie|session)/i;
