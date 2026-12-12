import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { render, screen } from "@testing-library/react";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { OverrideErrorBoundary } from "../override-error-boundary";

function Boom(): never {
  throw new Error("boom");
}

function HostileBoom(): never {
  throw Object.create(null);
}

const recorded: { kind: string; data: unknown }[] = [];
const onSinkError = vi.fn<(kind: string) => void>();
let consoleError: MockInstance<typeof console.error>;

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
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  removeDevtoolsSink();
  consoleError.mockRestore();
});

describe("OverrideErrorBoundary probe", () => {
  it("records one fallback entry with the handle and source when the child throws", () => {
    installCapturingSink();

    render(
      <OverrideErrorBoundary
        handle="users.invite-dialog"
        source="acme"
        fallback={<p>base</p>}
      >
        <Boom />
      </OverrideErrorBoundary>,
    );

    expect(screen.getByText("base")).toBeInTheDocument();
    expect(recorded).toStrictEqual([
      {
        kind: "override",
        data: {
          handle: "users.invite-dialog",
          source: "acme",
          outcome: "fallback",
        },
      },
    ]);
  });

  it("records nothing when the child renders", () => {
    installCapturingSink();

    render(
      <OverrideErrorBoundary
        handle="users.invite-dialog"
        source="acme"
        fallback={<p>base</p>}
      >
        <p>child</p>
      </OverrideErrorBoundary>,
    );

    expect(screen.getByText("child")).toBeInTheDocument();
    expect(recorded).toStrictEqual([]);
  });

  it("records the fallback and keeps rendering it when the child throws a value with no primitive conversion", () => {
    installCapturingSink();

    render(
      <OverrideErrorBoundary
        handle="users.invite-dialog"
        source="acme"
        fallback={<p>base</p>}
      >
        <HostileBoom />
      </OverrideErrorBoundary>,
    );

    expect(screen.getByText("base")).toBeInTheDocument();
    expect(recorded).toHaveLength(1);
  });

  it("still renders the fallback and logs the failure when the sink throws", () => {
    installDevtoolsSink(
      {
        record: () => {
          throw new Error("sink down");
        },
      },
      onSinkError,
    );

    render(
      <OverrideErrorBoundary
        handle="users.invite-dialog"
        source="acme"
        fallback={<p>base</p>}
      >
        <Boom />
      </OverrideErrorBoundary>,
    );

    expect(screen.getByText("base")).toBeInTheDocument();
    expect(
      consoleError.mock.calls.filter(
        (call) => call[0] === "Component override failed to render:",
      ),
    ).toHaveLength(1);
    expect(onSinkError).toHaveBeenCalledTimes(1);
    expect(onSinkError).toHaveBeenCalledWith("override");
  });

  it("records nothing and renders the fallback without a sink", () => {
    render(
      <OverrideErrorBoundary
        handle="users.invite-dialog"
        source="acme"
        fallback={<p>base</p>}
      >
        <Boom />
      </OverrideErrorBoundary>,
    );

    expect(screen.getByText("base")).toBeInTheDocument();
    expect(recorded).toStrictEqual([]);
  });
});
