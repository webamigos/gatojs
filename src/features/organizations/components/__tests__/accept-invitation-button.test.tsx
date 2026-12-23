import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const { mockCommand, mockPush } = vi.hoisted(() => ({
  mockCommand: vi.fn(),
  mockPush: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: mockPush, refresh: vi.fn() }),
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock(
  "@/features/organizations/services/commands/accept-invitation-command",
  () => ({ acceptInvitationCommand: mockCommand }),
);

import { AcceptInvitationButton } from "../accept-invitation-button";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const SUCCESS = { success: true, data: { organizationId: "org-1" } };
const FAILURE = {
  success: false,
  code: "organizations.accept-failed",
  error: "Nie udało się przyjąć zaproszenia",
};
const FAILURE_EN = {
  success: false,
  code: "organizations.invitation-invalid",
  error: "Invalid invitation",
};

describe("AcceptInvitationButton", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders one enabled button with the accept label and no alert", () => {
    render(<AcceptInvitationButton invitationId="inv-1" />);

    const button = screen.getByRole("button");
    expect(button).toBeEnabled();
    expect(button).toHaveTextContent(/accept-submit/);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(mockCommand).not.toHaveBeenCalled();
  });

  it("calls the command once with the invitation id and navigates to /dashboard once", async () => {
    mockCommand.mockResolvedValue(SUCCESS);
    const user = userEvent.setup();
    render(<AcceptInvitationButton invitationId="inv-1" />);

    await user.click(screen.getByRole("button"));

    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    expect(mockPush).toHaveBeenCalledWith("/dashboard");
    expect(mockCommand).toHaveBeenCalledTimes(1);
    expect(mockCommand).toHaveBeenCalledWith({ invitationId: "inv-1" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("passes the invitation id it was given", async () => {
    mockCommand.mockResolvedValue(SUCCESS);
    const user = userEvent.setup();
    render(<AcceptInvitationButton invitationId="inv-77" />);

    await user.click(screen.getByRole("button"));

    await waitFor(() => expect(mockCommand).toHaveBeenCalledTimes(1));
    expect(mockCommand).toHaveBeenCalledWith({ invitationId: "inv-77" });
  });

  it("passes a link value to the command unchanged", async () => {
    mockCommand.mockResolvedValue(SUCCESS);
    const user = userEvent.setup();
    render(
      <AcceptInvitationButton invitationId="11111111-1111-4111-8111-111111111111_kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk" />,
    );

    await user.click(screen.getByRole("button"));

    await waitFor(() => expect(mockCommand).toHaveBeenCalledTimes(1));
    expect(mockCommand).toHaveBeenCalledWith({
      invitationId:
        "11111111-1111-4111-8111-111111111111_kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk",
    });
  });

  it("is disabled while the command is pending and ignores further clicks", async () => {
    const pending = deferred<typeof SUCCESS>();
    mockCommand.mockReturnValue(pending.promise);
    const user = userEvent.setup();
    render(<AcceptInvitationButton invitationId="inv-1" />);

    await user.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByRole("button")).toBeDisabled());
    await user.click(screen.getByRole("button"));
    await user.dblClick(screen.getByRole("button"));

    expect(mockCommand).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();

    await act(async () => {
      pending.resolve(SUCCESS);
    });
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    expect(mockCommand).toHaveBeenCalledTimes(1);
  });

  it("shows the error text with role alert and does not navigate after a failure", async () => {
    mockCommand.mockResolvedValue(FAILURE);
    const user = userEvent.setup();
    render(<AcceptInvitationButton invitationId="inv-1" />);

    await user.click(screen.getByRole("button"));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Nie udało się przyjąć zaproszenia");
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("is enabled again after a failure and a retry calls the command again", async () => {
    mockCommand.mockResolvedValueOnce(FAILURE).mockResolvedValueOnce(SUCCESS);
    const user = userEvent.setup();
    render(<AcceptInvitationButton invitationId="inv-1" />);

    await user.click(screen.getByRole("button"));
    await screen.findByRole("alert");
    await waitFor(() => expect(screen.getByRole("button")).toBeEnabled());
    await user.click(screen.getByRole("button"));

    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    expect(mockCommand).toHaveBeenCalledTimes(2);
    expect(mockPush).toHaveBeenCalledWith("/dashboard");
  });

  it("shows a different error text exactly as returned", async () => {
    mockCommand.mockResolvedValue({
      success: false,
      error: "Zaloguj się, aby przyjąć zaproszenie",
    });
    const user = userEvent.setup();
    render(<AcceptInvitationButton invitationId="inv-1" />);

    await user.click(screen.getByRole("button"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Zaloguj się, aby przyjąć zaproszenie",
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("hides the previous error while the retry is pending and keeps it hidden after a successful retry", async () => {
    const retry = deferred<typeof SUCCESS>();
    mockCommand
      .mockResolvedValueOnce(FAILURE)
      .mockReturnValueOnce(retry.promise);
    const user = userEvent.setup();
    render(<AcceptInvitationButton invitationId="inv-1" />);

    await user.click(screen.getByRole("button"));
    await screen.findByRole("alert");
    await waitFor(() => expect(screen.getByRole("button")).toBeEnabled());
    await user.click(screen.getByRole("button"));

    await waitFor(() => expect(screen.getByRole("button")).toBeDisabled());
    expect(screen.queryByRole("alert")).toBeNull();

    await act(async () => {
      retry.resolve(SUCCESS);
    });
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the submitting label while pending and the submit label otherwise", async () => {
    const pending = deferred<typeof SUCCESS>();
    mockCommand.mockReturnValue(pending.promise);
    const user = userEvent.setup();
    render(<AcceptInvitationButton invitationId="inv-1" />);

    expect(screen.getByRole("button").textContent?.trim()).toBe(
      "accept-submit",
    );

    await user.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByRole("button")).toBeDisabled());
    expect(screen.getByRole("button").textContent?.trim()).toBe(
      "accept-submitting",
    );

    await act(async () => {
      pending.resolve(FAILURE as unknown as typeof SUCCESS);
    });
    await waitFor(() => expect(screen.getByRole("button")).toBeEnabled());
    expect(screen.getByRole("button").textContent?.trim()).toBe(
      "accept-submit",
    );
  });

  it("shows the fallback error, does not navigate and re-enables the button when the command call rejects", async () => {
    mockCommand.mockRejectedValueOnce(new Error("network down"));
    const user = userEvent.setup();
    render(<AcceptInvitationButton invitationId="inv-1" />);

    await user.click(screen.getByRole("button"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent?.trim()).toBe("accept-failed");
    expect(mockPush).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("button")).toBeEnabled());
  });

  it("clears the fallback alert and navigates once after a successful retry following a rejected call", async () => {
    mockCommand
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce(SUCCESS);
    const user = userEvent.setup();
    render(<AcceptInvitationButton invitationId="inv-1" />);

    await user.click(screen.getByRole("button"));
    await screen.findByRole("alert");
    await waitFor(() => expect(screen.getByRole("button")).toBeEnabled());
    await user.click(screen.getByRole("button"));

    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    expect(mockPush).toHaveBeenCalledWith("/dashboard");
    expect(mockCommand).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the English translated error of the result and never the code", async () => {
    mockCommand.mockResolvedValue(FAILURE_EN);
    const user = userEvent.setup();
    render(<AcceptInvitationButton invitationId="inv-1" />);

    await user.click(screen.getByRole("button"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent?.trim()).toBe("Invalid invitation");
    expect(alert.textContent).not.toContain("organizations.");
  });

  it("falls back to the accept-failed text only when the result has no error", async () => {
    mockCommand.mockResolvedValue({
      success: false,
      code: "organizations.accept-failed",
    });
    const user = userEvent.setup();
    render(<AcceptInvitationButton invitationId="inv-1" />);

    await user.click(screen.getByRole("button"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent?.trim()).toBe("accept-failed");
  });
});
