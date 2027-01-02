import { render, screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { publicFormAt, sessionReads } = vi.hoisted(() => ({
  publicFormAt: vi.fn<(address: string) => Promise<PublicForm | null>>(),
  sessionReads: [] as string[],
}));

vi.mock("next-intl/server", async () => {
  const { MESSAGES } =
    await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture");
  return {
    setRequestLocale: () => undefined,
    getMessages: async ({ locale }: { locale: "en" | "pl" }) =>
      MESSAGES[locale],
  };
});
vi.mock("next/headers", () => ({
  headers: async () => {
    sessionReads.push("headers");
    return new Headers({ "accept-language": "en" });
  },
  cookies: async () => {
    sessionReads.push("cookies");
    return new Map([["better-auth.session_token", "signed-in"]]);
  },
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: {
    options: {},
    api: {
      getSession: async () => {
        sessionReads.push("getSession");
        return null;
      },
    },
  },
}));
vi.mock("@/features/inquiries/services/public-form", () => ({ publicFormAt }));
vi.mock(
  "@/i18n/routing",
  async () =>
    (
      await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
    ).routing,
);
vi.mock(
  "@/features/inquiries/services/commands/submit-inquiry-command",
  async () =>
    (
      await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
    ).commandFiles.submitInquiry,
);

import {
  ADDRESS,
  inInquiriesApp,
  prepareBrowser,
  PUBLIC_FORM,
  resetInquiriesUi,
} from "@/features/inquiries/components/__tests__/inquiries-ui-fixture";
import type { PublicForm } from "@/features/inquiries/contracts/form.types";
import FormError from "../error";
import PublicFormPage, { generateMetadata } from "../forms/[address]/page";
import FormsLayout, { dynamic, metadata } from "../layout";
import FormNotFound from "../not-found";

const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

const props = (locale = "en", address = ADDRESS) => ({
  params: Promise.resolve({ locale, address }),
});

beforeAll(prepareBrowser);

beforeEach(() => {
  resetInquiriesUi();
  sessionReads.length = 0;
  publicFormAt.mockReset().mockResolvedValue(PUBLIC_FORM);
});

describe("the layout of public forms", () => {
  it("shows the page in the main part without reading the session", async () => {
    render(
      await FormsLayout({
        children: <p>The form</p>,
        params: Promise.resolve({ locale: "en" }),
      }),
    );

    expect(screen.getByRole("main")).toHaveTextContent(/^The form$/);
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(sessionReads).toEqual([]);
  });

  it("is made for each request, so that nothing stores the page", () => {
    expect(dynamic).toBe("force-dynamic");
  });

  it("keeps robots away", () => {
    expect(metadata).toEqual({ robots: { index: false, follow: false } });
  });
});

describe("the page of a public form", () => {
  it.each([
    ["pl", "en", /^Wiadomość/, "Wyślij zapytanie"],
    ["en", "pl", /^Message/, "Send the inquiry"],
  ] as const)(
    "is in the language of the form, %s, when the page is opened in %s",
    async (locale, requested, message, send) => {
      publicFormAt.mockResolvedValue({ ...PUBLIC_FORM, locale });

      render(
        inInquiriesApp(await PublicFormPage(props(requested)), {
          locale: requested,
        }),
      );

      const field = screen.getByRole("textbox", { name: message });
      expect(field.closest("[lang]")).toHaveAttribute("lang", locale);
      expect(screen.getByRole("button", { name: send })).toBeVisible();
      expect(sessionReads).toEqual([]);
    },
  );

  it("has the title of the form and asks for the form at its address", async () => {
    await expect(generateMetadata(props())).resolves.toEqual({
      title: "Ask for an offer",
    });
    await PublicFormPage(props());

    expect(publicFormAt.mock.calls).toEqual([
      ["AZCgAAAAcACAAAAAAAAACgAAECAwQFBgcICQoLDA0ODw"],
      ["AZCgAAAAcACAAAAAAAAACgAAECAwQFBgcICQoLDA0ODw"],
    ]);
  });

  it("does not exist for a closed form, and its title says nothing", async () => {
    publicFormAt.mockResolvedValue(null);

    await expect(PublicFormPage(props())).rejects.toMatchObject(NOT_FOUND);
    await expect(generateMetadata(props())).resolves.toEqual({});
  });
});

describe("the other pages of public forms", () => {
  it.each([
    ["en", "This form is closed"],
    ["pl", "Ten formularz jest nieczynny"],
  ] as const)("say in %s that the form is closed", (locale, text) => {
    render(inInquiriesApp(<FormNotFound />, { locale }));

    expect(screen.getByRole("heading", { name: text })).toBeVisible();
  });

  it("say that something went wrong, with a way to try again", () => {
    render(inInquiriesApp(<FormError />));

    expect(screen.getByText("Something went wrong. Try again.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
  });
});
