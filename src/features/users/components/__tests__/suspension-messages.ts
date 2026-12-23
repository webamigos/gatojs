import corePl from "@/app/messages/pl.json";
import coreEn from "@/app/messages/en.json";
import organizationsPl from "@/features/organizations/i18n/pl.json";
import organizationsEn from "@/features/organizations/i18n/en.json";
import usersPl from "../../i18n/pl.json";
import usersEn from "../../i18n/en.json";

export type SuspensionLocale = "pl" | "en";

export const suspensionMessages = {
  pl: { ...corePl, users: usersPl, organizations: organizationsPl },
  en: { ...coreEn, users: usersEn, organizations: organizationsEn },
};

export const LOCALES: SuspensionLocale[] = ["pl", "en"];

export const SUPERADMIN_VIEWER = {
  userId: "me",
  role: "superadmin",
  adminImpersonation: false,
  organizationId: "org-1",
  orgRole: null,
  multiOrg: false,
} as const;

export const ADMIN_VIEWER = { ...SUPERADMIN_VIEWER, role: "admin" } as const;

export const ACTIVE_USER = {
  id: "u1",
  name: "Jan Kowalski",
  email: "jan@firma.pl",
  role: "user",
  emailVerified: true,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  suspended: false,
  banReason: null,
  banExpires: null,
  organizationRole: null,
  twoFactorEnabled: false,
} as const;
