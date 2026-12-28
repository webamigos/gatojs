export type ImportRefusalReason =
  | "target-missing"
  | "target-mismatch"
  | "target-unreadable"
  | "port-missing"
  | "unknown-organization"
  | "actor-not-allowed"
  | "unknown-step";

export class ImportRefusedError extends Error {
  name = "ImportRefusedError";

  constructor(
    readonly reason: ImportRefusalReason,
    message: string,
  ) {
    super(message);
  }
}
