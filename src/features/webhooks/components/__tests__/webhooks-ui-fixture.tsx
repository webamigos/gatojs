import type { ComponentProps, ReactNode } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { expect, vi, type Mock } from "vitest";
import coreMessages from "@/app/messages/en.json";
import polishCoreMessages from "@/app/messages/pl.json";
import usersMessages from "@/features/users/i18n/en.json";
import polishUsersMessages from "@/features/users/i18n/pl.json";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { TestIntlProvider } from "@/test/intl";
import type {
  WebhookAttemptRow,
  WebhookDeliveryDetails,
  WebhookDeliveryPage,
  WebhookDeliveryRow,
  WebhookEndpointRow,
} from "../../contracts/webhook.types";
import webhooksMessages from "../../i18n/en.json";
import polishWebhooksMessages from "../../i18n/pl.json";

const MESSAGES = {
  en: { ...coreMessages, users: usersMessages, webhooks: webhooksMessages },
  pl: {
    ...polishCoreMessages,
    users: polishUsersMessages,
    webhooks: polishWebhooksMessages,
  },
};

interface WebhooksAppOptions {
  serviceMode?: boolean;
  timezone?: string;
  locale?: keyof typeof MESSAGES;
}

export const ENDPOINT_ID = "0190a000-0000-7000-8000-00000000e001";
export const DELIVERY_ID = "0190a000-0000-7000-8000-00000000d001";
export const OTHER_DELIVERY_ID = "0190a000-0000-7000-8000-00000000d002";
export const ORGANIZATION_ID = "0190a000-0000-7000-8000-00000000a001";
export const SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
export const IMPERSONATION_HINT = "Not available while you act as another user";
export const ADD_BLOCKED_HINT =
  "You can't add an endpoint while you act as another user.";
export const ROTATE_BLOCKED_HINT =
  "You can't rotate the secret while you act as another user.";

export const refresh = vi.fn();
export const push = vi.fn();
export const replace = vi.fn();
export const toastSuccess = vi.fn();
export const toastError = vi.fn();
export const loadOlder =
  vi.fn<(cursor: string) => Promise<WebhookDeliveryPage>>();
export const loadDelivery =
  vi.fn<(deliveryId: string) => Promise<WebhookDeliveryDetails | null>>();

export const endpointCommands = {
  createWebhookEndpoint: vi.fn(),
  updateWebhookEndpoint: vi.fn(),
  setWebhookEndpointEnabled: vi.fn(),
  rotateWebhookSecret: vi.fn(),
  deleteWebhookEndpoint: vi.fn(),
};

export const deliveryCommands = {
  resendWebhookDelivery: vi.fn(),
  sendWebhookTest: vi.fn(),
};

export const routing = {
  useRouter: () => ({ refresh, push, replace }),
  usePathname: () => "/webhooks",
  Link: ({ href, children, ...props }: ComponentProps<"a">) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
};

export const sonner = { toast: { success: toastSuccess, error: toastError } };

export function resetWebhooksUi(): void {
  for (const mock of [
    refresh,
    push,
    replace,
    toastSuccess,
    toastError,
    loadOlder,
    loadDelivery,
  ]) {
    mock.mockReset();
  }
  endpointCommands.createWebhookEndpoint
    .mockReset()
    .mockResolvedValue({ success: true, data: { id: "new", secret: SECRET } });
  endpointCommands.updateWebhookEndpoint
    .mockReset()
    .mockResolvedValue({ success: true });
  endpointCommands.setWebhookEndpointEnabled
    .mockReset()
    .mockResolvedValue({ success: true });
  endpointCommands.rotateWebhookSecret
    .mockReset()
    .mockResolvedValue({ success: true, data: { secret: SECRET } });
  endpointCommands.deleteWebhookEndpoint
    .mockReset()
    .mockResolvedValue({ success: true });
  deliveryCommands.resendWebhookDelivery
    .mockReset()
    .mockResolvedValue({ success: true, data: { deliveryId: "again" } });
  deliveryCommands.sendWebhookTest
    .mockReset()
    .mockResolvedValue({ success: true, data: { deliveryId: "test" } });
}

export function holdAnswer(command: Mock) {
  const answer = Promise.withResolvers<unknown>();
  command.mockReturnValue(answer.promise);
  return answer;
}

export const byEscape = (user: UserEvent) => user.keyboard("{Escape}");
export const byClickOutside = (user: UserEvent) => user.click(document.body);
export const byButton = (name: string) => (user: UserEvent) =>
  user.click(screen.getByRole("button", { name }));

export const EVENTS = [
  {
    name: "uploads.deleted",
    module: "uploads",
    description: "A file was deleted from the organization and its storage",
  },
  {
    name: "users.invitation-canceled",
    module: "users",
    description: "An invitation was canceled before it was accepted",
  },
  {
    name: "users.invited",
    module: "users",
    description: "A user was invited to the organization by email",
  },
];

export function endpointRow(
  overrides: Partial<WebhookEndpointRow> = {},
): WebhookEndpointRow {
  return {
    id: ENDPOINT_ID,
    url: "https://hooks.example.com/in",
    description: "ERP",
    events: ["uploads.deleted", "users.invited"],
    enabled: true,
    disabledReason: null,
    lastSuccessAt: null,
    createdAt: new Date("2026-12-18T10:00:00.000Z"),
    ...overrides,
  };
}

export function deliveryRow(
  overrides: Partial<WebhookDeliveryRow> = {},
): WebhookDeliveryRow {
  return {
    id: DELIVERY_ID,
    type: "uploads.deleted",
    status: "failed",
    attempts: 10,
    lastStatusCode: 503,
    lastError: "http-status",
    createdAt: new Date("2026-12-19T10:00:00.000Z"),
    ...overrides,
  };
}

export function attemptRow(
  overrides: Partial<WebhookAttemptRow> = {},
): WebhookAttemptRow {
  return {
    number: 1,
    startedAt: new Date("2026-12-19T10:00:05.000Z"),
    durationMs: 123,
    statusCode: 503,
    error: "http-status",
    responseSnippet: null,
    ...overrides,
  };
}

export function deliveryPage(
  items: WebhookDeliveryRow[] = [],
  nextCursor: string | null = null,
): WebhookDeliveryPage {
  return { items, nextCursor };
}

export function inWebhooksApp(
  children: ReactNode,
  options: WebhooksAppOptions = {},
) {
  const locale = options.locale ?? "en";
  return (
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <TimezoneProvider timezone={options.timezone ?? "UTC"}>
        <ServiceModeProvider
          active={options.serviceMode ?? false}
          organizationId={ORGANIZATION_ID}
          organizationName="Acme"
        >
          {children}
        </ServiceModeProvider>
      </TimezoneProvider>
    </TestIntlProvider>
  );
}

export function renderInWebhooksApp(
  children: ReactNode,
  options?: WebhooksAppOptions,
) {
  return render(inWebhooksApp(children, options));
}

export function expectUsable(button: HTMLElement): void {
  expect(button).toBeEnabled();
  expect(button).not.toHaveAttribute("aria-disabled", "true");
}

export function expectUnavailable(button: HTMLElement): void {
  expect(button.matches(':disabled, [aria-disabled="true"]')).toBe(true);
}

// WHY: jsdom keeps the focus on a natively disabled button, browsers drop it.
export function expectBusyWithFocus(button: HTMLElement): void {
  expect(button).toHaveAttribute("aria-disabled", "true");
  expect(button).not.toHaveAttribute("disabled");
  expect(button).toHaveFocus();
}

export function expectNoNavigation(): void {
  expect(push).not.toHaveBeenCalled();
  expect(replace).not.toHaveBeenCalled();
}

// WHY: the spinner is hidden from assistive technology, so no accessible query finds it.
export function buttonsWithSpinner(scope: HTMLElement = document.body) {
  return within(scope)
    .getAllByRole("button")
    .filter((button) => button.querySelector(".animate-spin") !== null)
    .map((button) => button.textContent);
}

export function valueOf(scope: HTMLElement, label: string): string | null {
  const term = within(scope)
    .getAllByRole("term")
    .find((candidate) => candidate.textContent === label);
  if (!(term?.nextElementSibling instanceof HTMLElement)) {
    throw new Error(`no value labeled ${label}`);
  }
  return term.nextElementSibling.textContent;
}

export function rowOf(text: string): HTMLElement {
  const row = screen.getByText(text).closest("tr");
  if (row === null) {
    throw new Error(`no table row with ${text}`);
  }
  return row;
}

export async function findServiceModeDialog() {
  const heading = await screen.findByText("Service mode");
  const dialog = heading.closest('[role="alertdialog"]');
  if (!(dialog instanceof HTMLElement)) {
    throw new Error("the service mode text is outside a dialog");
  }
  return within(dialog);
}

export async function expectServiceModeDialogClosed(): Promise<void> {
  await waitFor(() =>
    expect(screen.queryByText("Service mode")).not.toBeInTheDocument(),
  );
}
