export type ValueFormat =
  | { kind: "number"; unit?: string }
  | { kind: "money"; currency: string }
  | { kind: "percent" };
