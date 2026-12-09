import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, renderHook } from "@testing-library/react";
import { isClientModule } from "../../../../../scripts/lib/architecture/client-imports";
import { installDevtoolsSink, removeDevtoolsSink } from "../probe";
import { useDevtoolsRecordOnce } from "../use-record-once";

const recorded: { kind: string; data: unknown }[] = [];
const onSinkError = vi.fn<(kind: string) => void>();

function installCapturingSink(): void {
  installDevtoolsSink(
    {
      record: (kind, data) => {
        recorded.push({ kind, data });
      },
    },
    onSinkError,
  );
}

beforeEach(() => {
  removeDevtoolsSink();
  recorded.length = 0;
  onSinkError.mockReset();
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("useDevtoolsRecordOnce", () => {
  it("is a client module: use client is its first statement", () => {
    const source = fs.readFileSync(
      path.resolve(import.meta.dirname, "../use-record-once.ts"),
      "utf8",
    );
    expect(isClientModule(source)).toBe(true);
  });

  it("records the built value under its kind once on mount", () => {
    installCapturingSink();

    renderHook(() =>
      useDevtoolsRecordOnce("slot", () => ({ slot: "app.root" })),
    );

    expect(recorded).toStrictEqual([
      { kind: "slot", data: { slot: "app.root" } },
    ]);
  });

  it("records once however many times the component re-renders", () => {
    installCapturingSink();
    const build = vi.fn(() => ({ n: 1 }));

    const { rerender } = renderHook(() =>
      useDevtoolsRecordOnce("override", build),
    );
    rerender();
    rerender();
    rerender();

    expect(recorded).toHaveLength(1);
    expect(build).toHaveBeenCalledTimes(1);
  });

  it("records again for a new mount", () => {
    installCapturingSink();

    const first = renderHook(() =>
      useDevtoolsRecordOnce("override", () => ({ n: 1 })),
    );
    first.unmount();
    renderHook(() => useDevtoolsRecordOnce("override", () => ({ n: 2 })));

    expect(recorded).toStrictEqual([
      { kind: "override", data: { n: 1 } },
      { kind: "override", data: { n: 2 } },
    ]);
  });

  it("does not build anything without a sink", () => {
    const build = vi.fn(() => ({ n: 1 }));

    renderHook(() => useDevtoolsRecordOnce("slot", build));

    expect(build).not.toHaveBeenCalled();
    expect(recorded).toStrictEqual([]);
  });

  it("does not record during render, only after the commit", () => {
    installCapturingSink();
    const seenDuringRender: number[] = [];

    function Probe() {
      useDevtoolsRecordOnce("slot", () => ({ n: 1 }));
      seenDuringRender.push(recorded.length);
      return null;
    }
    render(<Probe />);

    expect(seenDuringRender).toEqual([0]);
    expect(recorded).toHaveLength(1);
  });

  it("does not break the component when the sink throws", () => {
    installDevtoolsSink(
      {
        record: () => {
          throw new Error("sink down");
        },
      },
      onSinkError,
    );

    const { result } = renderHook(() => {
      useDevtoolsRecordOnce("slot", () => ({ n: 1 }));
      return "rendered";
    });

    expect(result.current).toBe("rendered");
    expect(onSinkError).toHaveBeenCalledTimes(1);
    expect(onSinkError).toHaveBeenCalledWith("slot");
  });

  it("does not break the component when the build throws", () => {
    installCapturingSink();

    const { result } = renderHook(() => {
      useDevtoolsRecordOnce("slot", () => {
        throw new Error("build failed");
      });
      return "rendered";
    });

    expect(result.current).toBe("rendered");
    expect(recorded).toStrictEqual([]);
    expect(onSinkError).toHaveBeenCalledWith("slot");
  });
});
