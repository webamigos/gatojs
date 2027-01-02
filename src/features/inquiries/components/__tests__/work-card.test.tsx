import { act, screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("./inquiries-ui-fixture")).sonner);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./inquiries-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/assign-inquiry-command",
  async () =>
    (await import("./inquiries-ui-fixture")).commandFiles.assignInquiry,
);
vi.mock(
  "../../services/commands/save-note-command",
  async () => (await import("./inquiries-ui-fixture")).commandFiles.saveNote,
);

import { WorkCard } from "../work-card";
import {
  combobox,
  MEMBERS,
  OLGA_ID,
  open,
  openWithRefresh,
  page,
  prepareBrowser,
  region,
  resetInquiriesUi,
  retype,
  textbox,
} from "./inquiries-ui-fixture";
import { INQUIRY } from "./inquiry-data";

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("the card with the work on an inquiry", () => {
  it("has fields for a person who may edit", () => {
    open(<WorkCard inquiry={INQUIRY} members={MEMBERS} />);

    expect(region("Work on the inquiry")).toContainElement(
      combobox(/^In charge/),
    );
    expect(combobox(/^In charge/)).toHaveValue("Marta Nowak");
    expect(textbox(/^Note/)).toHaveValue("Call after 10");
  });

  it("has only text without members", () => {
    open(<WorkCard inquiry={INQUIRY} members={null} />);

    expect(region("Work on the inquiry")).toHaveTextContent("Marta Nowak");
    expect(screen.getByText("Call after 10")).toBeVisible();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each([
    ["en", "Nobody", "There is no note."],
    ["pl", "Nikt", "Nie ma notatki."],
  ] as const)(
    "says in %s that nobody is in charge and there is no note",
    (locale, nobody, empty) => {
      open(
        <WorkCard
          inquiry={{ ...INQUIRY, owner: null, note: null }}
          members={null}
        />,
        { locale },
      );

      expect(screen.getByText(nobody)).toBeVisible();
      expect(screen.getByText(empty)).toBeVisible();
    },
  );

  it("keeps a note that is being typed when the page gets another person in charge", async () => {
    let inquiry = INQUIRY;
    const user = openWithRefresh(() => (
      <WorkCard inquiry={inquiry} members={MEMBERS} />
    ));
    await retype(user, textbox(/^Note/), "Wants a discount");

    inquiry = { ...INQUIRY, owner: { value: OLGA_ID, label: "Olga Owner" } };
    act(() => page.refresh());

    expect(combobox(/^In charge/)).toHaveValue("Olga Owner");
    expect(textbox(/^Note/)).toHaveValue("Wants a discount");
  });
});
