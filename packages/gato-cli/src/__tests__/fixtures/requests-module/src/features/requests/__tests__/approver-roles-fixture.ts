export const configWithApprovers = {
  security: { requestTenantGuard: "error" },
  organizationRoles: {
    head: {
      base: "member",
      label: { en: "Head of department", pl: "Kierownik działu" },
      permissions: ["requests.approve", "requests.approve-department"],
    },
    finance: {
      base: "member",
      label: { en: "Finance", pl: "Finanse" },
      permissions: ["requests.approve", "requests.approve-finance"],
    },
  },
};
