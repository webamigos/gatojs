import { useState } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PeopleField } from "../people-field";
import {
  button,
  choose,
  combobox,
  MARTA_ID,
  MEMBERS,
  OLGA_ID,
  open,
  prepareBrowser,
  resetInquiriesUi,
} from "./inquiries-ui-fixture";

const PEOPLE = /^Who gets a mail about a new inquiry/;

function FormWithPeople({ atStart }: { atStart: string[] }) {
  const [ids, setIds] = useState(atStart);
  return (
    <>
      <PeopleField
        members={MEMBERS}
        value={ids}
        isLocked={false}
        onChange={setIds}
      />
      <button type="button" onClick={() => setIds([OLGA_ID, MARTA_ID])}>
        Everybody
      </button>
    </>
  );
}

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("the focus in the field with people who get a mail", () => {
  it("is not taken when the form opens", () => {
    open(<FormWithPeople atStart={[OLGA_ID]} />);

    expect(combobox(PEOPLE)).toBeVisible();
    expect(document.body).toHaveFocus();
  });

  it("goes to the field after a person is removed", async () => {
    const user = open(<FormWithPeople atStart={[OLGA_ID, MARTA_ID]} />);

    await user.click(button("Remove: Olga Owner"));

    expect(combobox(PEOPLE)).toHaveFocus();
  });

  it("is in the field after a person is chosen there", async () => {
    const user = open(<FormWithPeople atStart={[]} />);

    await choose(user, PEOPLE, "Marta Nowak");

    expect(button("Remove: Marta Nowak")).toBeVisible();
    expect(combobox(PEOPLE)).toHaveFocus();
  });

  it("stays where it is when people are added in another way", async () => {
    const user = open(<FormWithPeople atStart={[]} />);

    await user.click(button("Everybody"));

    expect(button("Remove: Marta Nowak")).toBeVisible();
    expect(button("Everybody")).toHaveFocus();
  });

  it("stays where it is also when a person was removed before", async () => {
    const user = open(<FormWithPeople atStart={[OLGA_ID, MARTA_ID]} />);
    await user.click(button("Remove: Olga Owner"));

    await user.click(button("Everybody"));

    expect(button("Remove: Olga Owner")).toBeVisible();
    expect(button("Everybody")).toHaveFocus();
  });
});

describe("clearing the field with people who get a mail", () => {
  it("changes nothing", async () => {
    const onChange = vi.fn<(ids: string[]) => void>();
    const user = open(
      <PeopleField
        members={MEMBERS}
        value={[OLGA_ID]}
        isLocked={false}
        onChange={onChange}
      />,
    );
    await choose(user, PEOPLE, "Marta Nowak");
    onChange.mockReset();

    await user.click(button("Clear"));

    expect(combobox(PEOPLE)).toHaveValue("");
    expect(onChange).not.toHaveBeenCalled();
  });
});
