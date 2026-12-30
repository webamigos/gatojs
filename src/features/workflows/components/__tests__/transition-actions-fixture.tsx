import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentType, ReactNode } from "react";
import { vi } from "vitest";
import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { TestIntlProvider } from "@/test/intl";
import type { OperationResult } from "@/shared/types/common";
import type { StatusTransition } from "../../contracts/transition.schemas";
import type { TransitionView } from "../../contracts/status-view.types";
import {
  TransitionActions,
  type TransitionFormProps,
} from "../transition-actions";
import { workflowMessages, type WorkflowLocale } from "./workflow-messages";

export const RECORD_ID = "01a27925-0900-7000-8000-000000000001";
export const ORGANIZATION_ID = "01a27925-0900-7000-8000-00000000000a";

export const APPROVE: TransitionView = {
  name: "approve",
  to: "approved",
  label: "Approve",
  reason: null,
  destructive: false,
};

export const CANCEL: TransitionView = {
  name: "cancel",
  to: "cancelled",
  label: "Cancel request",
  reason: "required",
  destructive: true,
};

export const RETURN: TransitionView = {
  name: "return",
  to: "draft",
  label: "Return to author",
  reason: "optional",
  destructive: false,
};

export const DISCARD: TransitionView = {
  name: "discard",
  to: "cancelled",
  label: "Discard",
  reason: null,
  destructive: true,
};

type Action = (
  input: unknown,
  confirmation?: unknown,
) => Promise<OperationResult<StatusTransition>>;

export const SUCCESS: OperationResult<StatusTransition> = {
  success: true,
  data: {
    workflow: "requests.sample",
    recordId: RECORD_ID,
    statusChangeId: "01a27925-0900-7000-8000-0000000000c1",
    transition: "approve",
    from: "submitted",
    to: "approved",
  },
};

export function renderActions({
  locale = "en",
  serviceMode = false,
  transitions = [APPROVE, CANCEL, RETURN, DISCARD],
  status = "submitted",
  listens = true,
  recordLabel,
  summary,
  forms,
  timezone = "UTC",
}: {
  locale?: WorkflowLocale;
  serviceMode?: boolean;
  transitions?: TransitionView[];
  status?: string;
  listens?: boolean;
  recordLabel?: string;
  summary?: ReactNode;
  forms?: Record<string, ComponentType<TransitionFormProps>>;
  timezone?: string;
} = {}) {
  const action = vi.fn<Action>(async () => SUCCESS);
  const onChanged = vi.fn();
  const page = (
    shownStatus: string,
    shownRecord = RECORD_ID,
    shownTransitions = transitions,
    shownSummary = summary,
  ) => (
    <TestIntlProvider locale={locale} messages={workflowMessages[locale]}>
      <TimezoneProvider timezone={timezone}>
        <ServiceModeProvider
          active={serviceMode}
          organizationId={ORGANIZATION_ID}
          organizationName="Acme"
        >
          <TransitionActions
            action={action}
            recordId={shownRecord}
            recordLabel={recordLabel}
            status={shownStatus}
            transitions={shownTransitions}
            summary={shownSummary}
            forms={forms}
            onChanged={listens ? onChanged : undefined}
          />
        </ServiceModeProvider>
      </TimezoneProvider>
    </TestIntlProvider>
  );
  const { container, rerender } = render(page(status));
  return {
    action,
    onChanged,
    container,
    showStatus: (next: string) => rerender(page(next)),
    showNoTransitions: () => rerender(page(status, RECORD_ID, [])),
    showTransitions: (next: TransitionView[]) =>
      rerender(page(status, RECORD_ID, next)),
    showChanged: (next: TransitionView[], nextSummary: ReactNode) =>
      rerender(page(status, RECORD_ID, next, nextSummary)),
    showRecord: (next: string) => rerender(page(status, next)),
    user: userEvent.setup(),
  };
}

export function refusal(
  code: string | undefined,
  error: string,
): OperationResult<StatusTransition> {
  return { success: false, code, error };
}

export function isOff(element: HTMLElement): boolean {
  return element.matches(":disabled, [aria-disabled='true']");
}

type User = ReturnType<typeof userEvent.setup>;

export function menuButton(name = "Change status"): HTMLElement {
  return screen.getByRole("button", { name });
}

export async function choose(
  user: User,
  label: string,
  menu = "Change status",
): Promise<void> {
  await user.click(menuButton(menu));
  await user.click(await screen.findByRole("menuitem", { name: label }));
}

export async function openDialog(user: User, label: string) {
  await choose(user, label);
  return within(await screen.findByRole("dialog", { name: label }));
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
