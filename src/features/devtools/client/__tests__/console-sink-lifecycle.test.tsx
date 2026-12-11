import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { devtoolsProbe, removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { DevConsole } from "../dev-console";
import { devtoolsEntryStore } from "../entry-store-instance";
import { installConsoleEnvironment } from "./console-test-kit";

installConsoleEnvironment();

beforeEach(() => {
  removeDevtoolsSink();
  devtoolsEntryStore.reset("t1");
  devtoolsEntryStore.clear();
});

describe("console probe sink lifecycle", () => {
  it("is inactive before the console mounts", () => {
    expect(devtoolsProbe.isActive()).toBe(false);
  });

  it("is active while the console is mounted and inactive after unmount", () => {
    const { unmount } = render(<DevConsole targetEnv="local" locale="en" />);

    expect(devtoolsProbe.isActive()).toBe(true);

    unmount();
    expect(devtoolsProbe.isActive()).toBe(false);
  });

  it("feeds browser records into the shared entry store while mounted", () => {
    const { unmount } = render(<DevConsole targetEnv="local" locale="en" />);

    devtoolsProbe.record("slot", () => ({ slot: "a", token: "t-1" }));

    const [recorded] = devtoolsEntryStore.snapshot().entries;
    expect(recorded.kind).toBe("slot");
    expect(recorded.seq).toBeLessThan(0);
    expect(recorded.data).toEqual({ slot: "a", token: "[REDACTED]" });
    unmount();
  });

  it("stops recording after unmount", () => {
    const { unmount } = render(<DevConsole targetEnv="local" locale="en" />);
    unmount();

    devtoolsProbe.record("slot", () => ({ slot: "late" }));

    expect(devtoolsEntryStore.snapshot().entries).toEqual([]);
  });
});
