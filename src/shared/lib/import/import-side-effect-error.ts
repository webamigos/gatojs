import { currentImport } from "./import-scope";

const OLD_DATA_ADVICE = "old data must not cause work";

export class ImportSideEffectError extends Error {
  name = "ImportSideEffectError";

  constructor(call: string, advice = OLD_DATA_ADVICE) {
    super(`${call} is not allowed in an import: ${advice}`);
  }
}

export function refuseInImport(call: string, advice?: string): void {
  if (currentImport() !== undefined) {
    throw new ImportSideEffectError(call, advice);
  }
}
