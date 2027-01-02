// WHY: a file without imports, because the mock of the config reads it, and everything that reads
// the database waits for the config.
export const COST_ROLES = {
  pricer: {
    base: "member",
    label: { en: "Pricer", pl: "Cennikowy" },
    permissions: ["catalog.edit", "catalog.edit-prices"],
  },
  auditor: {
    base: "member",
    label: { en: "Auditor", pl: "Audytor" },
    permissions: ["catalog.view-costs"],
  },
  accountant: {
    base: "member",
    label: { en: "Accountant", pl: "Księgowa" },
    permissions: ["catalog.edit-prices", "catalog.view-costs"],
  },
};
