import { screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./inquiries-ui-fixture")).routing,
);

import { BackToForms } from "../back-to-forms";
import { open } from "./inquiries-ui-fixture";

it.each([
  ["en", "Inquiry forms"],
  ["pl", "Formularze zapytań"],
] as const)("the way back in %s is a link to the list", (locale, name) => {
  open(<BackToForms />, { locale });

  expect(screen.getByRole("link", { name })).toHaveAttribute(
    "href",
    "/inquiries/forms",
  );
});
