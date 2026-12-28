import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { expect, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import type { ArchivedRecord } from "@/shared/lib/archive/archive.schemas";
import type { OperationResult } from "@/shared/types/common";
import { TestIntlProvider } from "@/test/intl";
import { ArchiveButton } from "../archive-button";
import { RestoreButton } from "../restore-button";

export const RECORD_ID = "01a27925-0900-7000-8000-000000000001";
export const OTHER_RECORD_ID = "01a27925-0900-7000-8000-000000000002";
export const ORGANIZATION_ID = "01a27925-0900-7000-8000-00000000000a";

export const QUESTION = "Archive this record?";
export const WARNING =
  "The record disappears from the lists. You can restore it later.";

export type Locale = "en" | "pl";
export type Answer = OperationResult<ArchivedRecord>;
export type User = ReturnType<typeof userEvent.setup>;

type Action = (input: unknown, confirmation?: unknown) => Promise<Answer>;

export const SUCCESS: Answer = {
  success: true,
  data: { recordId: RECORD_ID },
};

export const ALREADY_ARCHIVED: Answer = {
  success: false,
  code: "core.already-archived",
  error: "This record is already archived",
};

export const NOT_ARCHIVED: Answer = {
  success: false,
  code: "core.not-archived",
  error: "This record is not archived",
};

export const archiveMessages = { en: coreEn, pl: corePl };

export function inApp(
  content: ReactNode,
  {
    locale = "en",
    serviceMode = false,
  }: { locale?: Locale; serviceMode?: boolean } = {},
) {
  return (
    <TestIntlProvider locale={locale} messages={archiveMessages[locale]}>
      <ServiceModeProvider
        active={serviceMode}
        organizationId={ORGANIZATION_ID}
        organizationName="Acme"
      >
        {content}
      </ServiceModeProvider>
    </TestIntlProvider>
  );
}

interface ButtonOptions {
  locale?: Locale;
  serviceMode?: boolean;
  recordLabel?: string;
  listens?: boolean;
}

export function renderArchive({
  description,
  reason,
  recordLabel,
  listens = true,
  ...app
}: ButtonOptions & {
  description?: string;
  reason?: "required" | "optional";
} = {}) {
  const action = vi.fn<Action>(async () => SUCCESS);
  const onChanged = vi.fn();
  const page = (recordId: string) =>
    inApp(
      <ArchiveButton
        action={action}
        recordId={recordId}
        recordLabel={recordLabel}
        description={description}
        reason={reason}
        onChanged={listens ? onChanged : undefined}
      />,
      app,
    );
  const { rerender } = render(page(RECORD_ID));
  return {
    action,
    onChanged,
    showRecord: (recordId: string) => rerender(page(recordId)),
    user: userEvent.setup(),
  };
}

export function renderRestore({
  recordLabel,
  listens = true,
  ...app
}: ButtonOptions = {}) {
  const action = vi.fn<Action>(async () => SUCCESS);
  const onChanged = vi.fn();
  render(
    inApp(
      <RestoreButton
        action={action}
        recordId={RECORD_ID}
        recordLabel={recordLabel}
        onChanged={listens ? onChanged : undefined}
      />,
      app,
    ),
  );
  return { action, onChanged, user: userEvent.setup() };
}

export function button(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

export function isOff(element: HTMLElement): boolean {
  return element.matches(":disabled, [aria-disabled='true']");
}

export async function openQuestion(user: User) {
  await user.click(button("Archive"));
  return within(await screen.findByRole("alertdialog", { name: QUESTION }));
}

export async function openReasonDialog(user: User) {
  await user.click(button("Archive"));
  return within(await screen.findByRole("dialog", { name: QUESTION }));
}

export function reasonField(): HTMLElement {
  return screen.getByRole("textbox", { name: /^Reason/ });
}

export async function untilNoDialog(): Promise<void> {
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
}

export async function answerServiceMode(
  user: User,
  answer: "Change" | "Cancel",
): Promise<void> {
  const dialog = await screen.findByRole("alertdialog", {
    name: "Service mode",
  });
  await user.click(within(dialog).getByRole("button", { name: answer }));
}

export function answerLater(action: {
  mockReturnValueOnce: (answer: Promise<Answer>) => unknown;
}) {
  const { promise, resolve, reject } = Promise.withResolvers<Answer>();
  action.mockReturnValueOnce(promise);
  return {
    answer: (result: Answer) => act(async () => resolve(result)),
    fail: () => act(async () => reject(new TypeError("Failed to fetch"))),
  };
}

export async function afterAWhile(): Promise<void> {
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
}
