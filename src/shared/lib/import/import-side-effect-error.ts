import { currentImport } from "./import-scope";

export class ImportSideEffectError extends Error {
  name = "ImportSideEffectError";

  constructor(call: string) {
    super(`${call} is not allowed in an import: old data must not cause work`);
  }
}

export function refuseInImport(call: string): void {
  if (currentImport() !== undefined) {
    throw new ImportSideEffectError(call);
  }
}
