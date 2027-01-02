import { screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => ({
  toast: (await import("./quotes-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./quotes-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/create-version-command",
  async () => (await import("./quotes-ui-fixture")).commandFiles.createVersion,
);

import { answerQuestion } from "@/test/confirm-dialog";
import { NewVersionButton } from "../new-version-button";
import {
  answerLater,
  button,
  CHANGED,
  CHANGED_TEXT,
  commands,
  CONNECTION_TEXT,
  navigate,
  open,
  ORGANIZATION_ID,
  prepareBrowser,
  QUOTE_ID,
  refresh,
  resetQuotesUi,
  toast,
  type AppOptions,
} from "./quotes-ui-fixture";

const VERSION_ID = "0190a000-0000-7000-8000-000000000101";
const MAKE = "Make a new version";

function openButton(options: AppOptions = {}) {
  return open(
    <NewVersionButton quoteId={QUOTE_ID} versionId={VERSION_ID} />,
    options,
  );
}

beforeAll(prepareBrowser);

beforeEach(() => {
  resetQuotesUi();
  commands.createVersion.mockResolvedValue({
    success: true,
    data: { versionNumber: 2 },
  });
});

describe("the button for a new version", () => {
  it.each([
    ["en", "Make a new version", "New version saved as a draft"],
    ["pl", "Przygotuj nową wersję", "Nowa wersja zapisana jako szkic"],
  ] as const)(
    "makes one of the shown version in %s, says so and opens the quote",
    async (locale, name, said) => {
      const user = openButton({ locale });

      await user.click(button(name));

      await waitFor(() =>
        expect(navigate.mock.calls).toEqual([
          ["/quotes/0190a000-0000-7000-8000-000000000001"],
        ]),
      );
      expect(commands.createVersion).toHaveBeenCalledOnce();
      expect(commands.createVersion.mock.calls[0]?.[0]).toEqual({
        versionId: "0190a000-0000-7000-8000-000000000101",
      });
      expect(toast.success.mock.calls).toEqual([[said]]);
      expect(toast.error).not.toHaveBeenCalled();
    },
  );

  it("reads the quote again after a new version, so the page is not the old one", async () => {
    const user = openButton();
    expect(refresh).not.toHaveBeenCalled();

    await user.click(button(MAKE));

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  });

  it("does not make two on a double click", async () => {
    const answer = answerLater(commands.createVersion);
    const user = openButton();

    await user.click(button(MAKE));
    await user.click(screen.getByRole("button"));
    await answer({ success: true, data: { versionNumber: 2 } });

    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(commands.createVersion).toHaveBeenCalledOnce();
  });

  it("shows the notice when somebody changed the quote first, and stays on the page", async () => {
    commands.createVersion.mockResolvedValue(CHANGED);
    const user = openButton();

    await user.click(button(MAKE));

    expect(await screen.findByText(CHANGED_TEXT)).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("says why no version was made", async () => {
    commands.createVersion.mockResolvedValue({
      success: false,
      code: "quotes.version-in-work",
      error: "This quote already has a version in work",
    });
    const user = openButton();

    await user.click(button(MAKE));

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["This quote already has a version in work"],
      ]),
    );
    expect(navigate).not.toHaveBeenCalled();
  });

  it("says that the connection failed", async () => {
    commands.createVersion.mockRejectedValue(new Error("offline"));
    const user = openButton();

    await user.click(button(MAKE));

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([[CONNECTION_TEXT]]),
    );
    expect(navigate).not.toHaveBeenCalled();
  });

  it("in service mode asks for the confirmation first", async () => {
    const user = openButton({ serviceMode: true });
    await user.click(button(MAKE));
    await answerQuestion("Service mode", "Cancel");
    expect(commands.createVersion).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();

    await waitFor(() =>
      expect(button(MAKE)).not.toHaveAttribute("aria-disabled", "true"),
    );
    await user.click(button(MAKE));
    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.createVersion).toHaveBeenCalledOnce());
    expect(commands.createVersion.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: ORGANIZATION_ID,
    });
  });
});
