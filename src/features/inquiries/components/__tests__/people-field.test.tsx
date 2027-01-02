import { screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PeopleField } from "../people-field";
import {
  chooseIn,
  combobox,
  MARTA_ID,
  MEMBERS,
  OLGA_ID,
  open,
  prepareBrowser,
  resetInquiriesUi,
} from "./inquiries-ui-fixture";

const PEOPLE = /^Who gets a mail about a new inquiry/;

const onChange = vi.fn<(ids: string[]) => void>();

const show = (value: readonly string[], isLocked = false) =>
  open(
    <PeopleField
      members={MEMBERS}
      value={value}
      isLocked={isLocked}
      onChange={onChange}
    />,
  );

beforeAll(prepareBrowser);

beforeEach(() => {
  resetInquiriesUi();
  onChange.mockReset();
});

describe("the field with people who get a mail", () => {
  it("adds a person to those already chosen", async () => {
    const user = show([OLGA_ID]);

    await chooseIn(user, combobox(PEOPLE), "Marta Nowak");

    expect(onChange.mock.calls).toEqual([
      [
        [
          "0190a000-0000-7000-8000-0000000000c1",
          "0190a000-0000-7000-8000-0000000000c2",
        ],
      ],
    ]);
  });

  it("offers only people who are not chosen yet", async () => {
    const user = show([OLGA_ID]);

    await user.click(combobox(PEOPLE));

    expect(
      await screen.findByRole("option", { name: "Marta Nowak" }),
    ).toBeVisible();
    expect(screen.queryByRole("option", { name: "Olga Owner" })).toBeNull();
  });

  it("removes only the person of the button", async () => {
    const user = show([OLGA_ID, MARTA_ID]);

    await user.click(
      screen.getByRole("button", { name: "Remove: Olga Owner" }),
    );

    expect(onChange.mock.calls).toEqual([
      [["0190a000-0000-7000-8000-0000000000c2"]],
    ]);
  });

  it("changes nothing while it is locked", async () => {
    const user = show([OLGA_ID], true);

    await user.click(
      screen.getByRole("button", { name: "Remove: Olga Owner" }),
    );
    await user.click(combobox(PEOPLE));

    expect(screen.queryByRole("option")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});
