// WHY: a file without imports, because the mock of the config reads it, and everything that reads
// the database waits for the config.
export const APPROVAL_ROLES = {
  head: {
    base: "member",
    label: { en: "Head of sales", pl: "Kierownik sprzedaży" },
    permissions: ["quotes.approve", "catalog.view-costs"],
  },
  approver: {
    base: "member",
    label: { en: "Approver", pl: "Akceptujący" },
    permissions: ["quotes.approve"],
  },
};
