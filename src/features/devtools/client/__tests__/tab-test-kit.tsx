import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { TestIntlProvider } from "@/test/intl";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { LIVE_VIEW, type ConsoleView } from "../../contracts/console-view";
import { ConsoleViewContext } from "../console-view-context";
import { devtoolsEntryStore } from "../entry-store-instance";
import en from "../messages/en.json";
import pl from "../messages/pl.json";

const MESSAGES = { en, pl };

export function resetStore() {
  devtoolsEntryStore.reset("test-epoch");
  devtoolsEntryStore.clear();
}

export function seed(...entries: DevtoolsEntry[]) {
  devtoolsEntryStore.append(entries);
}

export function entry(
  seq: number,
  kind: string,
  data: unknown,
  overrides: Partial<DevtoolsEntry> = {},
): DevtoolsEntry {
  return {
    seq,
    at: `2026-12-10T10:00:${String(seq).padStart(2, "0")}.000Z`,
    session: "s1",
    requestId: null,
    page: null,
    kind,
    module: null,
    durationMs: null,
    data,
    ...overrides,
  };
}

export function renderTab(
  tab: ReactElement,
  options: { locale?: "en" | "pl"; view?: ConsoleView } = {},
) {
  const locale = options.locale ?? "en";
  return render(
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <ConsoleViewContext.Provider value={options.view ?? LIVE_VIEW}>
        {tab}
      </ConsoleViewContext.Provider>
    </TestIntlProvider>,
  );
}

export function byTextContent(text: string) {
  return (_content: string, element: Element | null) =>
    element !== null &&
    element.textContent === text &&
    Array.from(element.children).every((child) => child.textContent !== text);
}
