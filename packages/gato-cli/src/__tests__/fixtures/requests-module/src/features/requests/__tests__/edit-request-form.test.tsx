import { Suspense, use } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import type { OperationResult } from "@/shared/types/common";
import { expectFocusToSettleOn } from "@/test/browser-focus";
import { TestIntlProvider } from "@/test/intl";

interface ShownRequest {
  id: string;
  title: string;
  amount: number;
  version: string;
}

type Save = (
  input: ShownRequest,
  confirmation?: unknown,
) => Promise<OperationResult<unknown>>;

const { save, toast, page } = vi.hoisted(() => ({
  save: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  page: {
    refresh: () => undefined as void,
    refreshSlowly: () => async () => undefined as void,
  },
}));

vi.mock("sonner", () => ({ toast }));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: () => page.refresh(), push: vi.fn() }),
}));
vi.mock("../services/commands/update-request-command", () => ({
  updateRequestCommand: save,
}));

import { EditRequestForm } from "../components/edit-request-form";
import { messages } from "./next-fixture";

const ID = "0190a000-0000-7000-8000-000000000001";
const ORGANIZATION_ID = "0190a000-0000-7000-8000-00000000000a";

const LOADED = {
  id: ID,
  title: "Seeded",
  amount: 12_000,
  version: "2026-03-01T10:00:00.123Z",
};
const SAVED_BY_ANNA = {
  id: ID,
  title: "First",
  amount: 12_000,
  version: "2026-03-01T10:05:00.000Z",
};
const AMOUNT_OF_13_000 = {
  id: ID,
  title: "Seeded",
  amount: 13_000,
  version: "2026-03-01T10:05:00.000Z",
};
const STATUS_CHANGED = { ...LOADED, version: "2026-03-01T10:05:00.000Z" };
const WITH_DELIVERY = { ...LOADED, delivery: "By post" };
const WITH_DELIVERY_AFTER_STATUS_CHANGE = {
  ...WITH_DELIVERY,
  version: "2026-03-01T10:05:00.000Z",
};
const WITH_NEW_DELIVERY = {
  ...WITH_DELIVERY,
  delivery: "By courier",
  version: "2026-03-01T10:10:00.000Z",
};
const SAVED_BY_MAREK = {
  id: ID,
  title: "Second",
  amount: 12_000,
  version: "2026-03-01T10:10:00.000Z",
};

const CHANGED: OperationResult<unknown> = {
  success: false,
  code: "core.record-changed",
  error: "Somebody saved this record first. Your changes are not saved.",
};

const command = vi.mocked(save as Save);

let inDatabase: ShownRequest;

function FormOf({ source }: { source: ShownRequest | Promise<ShownRequest> }) {
  return (
    <EditRequestForm
      request={source instanceof Promise ? use(source) : source}
    />
  );
}

function openPage({ serviceMode = false } = {}) {
  const shown = (source: ShownRequest | Promise<ShownRequest>) => (
    <TestIntlProvider locale="en" messages={messages}>
      <ServiceModeProvider
        active={serviceMode}
        organizationId={ORGANIZATION_ID}
        organizationName="Acme"
      >
        <Suspense fallback="The page is gone">
          <FormOf source={source} />
        </Suspense>
      </ServiceModeProvider>
    </TestIntlProvider>
  );
  const { rerender } = render(shown({ ...inDatabase }));
  page.refresh = () => rerender(shown({ ...inDatabase }));
  page.refreshSlowly = () => {
    const { promise, resolve } = Promise.withResolvers<ShownRequest>();
    page.refresh = () => rerender(shown(promise));
    return () => act(async () => resolve({ ...inDatabase }));
  };
  return userEvent.setup();
}

type User = ReturnType<typeof openPage>;

function saveButton(): HTMLElement {
  return screen.getByRole("button", { name: "Save" });
}

function answerLater(): (answer: OperationResult<unknown>) => Promise<void> {
  const { promise, resolve } =
    Promise.withResolvers<OperationResult<unknown>>();
  command.mockReturnValueOnce(promise);
  return (answer) => act(async () => resolve(answer));
}

function title(): HTMLElement {
  return screen.getByRole("textbox", { name: "Title" });
}

function amount(): HTMLElement {
  return screen.getByLabelText("Amount");
}

function expectAmount(value: string): void {
  expect(amount()).toHaveProperty("value", value);
}

async function typeAndSave(user: User, text: string): Promise<void> {
  await user.clear(title());
  await user.type(title(), text);
  await user.click(screen.getByRole("button", { name: "Save" }));
}

async function refusedBecauseAnnaWasFirst(): Promise<User> {
  const user = openPage();
  inDatabase = SAVED_BY_ANNA;
  command.mockResolvedValue(CHANGED);
  await typeAndSave(user, "Second");
  await screen.findByRole("alert");
  return user;
}

beforeEach(() => {
  inDatabase = LOADED;
  command.mockReset();
});

describe("EditRequestForm", () => {
  it("sends the title with the version it was loaded with", async () => {
    const user = openPage();
    command.mockResolvedValue({ success: true });

    expect(title()).toHaveValue("Seeded");
    expect(screen.queryByRole("alert")).toBeNull();
    await typeAndSave(user, "First");

    await waitFor(() => expect(command).toHaveBeenCalledTimes(1));
    expect(command.mock.calls[0]?.[0]).toEqual({
      id: ID,
      title: "First",
      amount: 12_000,
      version: "2026-03-01T10:00:00.123Z",
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("sends the next save with the version that came after its own save", async () => {
    const user = openPage();
    command.mockImplementation(async () => {
      inDatabase = SAVED_BY_ANNA;
      return { success: true };
    });
    await typeAndSave(user, "First");
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));

    await typeAndSave(user, "Second");

    await waitFor(() => expect(command).toHaveBeenCalledTimes(2));
    expect(command.mock.calls[1]?.[0]).toEqual({
      id: ID,
      title: "Second",
      amount: 12_000,
      version: "2026-03-01T10:05:00.000Z",
    });
  });

  it("leaves the focus on Save after an ordinary save", async () => {
    const user = openPage();
    command.mockImplementation(async () => {
      inDatabase = SAVED_BY_ANNA;
      return { success: true };
    });

    await typeAndSave(user, "First");

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(saveButton()).not.toHaveAttribute("aria-disabled", "true"),
    );
    await expectFocusToSettleOn(saveButton);
  });

  it("does not take a newer version while the person types", async () => {
    const user = openPage();
    command.mockResolvedValue(CHANGED);
    await user.clear(title());
    await user.type(title(), "Second");

    inDatabase = SAVED_BY_ANNA;
    page.refresh();

    expect(title()).toHaveValue("Second");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("alert");
    expect(command.mock.calls[0]?.[0]).toEqual({
      id: ID,
      title: "Second",
      amount: 12_000,
      version: "2026-03-01T10:00:00.123Z",
    });
  });
});

describe("EditRequestForm next to a refreshed page", () => {
  it("shows the notice next to the old amount, and keeps the unsaved title", async () => {
    const user = openPage();
    await user.type(title(), " again");
    expectAmount("12000");
    expect(screen.queryByRole("alert")).toBeNull();

    inDatabase = AMOUNT_OF_13_000;
    page.refresh();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Somebody saved this record first. Your changes are not saved.",
    );
    expectAmount("12000");
    expect(title()).toHaveValue("Seeded again");
    expect(command).not.toHaveBeenCalled();
  });

  it("loads 13,000 from the notice, which comes back with the next version only", async () => {
    const user = openPage();
    inDatabase = AMOUNT_OF_13_000;
    page.refresh();

    await user.click(
      await screen.findByRole("button", { name: "Load the current version" }),
    );

    await waitFor(() => expectAmount("13000"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    page.refresh();
    expect(screen.queryByRole("alert")).toBeNull();

    inDatabase = SAVED_BY_MAREK;
    page.refresh();

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expectAmount("13000");
  });

  it("moves the focus to the title when a version from a refresh is loaded with the keyboard", async () => {
    const user = openPage();
    inDatabase = AMOUNT_OF_13_000;
    page.refresh();
    (
      await screen.findByRole("button", { name: "Load the current version" })
    ).focus();

    await user.keyboard("{Enter}");

    await waitFor(() => expectAmount("13000"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    await expectFocusToSettleOn(title);
  });

  it("hides the notice of a refresh while a save is running, and shows a new one after a refusal", async () => {
    const user = openPage();
    inDatabase = AMOUNT_OF_13_000;
    page.refresh();
    const alertOfRefresh = await screen.findByRole("alert");
    const answer = answerLater();

    await user.click(saveButton());

    expect(command).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();

    await answer(CHANGED);

    expect(await screen.findByRole("alert")).not.toBe(alertOfRefresh);
  });

  it("shows the notice for a change of a field that the form does not know, but not for a new version only", async () => {
    inDatabase = WITH_DELIVERY;
    openPage();

    inDatabase = WITH_DELIVERY_AFTER_STATUS_CHANGE;
    page.refresh();
    expect(screen.queryByRole("alert")).toBeNull();

    inDatabase = WITH_NEW_DELIVERY;
    page.refresh();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Somebody saved this record first. Your changes are not saved.",
    );
  });

  it("shows no notice for the same version, and keeps the unsaved title", async () => {
    const user = openPage();
    await user.type(title(), " again");

    page.refresh();

    expect(screen.queryByRole("alert")).toBeNull();
    expect(title()).toHaveValue("Seeded again");
    expectAmount("12000");
  });

  it("takes the version of a status change without a notice, and keeps the unsaved title", async () => {
    const user = openPage();
    command.mockResolvedValue({ success: true });
    await user.type(title(), " again");

    inDatabase = STATUS_CHANGED;
    page.refresh();

    expect(screen.queryByRole("alert")).toBeNull();
    expect(title()).toHaveValue("Seeded again");
    await user.click(saveButton());
    await waitFor(() => expect(command).toHaveBeenCalledTimes(1));
    expect(command.mock.calls[0]?.[0]).toEqual({
      id: ID,
      title: "Seeded again",
      amount: 12_000,
      version: "2026-03-01T10:05:00.000Z",
    });
  });

  it("keeps the unsaved amount after a status change", async () => {
    const user = openPage();
    await user.clear(amount());
    await user.type(amount(), "15000");

    inDatabase = STATUS_CHANGED;
    page.refresh();

    expect(screen.queryByRole("alert")).toBeNull();
    expectAmount("15000");
  });

  it("shows the notice also when the person typed the new amount of somebody else", async () => {
    const user = openPage();
    await user.clear(amount());
    await user.type(amount(), "13000");

    inDatabase = AMOUNT_OF_13_000;
    page.refresh();

    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("does not save over another amount with the new version", async () => {
    const user = openPage();
    command.mockResolvedValue(CHANGED);
    await user.type(title(), " again");
    inDatabase = AMOUNT_OF_13_000;
    page.refresh();

    await user.click(saveButton());

    await waitFor(() => expect(command).toHaveBeenCalledTimes(1));
    expect(command.mock.calls[0]?.[0]).toEqual({
      id: ID,
      title: "Seeded again",
      amount: 12_000,
      version: "2026-03-01T10:00:00.123Z",
    });
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("shows one notice when the refresh comes after a refused save", async () => {
    await refusedBecauseAnnaWasFirst();

    page.refresh();

    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(title()).toHaveValue("Second");
  });

  it("shows no notice after its own save of another amount", async () => {
    const user = openPage();
    command.mockImplementation(async () => {
      inDatabase = AMOUNT_OF_13_000;
      return { success: true };
    });

    await user.clear(amount());
    await user.type(amount(), "13000");
    await user.click(saveButton());

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(command.mock.calls[0]?.[0]).toEqual({
      id: ID,
      title: "Seeded",
      amount: 13_000,
      version: "2026-03-01T10:00:00.123Z",
    });
    await waitFor(() =>
      expect(saveButton()).not.toHaveAttribute("aria-disabled", "true"),
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expectAmount("13000");
  });

  it("does not save an empty amount", async () => {
    const user = openPage();

    await user.clear(amount());
    await user.click(saveButton());

    expect(command).not.toHaveBeenCalled();
  });
});

describe("EditRequestForm after somebody saved first", () => {
  it("shows the notice, keeps the typed title and offers no way to save anyway", async () => {
    const user = await refusedBecauseAnnaWasFirst();

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Somebody saved this record first. Your changes are not saved.",
    );
    expect(title()).toHaveValue("Second");
    expect(
      screen
        .getAllByRole("button")
        .map((button) => button.textContent)
        .sort(),
    ).toEqual(["Load the current version", "Save"]);

    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(new Set(command.mock.calls.map(([{ version }]) => version))).toEqual(
      new Set(["2026-03-01T10:00:00.123Z"]),
    );
    expect(title()).toHaveValue("Second");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("shows only the notice, not an error toast", async () => {
    await refusedBecauseAnnaWasFirst();

    await waitFor(() =>
      expect(saveButton()).not.toHaveAttribute("aria-disabled", "true"),
    );
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("cannot be edited or saved while the current version is loading", async () => {
    const user = await refusedBecauseAnnaWasFirst();
    const finishLoading = page.refreshSlowly();

    // WHY: the page suspends inside this click, and React resumes it only after an awaited act.
    await act(() =>
      user.click(
        screen.getByRole("button", { name: "Load the current version" }),
      ),
    );

    expect(title()).toHaveAttribute("readonly");
    expect(amount()).toHaveAttribute("readonly");
    expect(saveButton()).toHaveAttribute("aria-disabled", "true");
    await user.type(title(), " again");
    await user.click(saveButton());
    expect(title()).toHaveValue("Second");
    expect(command).toHaveBeenCalledTimes(1);

    await finishLoading();

    await waitFor(() => expect(title()).toHaveValue("First"));
    expect(title()).not.toHaveAttribute("readonly");
    expect(saveButton()).not.toHaveAttribute("aria-disabled", "true");
  });

  it("announces a second refusal with a new alert", async () => {
    const user = await refusedBecauseAnnaWasFirst();
    const firstAlert = screen.getByRole("alert");
    const answer = answerLater();

    await user.click(saveButton());

    expect(command).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();

    await answer(CHANGED);

    expect(await screen.findByRole("alert")).not.toBe(firstAlert);
    expect(title()).toHaveValue("Second");
  });

  it("does not load the current version while a save is running", async () => {
    const user = await refusedBecauseAnnaWasFirst();
    const answer = answerLater();
    await user.click(saveButton());
    expect(command).toHaveBeenCalledTimes(2);

    for (const button of screen.queryAllByRole("button", {
      name: "Load the current version",
    })) {
      await user.click(button);
    }
    await answer(CHANGED);

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(title()).toHaveValue("Second");
    await user.click(
      screen.getByRole("button", { name: "Load the current version" }),
    );
    await waitFor(() => expect(title()).toHaveValue("First"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("loads the current version on request, and then a save succeeds", async () => {
    const user = await refusedBecauseAnnaWasFirst();

    await user.click(
      screen.getByRole("button", { name: "Load the current version" }),
    );

    await waitFor(() => expect(title()).toHaveValue("First"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(command).toHaveBeenCalledTimes(1);

    command.mockImplementation(async () => {
      inDatabase = SAVED_BY_MAREK;
      return { success: true };
    });
    await typeAndSave(user, "Second");

    await waitFor(() => expect(command).toHaveBeenCalledTimes(2));
    expect(command.mock.calls[1]?.[0]).toEqual({
      id: ID,
      title: "Second",
      amount: 12_000,
      version: "2026-03-01T10:05:00.000Z",
    });
    await waitFor(() => expect(title()).toHaveValue("Second"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("moves the focus to the title when the current version is loaded with the keyboard", async () => {
    const user = await refusedBecauseAnnaWasFirst();
    screen.getByRole("button", { name: "Load the current version" }).focus();

    await user.keyboard("{Enter}");

    await waitFor(() => expect(title()).toHaveValue("First"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    await expectFocusToSettleOn(title);
  });

  it("loads the current version also when the page already had it", async () => {
    const user = openPage();
    command.mockResolvedValue(CHANGED);
    await user.type(title(), " again");
    inDatabase = SAVED_BY_ANNA;
    page.refresh();
    await user.click(screen.getByRole("button", { name: "Save" }));

    await user.click(
      await screen.findByRole("button", { name: "Load the current version" }),
    );

    await waitFor(() => expect(title()).toHaveValue("First"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });
});

describe("EditRequestForm after another failure", () => {
  it("says that a deleted request was not found, without the notice", async () => {
    const user = openPage();
    command.mockResolvedValue({
      success: false,
      code: "core.record-not-found",
      error: "The record was not found",
    });

    await typeAndSave(user, "Second");

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("The record was not found"),
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(title()).toHaveValue("Second");
  });

  it("keeps the typed title when the connection fails", async () => {
    const user = openPage();
    command.mockRejectedValue(new Error("offline"));

    await typeAndSave(user, "Second");

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Connection error. Please try again.",
      ),
    );
    expect(title()).toHaveValue("Second");
  });
});

describe("EditRequestForm in service mode", () => {
  it("saves nothing after Cancel and sends the confirmation after Change", async () => {
    const user = openPage({ serviceMode: true });
    command.mockResolvedValue({ success: true });

    await typeAndSave(user, "First");
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(command).not.toHaveBeenCalled();
    expect(title()).toHaveValue("First");

    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(await screen.findByRole("button", { name: "Change" }));

    await waitFor(() => expect(command).toHaveBeenCalledTimes(1));
    expect(command.mock.calls[0]).toEqual([
      {
        id: ID,
        title: "First",
        amount: 12_000,
        version: "2026-03-01T10:00:00.123Z",
      },
      { serviceModeConfirmed: true, organizationId: ORGANIZATION_ID },
    ]);
  });
});
