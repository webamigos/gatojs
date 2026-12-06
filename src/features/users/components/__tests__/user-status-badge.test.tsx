import { beforeAll, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import type { UserAccountListItem } from "../../contracts/user-account.types";
import {
  ACTIVE_USER,
  suspensionMessages,
  type SuspensionLocale,
} from "./suspension-messages";
import { UserStatusBadge } from "../user-status-badge";

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

function renderBadge(
  locale: SuspensionLocale,
  row: UserAccountListItem,
  timeZone = "Europe/Warsaw",
) {
  return render(
    <TestIntlProvider locale={locale} messages={suspensionMessages[locale]}>
      <UserStatusBadge row={row} timeZone={timeZone} />
    </TestIntlProvider>,
  );
}

const SUSPENDED_FOREVER: UserAccountListItem = {
  ...ACTIVE_USER,
  suspended: true,
  banReason: "spam",
  banExpires: null,
};

describe("UserStatusBadge", () => {
  it("shows Active in en and Aktywne in pl with no tooltip trigger content", async () => {
    const user = userEvent.setup();
    renderBadge("en", ACTIVE_USER);
    expect(screen.getByText("Active")).toBeInTheDocument();
    await user.hover(screen.getByText("Active"));
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(screen.queryByText(/Reason:/)).toBeNull();
    renderBadge("pl", ACTIVE_USER);
    expect(screen.getByText("Aktywne")).toBeInTheDocument();
  });

  it("shows Suspended with an until-restored tooltip and the reason in en", async () => {
    const user = userEvent.setup();
    renderBadge("en", SUSPENDED_FOREVER);
    await user.hover(screen.getByText("Suspended"));
    expect(
      await screen.findByText("Suspended until restored"),
    ).toBeInTheDocument();
    expect(screen.getByText("Reason: spam")).toBeInTheDocument();
  });

  it("shows Zawieszone with a Polish tooltip and the reason in pl", async () => {
    const user = userEvent.setup();
    renderBadge("pl", SUSPENDED_FOREVER);
    await user.hover(screen.getByText("Zawieszone"));
    expect(
      await screen.findByText("Zawieszone do odwołania"),
    ).toBeInTheDocument();
    expect(screen.getByText("Powód: spam")).toBeInTheDocument();
  });

  it("shows the expiry in the organization timezone for a timed suspension", async () => {
    const user = userEvent.setup();
    renderBadge("en", {
      ...SUSPENDED_FOREVER,
      banExpires: new Date("2026-12-11T10:00:00.000Z"),
    });
    await user.hover(screen.getByText("Suspended"));
    const tooltip = await screen.findByText(/^Suspended until /);
    expect(tooltip).toHaveTextContent("Suspended until 12/11/26, 11:00 AM");
    expect(screen.queryByText("Suspended until restored")).toBeNull();
  });

  it("renders the expiry in pl with the Polish prefix", async () => {
    const user = userEvent.setup();
    renderBadge("pl", {
      ...SUSPENDED_FOREVER,
      banExpires: new Date("2026-12-11T10:00:00.000Z"),
    });
    await user.hover(screen.getByText("Zawieszone"));
    const tooltip = await screen.findByText(/^Zawieszone do /);
    expect(tooltip).toHaveTextContent("Zawieszone do 11.12.2026, 11:00");
  });
});
