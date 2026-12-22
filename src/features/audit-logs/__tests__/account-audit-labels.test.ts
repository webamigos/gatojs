// @vitest-environment node
import { describe, expect, it } from "vitest";
import en from "../i18n/en.json";
import pl from "../i18n/pl.json";
import auditLogsModule from "../module";

const ACTIONS = [
  [
    "account.profile_updated",
    "action-account-profile-updated",
    "Zaktualizowano profil",
    "Profile updated",
  ],
  [
    "account.password_changed",
    "action-account-password-changed",
    "Zmieniono hasło",
    "Password changed",
  ],
  [
    "user.role_changed",
    "action-user-role-changed",
    "Zmieniono rolę globalną",
    "Global role changed",
  ],
] as const;

describe("labels of the account audit actions", () => {
  it.each(ACTIONS)(
    "declares %s once with the label key %s",
    (action, labelKey) => {
      const declared = (auditLogsModule.auditActions ?? []).filter(
        (entry) => entry.action === action,
      );

      expect(declared).toEqual([{ action, labelKey }]);
    },
  );

  it.each(ACTIONS)(
    "%s: %s reads %s in pl and %s in en",
    (_action, labelKey, inPolish, inEnglish) => {
      expect(pl).toHaveProperty(labelKey, inPolish);
      expect(en).toHaveProperty(labelKey, inEnglish);
    },
  );
});
