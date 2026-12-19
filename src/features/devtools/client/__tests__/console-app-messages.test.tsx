import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { TestIntlProvider } from "@/test/intl";
import { DevConsole, DevConsolePopout } from "..";
import { devtoolsEntryStore } from "../entry-store-instance";
import { installConsoleEnvironment, seedSettings } from "./console-test-kit";

const guardMocks = vi.hoisted(() => ({ devtoolsGuardState: vi.fn() }));

vi.mock("../../services/guard-state", () => ({
  devtoolsGuardState: guardMocks.devtoolsGuardState,
}));

class FakeEventSource {
  constructor(public url: string) {}
  addEventListener() {}
  close() {}
}

class FakeBroadcastChannel {
  constructor(public name: string) {}
  addEventListener() {}
  removeEventListener() {}
  postMessage() {}
  close() {}
}

const APP_MESSAGES = {
  serviceMode: {
    banner: "Service mode: {name}",
    "dialog-title": "Service mode",
    "dialog-description":
      "You are changing data of organization {name} in service mode.",
    "dialog-cancel": "Cancel",
    "dialog-confirm": "Change",
  },
};

const missingMessageErrors = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls
    .map((call: unknown[]) => call.map(String).join(" "))
    .filter((text: string) => text.includes("MISSING_MESSAGE"));

const inApp = (node: ReactNode, serviceMode: boolean) =>
  render(
    <TestIntlProvider locale="en" messages={APP_MESSAGES}>
      <ServiceModeProvider
        active={serviceMode}
        organizationId="org-acme"
        organizationName="Acme"
      >
        {node}
      </ServiceModeProvider>
    </TestIntlProvider>,
  );

installConsoleEnvironment();

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}", { status: 200 })),
  );
  devtoolsEntryStore.reset("e1");
  devtoolsEntryStore.clear();
  guardMocks.devtoolsGuardState.mockResolvedValue({
    success: true,
    data: {
      suspended: false,
      banExpires: null,
      sessionGate: { authoritative: true, path: "/admin/users" },
      activeAdmins: 2,
      isLastActiveAdmin: false,
    },
  });
  seedSettings({ open: true, activeTab: "context" });
  consoleError = vi.spyOn(console, "error");
});

afterEach(() => {
  cleanup();
  removeDevtoolsSink();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  guardMocks.devtoolsGuardState.mockReset();
});

describe("docked dev console with app messages", () => {
  it("renders the context tab without a missing serviceMode message", async () => {
    inApp(
      <DevConsole targetEnv="local" locale="en" appMessages={APP_MESSAGES} />,
      false,
    );

    expect(await screen.findByText("Active admins")).toBeTruthy();
    expect(screen.queryByText("This tab failed to render")).toBeNull();
    expect(missingMessageErrors(consoleError)).toEqual([]);
  });

  it("shows the service mode dialog with the app's serviceMode texts inside the console", async () => {
    inApp(
      <DevConsole targetEnv="local" locale="en" appMessages={APP_MESSAGES} />,
      true,
    );

    expect(await screen.findByText("Service mode")).toBeTruthy();
    expect(
      screen.getByText(
        "You are changing data of organization Acme in service mode.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Change" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(missingMessageErrors(consoleError)).toEqual([]);
  });
});

describe("popped-out dev console with app messages", () => {
  it("renders the context tab without a missing serviceMode message", async () => {
    inApp(
      <DevConsolePopout
        targetEnv="local"
        locale="en"
        appMessages={APP_MESSAGES}
      />,
      false,
    );

    expect(await screen.findByText("Active admins")).toBeTruthy();
    expect(screen.queryByText("This tab failed to render")).toBeNull();
    expect(missingMessageErrors(consoleError)).toEqual([]);
  });

  it("shows the service mode dialog with the app's serviceMode texts", async () => {
    inApp(
      <DevConsolePopout
        targetEnv="local"
        locale="en"
        appMessages={APP_MESSAGES}
      />,
      true,
    );

    expect(await screen.findByText("Service mode")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Change" })).toBeTruthy();
    expect(missingMessageErrors(consoleError)).toEqual([]);
  });
});
