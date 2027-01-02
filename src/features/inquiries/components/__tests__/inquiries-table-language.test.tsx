import { render, screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./inquiries-ui-fixture")).routing,
);
vi.mock(
  "next/navigation",
  async () => (await import("./inquiries-ui-fixture")).navigation,
);

import { InquiriesTable } from "../inquiries-table";
import {
  inInquiriesApp,
  MEMBERS,
  prepareBrowser,
  resetInquiriesUi,
  type Locale,
} from "./inquiries-ui-fixture";
import { FIRST } from "./inquiry-data";

const RESULT = {
  items: [FIRST],
  totalItems: 1,
  totalPages: 1,
  currentPage: 1,
  pageSize: 50,
};

const tableIn = (locale: Locale) =>
  inInquiriesApp(
    <InquiriesTable
      result={RESULT}
      filters={{
        page: 1,
        pageSize: 50,
        search: undefined,
        sortBy: "createdAt",
        sortDir: "asc",
        status: undefined,
        ownerId: undefined,
        formId: undefined,
      }}
      members={MEMBERS}
      forms={[]}
    />,
    { locale },
  );

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("the list of inquiries after a change of the language", () => {
  it("has its columns in the new language", () => {
    const { rerender } = render(tableIn("en"));
    expect(screen.getByRole("columnheader", { name: "From" })).toBeVisible();

    rerender(tableIn("pl"));

    expect(screen.getByRole("columnheader", { name: "Od" })).toBeVisible();
    expect(screen.queryByRole("columnheader", { name: "From" })).toBeNull();
  });
});
