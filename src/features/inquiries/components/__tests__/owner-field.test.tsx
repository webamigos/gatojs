import { screen, waitFor } from "@testing-library/react";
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

import type { SelectOption } from "@/shared/lib/options/select-option";
import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import { OwnerField } from "../owner-field";
import {
  answerLater,
  button,
  choose,
  chooseIn,
  combobox,
  commands,
  CONFIRMATION,
  CONNECTION_TEXT,
  DENIED,
  DENIED_TEXT,
  MARTA_ID,
  MEMBERS,
  OLGA_ID,
  open,
  prepareBrowser,
  refresh,
  resetInquiriesUi,
  STRANGER_ID,
  toast,
  type AppOptions,
} from "./inquiries-ui-fixture";
import { INQUIRY_ID } from "./inquiry-data";

const OLGA = { value: OLGA_ID, label: "Olga Owner" };
const MARTA = { value: MARTA_ID, label: "Marta Nowak" };

const show = (owner: SelectOption | null, options: AppOptions = {}) =>
  open(
    <OwnerField inquiryId={INQUIRY_ID} owner={owner} members={MEMBERS} />,
    options,
  );

const field = () => combobox(/^In charge/);

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("the field with the person in charge", () => {
  it("is empty when nobody is in charge", () => {
    show(null);

    expect(field()).toHaveValue("");
  });

  it("names a person who no longer belongs to the organization", () => {
    show({ value: STRANGER_ID, label: "Gone Person" });

    expect(field()).toHaveValue("Gone Person");
  });

  it("saves a chosen person at once", async () => {
    const user = show(null);

    await chooseIn(user, field(), "Marta Nowak");

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(commands.assignInquiry).toHaveBeenCalledOnce();
    expect(commands.assignInquiry.mock.calls[0]?.[0]).toEqual({
      id: "0190a000-0000-7000-8000-000000000101",
      ownerId: "0190a000-0000-7000-8000-0000000000c2",
    });
    expect(toast.success.mock.calls).toEqual([["Person in charge saved"]]);
    expect(field()).toHaveValue("Marta Nowak");
  });

  it("gives the inquiry of one person to another in one step", async () => {
    const user = show(OLGA);

    await choose(user, /^In charge/, "Marta Nowak");

    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
    expect(commands.assignInquiry.mock.calls.map(([input]) => input)).toEqual([
      {
        id: "0190a000-0000-7000-8000-000000000101",
        ownerId: "0190a000-0000-7000-8000-0000000000c2",
      },
    ]);
  });

  it("saves at once that nobody is in charge", async () => {
    const user = show(MARTA);

    await user.click(button("Clear"));

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(commands.assignInquiry).toHaveBeenCalledOnce();
    expect(commands.assignInquiry.mock.calls[0]?.[0]).toEqual({
      id: "0190a000-0000-7000-8000-000000000101",
      ownerId: null,
    });
    expect(field()).toHaveValue("");
  });

  it("takes no other person while one is being saved", async () => {
    const answer = answerLater(commands.assignInquiry);
    const user = show(null);
    await chooseIn(user, field(), "Marta Nowak");

    await user.click(field());
    await user.keyboard("{ArrowDown}");

    expect(screen.queryByRole("option")).toBeNull();
    await answer({ success: true });
    expect(commands.assignInquiry).toHaveBeenCalledOnce();
  });
});

describe("a person in charge who is not saved", () => {
  it("is refused with a message, and the field names the saved person again", async () => {
    commands.assignInquiry.mockResolvedValueOnce(DENIED);
    const user = show(OLGA);

    await choose(user, /^In charge/, "Marta Nowak");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([[DENIED_TEXT]]),
    );
    expect(toast.success).not.toHaveBeenCalled();
    await waitFor(() => expect(field()).toHaveValue("Olga Owner"));
  });

  it("says that the connection was lost, and can be chosen again", async () => {
    commands.assignInquiry.mockRejectedValueOnce(new Error("offline"));
    const user = show(null);
    await chooseIn(user, field(), "Marta Nowak");
    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([[CONNECTION_TEXT]]),
    );
    await waitFor(() => expect(field()).toHaveValue(""));

    await chooseIn(user, field(), "Marta Nowak");

    await waitFor(() =>
      expect(toast.success.mock.calls).toEqual([["Person in charge saved"]]),
    );
  });
});

describe("the person in charge in service mode", () => {
  it("is saved only with the confirmation of the organization", async () => {
    const user = show(null, { serviceMode: true });
    await chooseIn(user, field(), "Marta Nowak");
    expect(await findQuestion("Service mode")).toBeVisible();
    expect(commands.assignInquiry).not.toHaveBeenCalled();

    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.assignInquiry).toHaveBeenCalledOnce());
    expect(commands.assignInquiry.mock.calls[0]?.[1]).toEqual(CONFIRMATION);
  });

  it("stays as it was after Cancel", async () => {
    const user = show(OLGA, { serviceMode: true });
    await choose(user, /^In charge/, "Marta Nowak");

    await answerQuestion("Service mode", "Cancel");

    expect(commands.assignInquiry).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    await waitFor(() => expect(field()).toHaveValue("Olga Owner"));
  });
});
