import { describe, expect, it } from "vitest";
import authEn from "@/features/auth/i18n/en.json";
import authPl from "@/features/auth/i18n/pl.json";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { authErrorMessageKey } from "../error-messages";

const AUTH: Record<string, Record<string, unknown>> = {
  en: authEn,
  pl: authPl,
};

describe("sign-up field error codes", () => {
  it("maps SIGNUP_FIELD_INVALID to auth.error-signup-field-invalid", () => {
    expect(authErrorMessageKey({ code: "SIGNUP_FIELD_INVALID" })).toBe(
      "auth.error-signup-field-invalid",
    );
  });

  it("maps SIGNUP_CONSENT_OUTDATED to auth.error-consent-outdated", () => {
    expect(authErrorMessageKey({ code: "SIGNUP_CONSENT_OUTDATED" })).toBe(
      "auth.error-consent-outdated",
    );
  });

  it("has the en and pl text of the invalid field message", () => {
    expect(AUTH.en["error-signup-field-invalid"]).toBe("Check this field");
    expect(AUTH.pl["error-signup-field-invalid"]).toBe("Sprawdź to pole");
  });

  it("has the en and pl text of the outdated consent message", () => {
    expect(AUTH.en["error-consent-outdated"]).toBe(
      "The terms changed after you opened this page. Reload the page and accept the current version.",
    );
    expect(AUTH.pl["error-consent-outdated"]).toBe(
      "Warunki zmieniły się od otwarcia tej strony. Odśwież stronę i zaakceptuj aktualną wersję.",
    );
  });
});

describe("the failed sign-up handler error code", () => {
  it("maps SIGNUP_HANDLER_FAILED to core.auth-errors.signup-handler-failed", () => {
    expect(authErrorMessageKey({ code: "SIGNUP_HANDLER_FAILED" })).toBe(
      "core.auth-errors.signup-handler-failed",
    );
  });

  it("has the en text next to signup-disabled", () => {
    expect(
      (coreEn.core["auth-errors"] as Record<string, string>)[
        "signup-handler-failed"
      ],
    ).toBe("We could not finish creating your account. Try again.");
  });

  it("has the pl text next to signup-disabled", () => {
    expect(
      (corePl.core["auth-errors"] as Record<string, string>)[
        "signup-handler-failed"
      ],
    ).toBe("Nie udało się dokończyć zakładania konta. Spróbuj ponownie.");
  });
});
