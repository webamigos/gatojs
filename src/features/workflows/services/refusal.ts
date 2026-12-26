import { DomainError } from "@/shared/utils/error-handling";

export function refusal(code: string): DomainError {
  return new DomainError(code, { code });
}
