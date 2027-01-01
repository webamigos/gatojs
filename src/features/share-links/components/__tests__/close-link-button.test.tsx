import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerQuestion, findQuestion } from "@/test/confirm-dialog";

const { revokeShareLink } = vi.hoisted(() => ({ revokeShareLink: vi.fn() }));

vi.mock(
  "@/i18n/routing",
  async () => (await import("./links-ui-fixture")).routing,
);
vi.mock("sonner", async () => (await import("./links-ui-fixture")).sonner);
vi.mock("../../services/commands/revoke-share-link", () => ({
  revokeShareLink,
}));

import { CloseLinkButton } from "../close-link-button";
import {
  inLinksApp,
  LINK_ID,
  ORGANIZATION_ID,
  refresh,
  toastError,
  toastSuccess,
} from "./links-ui-fixture";

const NAME = "Close the link: Made on 3/1/27";
const QUESTION = "Close this link?";

function show(options: Parameters<typeof inLinksApp>[1] = {}) {
  return render(
    inLinksApp(<CloseLinkButton id={LINK_ID} link="Made on 3/1/27" />, options),
  );
}

const closeButton = () => screen.getByRole("button", { name: NAME });

async function press() {
  await userEvent.setup().click(closeButton());
}

beforeEach(() => {
  revokeShareLink.mockReset().mockResolvedValue({ success: true });
});

describe("the button that closes a link", () => {
  it("has the word Close on it and asks first", async () => {
    show();
    expect(closeButton()).toHaveTextContent(/^Close$/);

    await press();

    expect(await findQuestion(QUESTION)).toHaveAccessibleDescription(
      "Nobody will be able to open it.",
    );
    expect(revokeShareLink).not.toHaveBeenCalled();
  });

  it("asks in Polish on a Polish page", async () => {
    show({ locale: "pl" });
    await userEvent
      .setup()
      .click(
        screen.getByRole("button", { name: "Zamknij link: Made on 3/1/27" }),
      );

    expect(await findQuestion("Zamknąć link?")).toHaveAccessibleDescription(
      "Nikt go już nie otworzy.",
    );
  });

  it("closes nothing after Cancel", async () => {
    show();
    await press();
    await answerQuestion(QUESTION, "Cancel");

    expect(revokeShareLink).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("closes this link after a yes, says so and loads the page again", async () => {
    show();
    await press();
    await answerQuestion(QUESTION, "Close");

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(revokeShareLink.mock.calls).toEqual([[{ id: LINK_ID }]]);
    expect(toastSuccess.mock.calls).toEqual([["Link closed"]]);
    expect(toastError).not.toHaveBeenCalled();
  });

  it("shows the message of a refusal and can be used again", async () => {
    revokeShareLink.mockResolvedValue({
      success: false,
      code: "core.denied",
      error: "You do not have permission",
    });
    show();
    await press();
    await answerQuestion(QUESTION, "Close");

    await waitFor(() =>
      expect(toastError.mock.calls).toEqual([["You do not have permission"]]),
    );
    expect(toastSuccess).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(closeButton()).not.toHaveAttribute("aria-disabled", "true"),
    );
  });

  it("says that the connection was lost and can be used again", async () => {
    revokeShareLink.mockRejectedValue(new Error("Failed to fetch"));
    show();
    await press();
    await answerQuestion(QUESTION, "Close");

    await waitFor(() =>
      expect(toastError.mock.calls).toEqual([
        ["Connection error. Please try again."],
      ]),
    );
    expect(toastSuccess).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(closeButton()).not.toHaveAttribute("aria-disabled", "true"),
    );
  });

  it("is busy until the answer comes and sends nothing twice", async () => {
    const answer = Promise.withResolvers<unknown>();
    revokeShareLink.mockReturnValue(answer.promise);
    show();
    await press();
    await answerQuestion(QUESTION, "Close");

    await waitFor(() =>
      expect(closeButton()).toHaveAttribute("aria-disabled", "true"),
    );
    await press();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(revokeShareLink).toHaveBeenCalledTimes(1);

    answer.resolve({ success: true });
    await waitFor(() =>
      expect(closeButton()).not.toHaveAttribute("aria-disabled", "true"),
    );
  });
});

describe("in service mode", () => {
  it("Cancel in the second question closes nothing", async () => {
    show({ serviceMode: true });
    await press();
    await answerQuestion(QUESTION, "Close");
    await answerQuestion("Service mode", "Cancel");

    expect(revokeShareLink).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(closeButton()).not.toHaveAttribute("aria-disabled", "true"),
    );
  });

  it("sends the confirmation of the active organization", async () => {
    show({ serviceMode: true });
    await press();
    await answerQuestion(QUESTION, "Close");
    await answerQuestion("Service mode", "Change");

    await waitFor(() =>
      expect(revokeShareLink.mock.calls).toEqual([
        [
          { id: LINK_ID },
          { serviceModeConfirmed: true, organizationId: ORGANIZATION_ID },
        ],
      ]),
    );
  });
});
