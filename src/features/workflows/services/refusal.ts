import { DomainError } from "@/shared/utils/error-handling";

export function refusal(code: string): DomainError {
  return new DomainError(code, { code });
}

export function assertNotRefused(code: string | null): void {
  if (code !== null) {
    throw refusal(code);
  }
}
