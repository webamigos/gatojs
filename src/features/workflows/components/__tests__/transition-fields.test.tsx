import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { refresh, toast } = vi.hoisted(() => ({
  refresh: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh, push: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast }));

// WHY: the library copies the methods of Date when it loads, and a fake Date has none to copy.
import "react-day-picker";
import type { OperationResult } from "@/shared/types/common";
import { expectFocusToSettleOn, focusLikeABrowser } from "@/test/browser-focus";
import type { TransitionView } from "../../contracts/status-view.types";
import type { StatusTransition } from "../../contracts/transition.schemas";
import {
  answerServiceMode,
  APPROVE,
  choose,
  isOff,
  menuButton,
  ORGANIZATION_ID,
  refusal,
  renderActions,
  SUCCESS,
} from "./transition-actions-fixture";
import {
  confirm,
  control,
  expectError,
  fillPayment,
  MARK_PAID,
  METHOD,
  NOTE,
  openPayment,
  PAID_ON,
  PAY_INPUT,
  pick,
  shownChoice,
  withFields,
} from "./transition-fields-fixture";

const REQUIRED = "This field is required";
const INVALID = "Check this value";
const NO_NUMBER = "Enter a number, for example 1.5";

const VALUES = { paidOn: "2027-03-05", method: "transfer" };

let stopFocusing: () => void;

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
});

afterEach(() => {
  stopFocusing();
});

function renderPayment(
  transition: TransitionView = MARK_PAID,
  options: Parameters<typeof renderActions>[0] = {},
) {
  return renderActions({
    status: "approved",
    transitions: [transition],
    ...options,
  });
}

async function untilClosed(): Promise<void> {
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

async function untilRefused(message: string): Promise<void> {
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(toast.error.mock.calls).toEqual([[message]]);
  await waitFor(() =>
    expect(isOff(screen.getByRole("button", { name: "Mark as paid" }))).toBe(
      false,
    ),
  );
}

function comesBefore(first: HTMLElement, second: HTMLElement): boolean {
  return Boolean(
    first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
}

describe("the dialog of a transition with fields", () => {
  it("has a date, a choice and a text area in the order of the fields", async () => {
    const { user, action } = renderPayment();

    const dialog = await openPayment(user);
    const date = control(dialog, "Payment date");
    const method = control(dialog, "Method");
    const note = control(dialog, "Note");

    expect(action).not.toHaveBeenCalled();
    expect(date).toHaveAttribute("type", "text");
    expect(method).toHaveRole("combobox");
    expect(note.tagName).toBe("TEXTAREA");
    expect(comesBefore(date, method)).toBe(true);
    expect(comesBefore(method, note)).toBe(true);
  });

  it("follows another order of the fields", async () => {
    const { user } = renderPayment(withFields(NOTE, PAID_ON));

    const dialog = await openPayment(user);

    expect(
      comesBefore(control(dialog, "Note"), control(dialog, "Payment date")),
    ).toBe(true);
  });

  it("marks only the required fields", async () => {
    const { user } = renderPayment();

    const dialog = await openPayment(user);

    expect(control(dialog, "Payment date")).toBeRequired();
    expect(control(dialog, "Method")).toBeRequired();
    expect(control(dialog, "Note")).not.toBeRequired();
    expect(dialog.getByText("Payment date")).toHaveTextContent(
      /^Payment date\s*\*$/,
    );
    expect(dialog.getByText("Method")).toHaveTextContent(/^Method\s*\*$/);
    expect(dialog.getByText("Note")).toHaveTextContent(/^Note$/);
  });

  it("asks also when every field is optional, and sends nothing before the answer", async () => {
    const { user, action } = renderPayment(withFields(NOTE));

    const dialog = await openPayment(user);
    expect(action).not.toHaveBeenCalled();
    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([[{ ...PAY_INPUT, values: {} }]]);
  });

  it("shows no error before the first try", async () => {
    const { user } = renderPayment();

    const dialog = await openPayment(user);

    expect(dialog.queryByText(REQUIRED)).toBeNull();
    expect(control(dialog, "Payment date")).not.toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });
});

describe("the values of the dialog", () => {
  it("are sent without the empty note", async () => {
    const { user, action, onChanged } = renderPayment();
    const dialog = await openPayment(user);

    await fillPayment(user, dialog);
    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [
        {
          ...PAY_INPUT,
          values: { paidOn: "2027-03-05", method: "transfer" },
        },
      ],
    ]);
    expect(toast.success.mock.calls).toEqual([["Status changed"]]);
    expect(onChanged).toHaveBeenCalledTimes(1);
    await expectFocusToSettleOn(() => menuButton());
  });

  it("have the note without the spaces around it", async () => {
    const { user, action } = renderPayment();
    const dialog = await openPayment(user);

    await fillPayment(user, dialog);
    await user.type(control(dialog, "Note"), " ok ");
    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls[0]?.[0]).toStrictEqual({
      ...PAY_INPUT,
      values: { paidOn: "2027-03-05", method: "transfer", note: "ok" },
    });
  });

  it("have no key for a note of spaces", async () => {
    const { user, action } = renderPayment(withFields(NOTE));
    const dialog = await openPayment(user);

    await user.type(control(dialog, "Note"), "   ");
    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([[{ ...PAY_INPUT, values: {} }]]);
  });

  it("have no key for any optional field that is empty, and no zero for a number", async () => {
    const { user, action } = renderPayment(
      withFields(
        { name: "fee", label: "Fee", kind: "number", required: false, min: 1 },
        {
          name: "code",
          label: "Code",
          kind: "text",
          required: false,
          minLength: 2,
        },
        { ...PAID_ON, required: false },
        { ...METHOD, required: false },
      ),
    );
    const dialog = await openPayment(user);

    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([[{ ...PAY_INPUT, values: {} }]]);
  });

  it.each([
    ["reason", "Bank fee"],
    ["recordId", "INV-1"],
    ["payment.code", "A1"],
    ["constructor", "A1"],
  ])(
    "keep the name %s of a field and do not change the rest of the input",
    async (name, text) => {
      const { user, action } = renderPayment(
        withFields({ name, label: "Code", kind: "text", required: true }),
      );
      const dialog = await openPayment(user);

      await user.type(control(dialog, "Code"), text);
      await confirm(user, dialog);

      await untilClosed();
      expect(action.mock.calls).toStrictEqual([
        [{ ...PAY_INPUT, values: { [name]: text } }],
      ]);
    },
  );
});

describe("a checkbox", () => {
  const SENT: TransitionView = withFields({
    name: "sent",
    label: "Invoice sent",
    kind: "checkbox",
    required: true,
  });

  it.each([
    ["is not touched", 0, false],
    ["is checked", 1, true],
    ["is checked and cleared", 2, false],
  ])(
    "that %s is sent as a value (%i clicks: %s)",
    async (_what, clicks, sent) => {
      const { user, action } = renderPayment(SENT);
      const dialog = await openPayment(user);

      for (let click = 0; click < clicks; click += 1) {
        await user.click(control(dialog, "Invoice sent"));
      }
      await confirm(user, dialog);

      await untilClosed();
      expect(action.mock.calls).toStrictEqual([
        [{ ...PAY_INPUT, values: { sent } }],
      ]);
    },
  );
});

describe("the label of a checkbox", () => {
  it("does not say that it must be checked, because no is an answer too", async () => {
    const { user } = renderPayment(
      withFields({
        name: "sent",
        label: "Invoice sent",
        kind: "checkbox",
        required: true,
      }),
    );

    const dialog = await openPayment(user);

    expect(control(dialog, "Invoice sent")).not.toBeRequired();
    expect(dialog.getByText("Invoice sent")).toHaveTextContent(
      /^Invoice sent$/,
    );
  });
});

describe("a choice", () => {
  it.each([
    ["en", "Change status", "Choose"],
    ["pl", "Zmień status", "Wybierz"],
  ] as const)(
    "asks in %s under %s to choose: %s",
    async (locale, menu, text) => {
      const { user } = renderPayment(MARK_PAID, { locale });

      await choose(user, "Mark as paid", menu);
      const dialog = within(await screen.findByRole("dialog"));

      expect(shownChoice(dialog, "Method")).toBe(text);
    },
  );

  it("shows the text of the option and sends its value", async () => {
    const { user, action } = renderPayment(withFields(METHOD));
    const dialog = await openPayment(user);

    await pick(user, dialog, "Method", "Card");
    await waitFor(() => expect(shownChoice(dialog, "Method")).toBe("Card"));
    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...PAY_INPUT, values: { method: "card" } }],
    ]);
  });

  it("marks the chosen option when the list is opened again", async () => {
    const { user } = renderPayment(withFields(METHOD));
    const dialog = await openPayment(user);
    await pick(user, dialog, "Method", "Card");
    await waitFor(() => expect(shownChoice(dialog, "Method")).toBe("Card"));

    await user.click(control(dialog, "Method"));

    expect(
      await screen.findByRole("option", { name: "Card", selected: true }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("option", { name: "Transfer", selected: false }),
    ).toBeInTheDocument();
  });

  it.each([
    ["an empty text", ""],
    ["a text with spaces around it", " cash "],
  ])("sends the value of the option as it is: %s", async (_what, value) => {
    const { user, action } = renderPayment(
      withFields({
        ...METHOD,
        options: [
          { value: "transfer", label: "Transfer" },
          { value, label: "Other" },
        ],
      }),
    );
    const dialog = await openPayment(user);

    await pick(user, dialog, "Method", "Other");
    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...PAY_INPUT, values: { method: value } }],
    ]);
  });

  it("that is required offers only the real options", async () => {
    const { user } = renderPayment(withFields(METHOD));
    const dialog = await openPayment(user);

    await user.click(control(dialog, "Method"));

    expect(
      (await screen.findAllByRole("option")).map(
        (option) => option.textContent,
      ),
    ).toEqual(["Transfer", "Card"]);
  });

  it("that is optional can be made empty again", async () => {
    const { user, action } = renderPayment(
      withFields({ ...METHOD, required: false }),
    );
    const dialog = await openPayment(user);

    await pick(user, dialog, "Method", "Transfer");
    await pick(user, dialog, "Method", "Choose");
    await waitFor(() => expect(shownChoice(dialog, "Method")).toBe("Choose"));
    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([[{ ...PAY_INPUT, values: {} }]]);
  });
});

describe("a number", () => {
  const fee = (limits: { min?: number; max?: number } = {}): TransitionView =>
    withFields({
      name: "fee",
      label: "Fee",
      kind: "number",
      required: true,
      ...limits,
    });

  it.each([
    ["en", "Change status", "12", 12],
    ["en", "Change status", "1.5", 1.5],
    ["en", "Change status", "-5", -5],
    ["en", "Change status", "0", 0],
    ["pl", "Zmień status", "1,5", 1.5],
    ["pl", "Zmień status", "1.5", 1.5],
    ["en", "Change status", "1,5", 1.5],
    ["en", "Change status", "-1,25", -1.25],
    ["en", "Change status", "1,2345", 1.2345],
    ["pl", "Zmień status", "1.2345", 1.2345],
    ["en", "Change status", "1.234", 1.234],
    ["pl", "Zmień status", "1,234", 1.234],
    ["pl", "Zmień status", "12", 12],
  ] as const)(
    "in %s under %s from the text %s is sent as the number %d",
    async (locale, menu, text, sent) => {
      const { user, action } = renderPayment(fee(), { locale });
      await choose(user, "Mark as paid", menu);
      const dialog = within(await screen.findByRole("dialog"));

      await user.type(control(dialog, "Fee"), text);
      await confirm(user, dialog);

      await untilClosed();
      expect(action.mock.calls).toStrictEqual([
        [{ ...PAY_INPUT, values: { fee: sent } }],
      ]);
    },
  );

  it.each([
    ["en", "Change status", "1,234", NO_NUMBER],
    ["en", "Change status", "0,125", NO_NUMBER],
    ["en", "Change status", "-1,234", NO_NUMBER],
    ["en", "Change status", "1,234.5", NO_NUMBER],
    ["en", "Change status", "1,234,567", NO_NUMBER],
    ["en", "Change status", "1,5,5", NO_NUMBER],
    ["en", "Change status", "1,", NO_NUMBER],
    ["en", "Change status", "abc", NO_NUMBER],
    ["en", "Change status", "0x10", NO_NUMBER],
    ["en", "Change status", "Infinity", NO_NUMBER],
    ["en", "Change status", "1 2", NO_NUMBER],
    ["en", "Change status", "1.2.3", NO_NUMBER],
    ["pl", "Zmień status", "1.234", "Wpisz liczbę, na przykład 1,5"],
    ["pl", "Zmień status", "1.234,5", "Wpisz liczbę, na przykład 1,5"],
    ["pl", "Zmień status", "abc", "Wpisz liczbę, na przykład 1,5"],
  ] as const)(
    "is not guessed in %s under %s from the text %s: %s",
    async (locale, menu, text, message) => {
      const { user, action } = renderPayment(fee(), { locale });
      await choose(user, "Mark as paid", menu);
      const dialog = within(await screen.findByRole("dialog"));

      await user.type(control(dialog, "Fee"), text);
      await confirm(user, dialog);

      await expectError(control(dialog, "Fee"), message);
      expect(control(dialog, "Fee")).toHaveValue(text);
      expect(action).not.toHaveBeenCalled();
    },
  );

  it.each(["-1", "100.5", "101"])(
    "outside of 0 to 100 is refused: %s",
    async (text) => {
      const { user, action } = renderPayment(fee({ min: 0, max: 100 }));
      const dialog = await openPayment(user);

      await user.type(control(dialog, "Fee"), text);
      await confirm(user, dialog);

      await expectError(control(dialog, "Fee"), INVALID);
      expect(action).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["0", 0],
    ["100", 100],
  ])("at the limit %s is accepted", async (text, sent) => {
    const { user, action } = renderPayment(fee({ min: 0, max: 100 }));
    const dialog = await openPayment(user);

    await user.type(control(dialog, "Fee"), text);
    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...PAY_INPUT, values: { fee: sent } }],
    ]);
  });

  it.each(["9007199254740992", "9007199254740993", "-9007199254740993"])(
    "that is too large to be exact is refused and not rounded: %s",
    async (text) => {
      const { user, action } = renderPayment(fee());
      const dialog = await openPayment(user);

      await user.type(control(dialog, "Fee"), text);
      await confirm(user, dialog);

      await expectError(control(dialog, "Fee"), INVALID);
      expect(control(dialog, "Fee")).toHaveValue(text);
      expect(action).not.toHaveBeenCalled();
    },
  );

  it("that is the largest exact one is sent without a change", async () => {
    const { user, action } = renderPayment(fee());
    const dialog = await openPayment(user);

    await user.type(control(dialog, "Fee"), "9007199254740991");
    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...PAY_INPUT, values: { fee: 9007199254740991 } }],
    ]);
  });

  it("that is required and empty is missing, not zero", async () => {
    const { user, action } = renderPayment(fee({ min: 0 }));
    const dialog = await openPayment(user);

    await confirm(user, dialog);

    await expectError(control(dialog, "Fee"), REQUIRED);
    expect(action).not.toHaveBeenCalled();
  });
});

describe("the keyboard of a phone", () => {
  it.each([
    ["is for numbers when the smallest number is 0", { min: 0 }],
    ["is for numbers when the smallest number is 5", { min: 5 }],
  ])("%s", async (_what, limits) => {
    const { user } = renderPayment(
      withFields({
        name: "fee",
        label: "Fee",
        kind: "number",
        required: true,
        ...limits,
      }),
    );

    const dialog = await openPayment(user);

    expect(control(dialog, "Fee")).toHaveAttribute("inputmode", "decimal");
  });

  it.each([
    ["a number without a limit", { kind: "number" }],
    ["a number with only an upper limit", { kind: "number", max: 100 }],
    ["a number that can be negative", { kind: "number", min: -5 }],
    ["a text", { kind: "text" }],
  ] as const)(
    "has every character, also a minus, for %s",
    async (_what, field) => {
      const { user } = renderPayment(
        withFields({ name: "fee", label: "Fee", required: true, ...field }),
      );

      const dialog = await openPayment(user);

      expect(control(dialog, "Fee")).not.toHaveAttribute("inputmode");
    },
  );
});

describe("a date", () => {
  beforeEach(() => {
    setClock("2027-03-01T12:00:00.000Z");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function setClock(now: string): void {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
  }

  it.each(["3/5/2027", "2027-03-05"])(
    "typed as %s is sent as 2027-03-05",
    async (text) => {
      const { user, action } = renderPayment(withFields(PAID_ON));
      const dialog = await openPayment(user);

      await user.type(control(dialog, "Payment date"), text);
      await confirm(user, dialog);

      await untilClosed();
      expect(action.mock.calls).toStrictEqual([
        [{ ...PAY_INPUT, values: { paidOn: "2027-03-05" } }],
      ]);
    },
  );

  it("typed and sent with Enter is sent as the day", async () => {
    const { user, action } = renderPayment(withFields(PAID_ON));
    const dialog = await openPayment(user);

    await user.type(control(dialog, "Payment date"), "3/5/2027{Enter}");

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...PAY_INPUT, values: { paidOn: "2027-03-05" } }],
    ]);
  });

  it("chosen in the calendar is sent as the day, and the dialog stays open until then", async () => {
    const { user, action } = renderPayment(withFields(PAID_ON));
    const dialog = await openPayment(user);
    await expectFocusToSettleOn(() => control(dialog, "Payment date"));

    await user.click(dialog.getByRole("button", { name: "Open the calendar" }));
    const calendar = within(
      await screen.findByRole("dialog", { name: "Calendar" }),
    );
    await user.click(
      await calendar.findByRole("button", { name: "Friday, March 5, 2027" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Calendar" })).toBeNull(),
    );
    expect(control(dialog, "Payment date")).toHaveValue("03/05/2027");
    expect(action).not.toHaveBeenCalled();
    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...PAY_INPUT, values: { paidOn: "2027-03-05" } }],
    ]);
  });

  it("that is optional and empty has no key", async () => {
    const { user, action } = renderPayment(
      withFields({ ...PAID_ON, required: false }),
    );
    const dialog = await openPayment(user);

    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([[{ ...PAY_INPUT, values: {} }]]);
  });

  it("that is required and empty is missing, and gets the focus", async () => {
    const { user, action } = renderPayment(withFields(PAID_ON));
    const dialog = await openPayment(user);

    await confirm(user, dialog);

    await expectError(control(dialog, "Payment date"), REQUIRED);
    await expectFocusToSettleOn(() =>
      dialog.getByRole("textbox", { name: /^Payment date/ }),
    );
    expect(action).not.toHaveBeenCalled();
  });

  it.each([
    ["an optional", false, "3/5/27"],
    ["a required", true, "3/5/27"],
    ["an optional", false, "3/5/20270"],
    ["a required", true, "3/5/20270"],
  ])(
    "in %s field (required: %s) typed as %s is not dropped, and the message shows a right one",
    async (_what, required, text) => {
      const { user, action } = renderPayment(
        withFields({ ...PAID_ON, required }, NOTE),
      );
      const dialog = await openPayment(user);
      const date = control(dialog, "Payment date");
      await user.type(date, text);

      await confirm(user, dialog);

      await expectError(date, "Enter a date such as 12/31/2027");
      expect(date).toHaveValue(text);
      expect(dialog.queryByText(REQUIRED)).toBeNull();
      expect(dialog.queryByText(INVALID)).toBeNull();
      await expectFocusToSettleOn(() => date);
      expect(action).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();

      await user.clear(date);
      await user.type(date, "3/5/2027");
      await confirm(user, dialog);
      await untilClosed();
      expect(action.mock.calls).toStrictEqual([
        [{ ...PAY_INPUT, values: { paidOn: "2027-03-05" } }],
      ]);
    },
  );

  it("that is wrong has the Polish message and form of a date on a Polish page", async () => {
    const { user, action } = renderPayment(withFields(PAID_ON), {
      locale: "pl",
    });
    await choose(user, "Mark as paid", "Zmień status");
    const dialog = within(await screen.findByRole("dialog"));

    await user.type(control(dialog, "Payment date"), "5.3.27");
    await confirm(user, dialog);

    await expectError(
      control(dialog, "Payment date"),
      "Wpisz datę, na przykład 31.12.2027",
    );
    expect(action).not.toHaveBeenCalled();
  });

  it("that is wrong has an example from the year of the organization, not of the server", async () => {
    setClock("2027-12-31T23:30:00.000Z");
    const { user } = renderPayment(withFields(PAID_ON), {
      timezone: "Asia/Tokyo",
    });
    const dialog = await openPayment(user);

    await user.type(control(dialog, "Payment date"), "3/5/27");
    await confirm(user, dialog);

    await expectError(
      control(dialog, "Payment date"),
      "Enter a date such as 12/31/2028",
    );
  });

  it("before the year 1000 is a real day, so the message has no example", async () => {
    const { user, action } = renderPayment(withFields(PAID_ON));
    const dialog = await openPayment(user);

    await user.type(control(dialog, "Payment date"), "0999-12-31");
    await confirm(user, dialog);

    await expectError(control(dialog, "Payment date"), INVALID);
    expect(dialog.queryByText(/Enter a date such as/)).toBeNull();
    expect(action).not.toHaveBeenCalled();
  });
});

describe("the check before the values are sent", () => {
  it.each([
    ["en", "Change status", "This field is required"],
    ["pl", "Zmień status", "To pole jest wymagane"],
  ] as const)(
    "says in %s under %s at both empty fields: %s",
    async (locale, menu, message) => {
      const { user, action } = renderPayment(MARK_PAID, { locale });
      await choose(user, "Mark as paid", menu);
      const dialog = within(await screen.findByRole("dialog"));

      await confirm(user, dialog);

      await expectError(control(dialog, "Payment date"), message);
      await expectError(control(dialog, "Method"), message);
      expect(dialog.getAllByText(message)).toHaveLength(2);
      expect(control(dialog, "Note")).not.toHaveAttribute(
        "aria-invalid",
        "true",
      );
      await expectFocusToSettleOn(() => control(dialog, "Payment date"));
      expect(action).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
    },
  );

  it("moves the focus to the choice when only the choice is missing", async () => {
    const { user, action } = renderPayment();
    const dialog = await openPayment(user);

    await user.type(control(dialog, "Payment date"), "2027-03-05");
    await confirm(user, dialog);

    await expectError(control(dialog, "Method"), REQUIRED);
    expect(dialog.getAllByText(REQUIRED)).toHaveLength(1);
    await expectFocusToSettleOn(() => control(dialog, "Method"));
    expect(action).not.toHaveBeenCalled();
  });

  it("does not take spaces for a required text", async () => {
    const { user, action } = renderPayment(
      withFields({ name: "code", label: "Code", kind: "text", required: true }),
    );
    const dialog = await openPayment(user);

    await user.type(control(dialog, "Code"), "   ");
    await confirm(user, dialog);

    await expectError(control(dialog, "Code"), REQUIRED);
    expect(action).not.toHaveBeenCalled();
  });

  it.each([
    ["en", "Change status", "a".repeat(501), "Check this value"],
    ["pl", "Zmień status", "a".repeat(501), "Sprawdź tę wartość"],
    ["en", "Change status", "\u{1f600}".repeat(251), "Check this value"],
  ] as const)(
    "refuses in %s a note over the limit and keeps the whole text (case %#)",
    async (locale, menu, text, message) => {
      const { user, action } = renderPayment(withFields(NOTE), { locale });
      await choose(user, "Mark as paid", menu);
      const dialog = within(await screen.findByRole("dialog"));

      await user.click(control(dialog, "Note"));
      await user.paste(text);
      await confirm(user, dialog);

      await expectError(control(dialog, "Note"), message);
      expect(control(dialog, "Note")).toHaveValue(text);
      expect(action).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["500 characters", "a".repeat(500)],
    ["500 characters and spaces around them", ` ${"a".repeat(500)} `],
  ])("accepts a note of %s", async (_what, text) => {
    const { user, action } = renderPayment(withFields(NOTE));
    const dialog = await openPayment(user);

    await user.click(control(dialog, "Note"));
    await user.paste(text);
    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...PAY_INPUT, values: { note: "a".repeat(500) } }],
    ]);
  });

  it("refuses a text that is too short, also in an optional field", async () => {
    const { user, action } = renderPayment(
      withFields({
        name: "code",
        label: "Code",
        kind: "text",
        required: false,
        minLength: 2,
      }),
    );
    const dialog = await openPayment(user);
    const code = control(dialog, "Code");

    await user.type(code, "A");
    await confirm(user, dialog);
    await expectError(code, INVALID);
    expect(action).not.toHaveBeenCalled();

    await user.type(code, "1");
    await confirm(user, dialog);
    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...PAY_INPUT, values: { code: "A1" } }],
    ]);
  });

  it("lets the corrected values through and keeps the others", async () => {
    const { user, action } = renderPayment();
    const dialog = await openPayment(user);
    await user.type(control(dialog, "Note"), "ok");
    await confirm(user, dialog);
    await expectError(control(dialog, "Payment date"), REQUIRED);

    await fillPayment(user, dialog);
    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...PAY_INPUT, values: { ...VALUES, note: "ok" } }],
    ]);
  });
});

describe("a refusal of the server", () => {
  it.each([
    ["invoices.open-credit-note", "A credit note is still open"],
    ["workflows.input-invalid", "Check the entered data"],
    ["workflows.input-too-large", "The entered data is too long"],
  ])(
    "with %s is a toast, and the dialog keeps the values for another try",
    async (code, message) => {
      const { user, action, onChanged } = renderPayment();
      action.mockResolvedValueOnce(refusal(code, message));
      const dialog = await openPayment(user);
      await fillPayment(user, dialog);
      await user.type(control(dialog, "Note"), "ok");

      await confirm(user, dialog);

      await untilRefused(message);
      expect(onChanged).not.toHaveBeenCalled();
      expect(control(dialog, "Payment date")).toHaveValue("03/05/2027");
      expect(shownChoice(dialog, "Method")).toBe("Transfer");
      expect(control(dialog, "Note")).toHaveValue("ok");
      expect(dialog.queryByText(REQUIRED)).toBeNull();
      expect(dialog.queryByText(INVALID)).toBeNull();

      await confirm(user, dialog);

      await untilClosed();
      const sent = { ...PAY_INPUT, values: { ...VALUES, note: "ok" } };
      expect(action.mock.calls).toStrictEqual([[sent], [sent]]);
      expect(toast.success.mock.calls).toEqual([["Status changed"]]);
    },
  );

  it("leaves the focus on the button for another try", async () => {
    const { user, action } = renderPayment();
    action.mockResolvedValue(
      refusal("workflows.input-invalid", "Check the entered data"),
    );
    const dialog = await openPayment(user);
    await fillPayment(user, dialog);

    await confirm(user, dialog);

    await untilRefused("Check the entered data");
    await expectFocusToSettleOn(() =>
      dialog.getByRole("button", { name: "Mark as paid" }),
    );
  });

  it("with workflows.status-changed closes the dialog", async () => {
    const { user, action, onChanged } = renderPayment();
    action.mockResolvedValue(
      refusal(
        "workflows.status-changed",
        "The status has changed in the meantime. Check it and try again",
      ),
    );
    const dialog = await openPayment(user);
    await fillPayment(user, dialog);

    await confirm(user, dialog);

    await untilClosed();
    expect(action).toHaveBeenCalledTimes(1);
    expect(toast.error.mock.calls).toEqual([
      ["The status has changed in the meantime. Check it and try again"],
    ]);
    expect(onChanged).not.toHaveBeenCalled();
    await expectFocusToSettleOn(() => menuButton());
  });

  it("does not come at all when the connection is lost, and the values stay", async () => {
    const { user, action } = renderPayment();
    action.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const dialog = await openPayment(user);
    await fillPayment(user, dialog);

    await confirm(user, dialog);

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Connection error. Please try again."],
      ]),
    );
    expect(control(dialog, "Payment date")).toHaveValue("03/05/2027");
    expect(shownChoice(dialog, "Method")).toBe("Transfer");
  });
});

describe("a transition with fields and a reason", () => {
  const WITH_REASON: TransitionView = { ...MARK_PAID, reason: "required" };

  it("has one dialog with both and sends both", async () => {
    const { user, action } = renderPayment(WITH_REASON);
    const dialog = await openPayment(user);
    expect(screen.getAllByRole("dialog")).toHaveLength(1);

    await fillPayment(user, dialog);
    await user.type(control(dialog, "Reason"), "Paid early");
    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...PAY_INPUT, reason: "Paid early", values: VALUES }],
    ]);
  });

  it("asks for the reason after the fields and checks both at once", async () => {
    const { user, action } = renderPayment(WITH_REASON);
    const dialog = await openPayment(user);
    expect(
      comesBefore(control(dialog, "Note"), control(dialog, "Reason")),
    ).toBe(true);

    await confirm(user, dialog);

    await expectError(control(dialog, "Payment date"), REQUIRED);
    await expectError(control(dialog, "Method"), REQUIRED);
    await expectError(control(dialog, "Reason"), "Enter a reason");
    await expectFocusToSettleOn(() => control(dialog, "Payment date"));
    expect(action).not.toHaveBeenCalled();
  });

  it("is not sent when only the reason is missing", async () => {
    const { user, action } = renderPayment(WITH_REASON);
    const dialog = await openPayment(user);
    await fillPayment(user, dialog);

    await confirm(user, dialog);

    await expectError(control(dialog, "Reason"), "Enter a reason");
    expect(dialog.queryByText(REQUIRED)).toBeNull();
    expect(action).not.toHaveBeenCalled();
  });

  it("does not mix the reason with a field called reason", async () => {
    const { user, action } = renderPayment({
      ...withFields({
        name: "reason",
        label: "Bank code",
        kind: "text",
        required: true,
      }),
      reason: "required",
    });
    const dialog = await openPayment(user);

    await user.type(control(dialog, "Bank code"), "A1");
    await user.type(control(dialog, "Reason"), "Paid early");
    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...PAY_INPUT, reason: "Paid early", values: { reason: "A1" } }],
    ]);
  });
});

describe("a transition with fields in service mode", () => {
  it("is confirmed after the fields, and the values are sent once", async () => {
    const { user, action } = renderPayment(MARK_PAID, { serviceMode: true });
    const dialog = await openPayment(user);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await fillPayment(user, dialog);

    await confirm(user, dialog);
    await answerServiceMode(user, "Cancel");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(action).not.toHaveBeenCalled();
    expect(control(dialog, "Payment date")).toHaveValue("03/05/2027");
    expect(shownChoice(dialog, "Method")).toBe("Transfer");

    await confirm(user, dialog);
    await answerServiceMode(user, "Change");

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [
        { ...PAY_INPUT, values: VALUES },
        { serviceModeConfirmed: true, organizationId: ORGANIZATION_ID },
      ],
    ]);
  });

  it("checks the fields before it asks for the confirmation", async () => {
    const { user, action } = renderPayment(MARK_PAID, { serviceMode: true });
    const dialog = await openPayment(user);

    await confirm(user, dialog);

    await expectError(control(dialog, "Payment date"), REQUIRED);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(action).not.toHaveBeenCalled();
  });
});

describe("the page behind the dialog", () => {
  it("can change without clearing the values or changing what was asked", async () => {
    const { user, action, showTransitions } = renderPayment();
    const dialog = await openPayment(user);
    await fillPayment(user, dialog);

    showTransitions([APPROVE, withFields({ ...PAID_ON }, { ...METHOD })]);

    expect(control(dialog, "Payment date")).toHaveValue("03/05/2027");
    expect(control(dialog, "Note")).toBeInTheDocument();
    await confirm(user, dialog);
    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...PAY_INPUT, values: VALUES }],
    ]);
  });

  it("opens an empty dialog the next time", async () => {
    const { user } = renderPayment();
    const first = await openPayment(user);
    await fillPayment(user, first);
    await user.click(first.getByRole("button", { name: "Go back" }));
    await untilClosed();

    const second = await openPayment(user);

    expect(control(second, "Payment date")).toHaveValue("");
    expect(shownChoice(second, "Method")).toBe("Choose");
  });

  it("keeps the values when Escape is pressed while they are saved", async () => {
    const { user, action } = renderPayment();
    const answer = Promise.withResolvers<OperationResult<StatusTransition>>();
    action.mockReturnValue(answer.promise);
    const dialog = await openPayment(user);
    await fillPayment(user, dialog);
    await confirm(user, dialog);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));

    await user.keyboard("{Escape}");

    expect(control(dialog, "Payment date")).toHaveValue("03/05/2027");
    await act(async () => answer.resolve(SUCCESS));
    await untilClosed();
    expect(action).toHaveBeenCalledTimes(1);
  });
});

describe("the dialog with the keyboard only", () => {
  it("goes through the fields in their order", async () => {
    const { user } = renderPayment();
    const dialog = await openPayment(user);
    act(() => control(dialog, "Payment date").focus());

    await user.tab();
    expect(
      dialog.getByRole("button", { name: "Open the calendar" }),
    ).toHaveFocus();
    await user.tab();
    expect(control(dialog, "Method")).toHaveFocus();
    await user.tab();
    expect(control(dialog, "Note")).toHaveFocus();
    await user.tab();
    expect(dialog.getByRole("button", { name: "Go back" })).toHaveFocus();
    await user.tab();
    expect(dialog.getByRole("button", { name: "Mark as paid" })).toHaveFocus();
  });

  it("checks a checkbox with Space and confirms with Enter", async () => {
    const { user, action } = renderPayment(
      withFields({
        name: "sent",
        label: "Invoice sent",
        kind: "checkbox",
        required: true,
      }),
    );
    const dialog = await openPayment(user);
    act(() => control(dialog, "Invoice sent").focus());

    await user.keyboard(" ");
    act(() => dialog.getByRole("button", { name: "Mark as paid" }).focus());
    await user.keyboard("{Enter}");

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...PAY_INPUT, values: { sent: true } }],
    ]);
  });
});
