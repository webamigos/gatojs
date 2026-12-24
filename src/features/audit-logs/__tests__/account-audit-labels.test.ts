// @vitest-environment node
import { describe, expect, it } from "vitest";
import en from "../i18n/en.json";
import pl from "../i18n/pl.json";
import auditLogsModule from "../module";

const ACTIONS = [
  [
    "invitation.resent",
    "action-invitation-resent",
    "Ponownie wysłano zaproszenie",
    "Invitation sent again",
  ],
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
  [
    "account.two_factor_enabled",
    "action-account-two-factor-enabled",
    "Włączono uwierzytelnianie dwuskładnikowe",
    "Two-factor authentication turned on",
  ],
  [
    "account.two_factor_disabled",
    "action-account-two-factor-disabled",
    "Wyłączono uwierzytelnianie dwuskładnikowe",
    "Two-factor authentication turned off",
  ],
  [
    "account.backup_codes_regenerated",
    "action-account-backup-codes-regenerated",
    "Utworzono nowe kody zapasowe",
    "New backup codes created",
  ],
  [
    "account.backup_code_used",
    "action-account-backup-code-used",
    "Zalogowano kodem zapasowym",
    "Signed in with a backup code",
  ],
  [
    "user.two_factor_reset",
    "action-user-two-factor-reset",
    "Zresetowano uwierzytelnianie dwuskładnikowe",
    "Two-factor authentication reset",
  ],
] as const;

describe("labels of the invitation and account audit actions", () => {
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
