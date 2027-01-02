export const FORM_CHANGES = [
  "created",
  "updated",
  "address-changed",
  "closed",
  "opened",
] as const;

export type FormChange = (typeof FORM_CHANGES)[number];
