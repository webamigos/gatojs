import type { ComponentProps } from "react";
import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import coreMessages from "@/app/messages/en.json";
import { TestIntlProvider } from "@/test/intl";
import apiKeysMessages from "../../i18n/en.json";

const { navigate } = vi.hoisted(() => ({
  navigate: vi.fn<(href: string) => void>(),
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: navigate, replace: navigate, refresh: vi.fn() }),
  usePathname: () => "/api-keys/0190a000-0000-7000-8000-0000000000c1",
  Link: ({ href, children, ...props }: ComponentProps<"a">) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
// WHY: the select library reports null for a cleared choice, but its own options here cannot clear it.
vi.mock("@/components/ui/select", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  Select: ({
    onValueChange,
  }: {
    onValueChange: (value: string | null) => void;
  }) => <button onClick={() => onValueChange(null)}>Clear the choice</button>,
}));

import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { ApiKeyActivity } from "../api-key-activity";

it("a cleared choice of outcome opens the page with all outcomes", async () => {
  const user = userEvent.setup();
  render(
    <TestIntlProvider
      locale="en"
      messages={{ ...coreMessages, "api-keys": apiKeysMessages }}
    >
      <TimezoneProvider timezone="UTC">
        <ApiKeyActivity
          name="CRM"
          calls={{ items: [], nextCursor: null }}
          outcome="denied"
          limit={300}
          retentionDays={30}
          loadOlder={vi.fn()}
        />
      </TimezoneProvider>
    </TestIntlProvider>,
  );

  await user.click(screen.getByRole("button", { name: "Clear the choice" }));

  expect(navigate.mock.calls).toEqual([
    ["/api-keys/0190a000-0000-7000-8000-0000000000c1"],
  ]);
});
