import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { AccessContext } from "@/shared/lib/auth/permissions";
import { TestIntlProvider } from "@/test/intl";
import {
  defineComponentOverride,
  type ComponentOverride,
  type WrapperProps,
} from "@/shared/lib/modules/component-overrides";

const { overrides } = vi.hoisted(() => ({
  overrides: new Map<string, unknown>(),
}));

vi.mock("@/modules.client.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules.client.generated")>()),
  clientComponentOverrides: overrides,
}));

import { componentHandles } from "../components";
import {
  InvoicesSummaryCard,
  type InvoicesSummaryCardProps,
} from "../components/invoices-summary-card";
import en from "../i18n/en.json";

const MEMBER: AccessContext = {
  userRole: "user",
  orgRole: "member",
  multiOrg: false,
};

function Replacement({ total }: InvoicesSummaryCardProps) {
  return <p>{`Replaced ${total}`}</p>;
}

function Wrapper({ Base, total }: WrapperProps<InvoicesSummaryCardProps>) {
  return (
    <section>
      <span>Wrapped</span> <Base total={total} />
    </section>
  );
}

function register(override: ComponentOverride): void {
  overrides.set("invoices.summary-card", {
    ...override,
    source: "src/gato.components.ts",
  });
}

function renderCard(total: number): HTMLElement {
  return render(
    <TestIntlProvider locale="en" messages={{ invoices: en }}>
      <InvoicesSummaryCard total={total} viewer={MEMBER} />
    </TestIntlProvider>,
  ).container;
}

afterEach(() => {
  overrides.clear();
});

describe("invoices.summary-card", () => {
  it("is declared as a component handle", () => {
    expect(componentHandles).toEqual([{ id: "invoices.summary-card" }]);
  });

  it("shows the number of invoices", () => {
    expect(renderCard(7)).toHaveTextContent(/^7 invoices$/);
  });

  it("passes the total to a replacement", async () => {
    register(
      defineComponentOverride("invoices.summary-card", {
        replace: () => Promise.resolve({ default: Replacement }),
      }),
    );

    const container = renderCard(7);

    await screen.findByText("Replaced 7");
    expect(container).toHaveTextContent(/^Replaced 7$/);
  });

  it("passes the total to a wrapper and to the card inside it", async () => {
    register(
      defineComponentOverride("invoices.summary-card", {
        wrap: () => Promise.resolve({ default: Wrapper }),
      }),
    );

    const container = renderCard(7);

    await screen.findByText("7 invoices");
    expect(container).toHaveTextContent(/^Wrapped 7 invoices$/);
  });
});
