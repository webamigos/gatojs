import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";

const { devtoolsFlags } = vi.hoisted(() => ({ devtoolsFlags: vi.fn() }));

vi.mock("../services/commands/devtools-flags", () => ({ devtoolsFlags }));
vi.mock(
  "@/i18n/routing",
  async () =>
    (await import("../components/__tests__/flags-ui-fixture")).routing,
);
vi.mock(
  "next/navigation",
  async () =>
    (await import("../components/__tests__/flags-ui-fixture")).navigation,
);

import {
  inFlagsApp,
  ORGANIZATION_ID,
} from "../components/__tests__/flags-ui-fixture";
import type { DevtoolsFlag } from "../contracts/flag-pages.types";
import DevtoolsFlagsTab from "../devtools-tab";

const OTHER_ORGANIZATION_ID = "0190a000-0000-7000-8000-00000000b002";
const LIST = "Flags in the active organization";
const QUESTIONS = "Recent questions";
const UNAVAILABLE = "The list of flags is not available";

function flagOf(overrides: Partial<DevtoolsFlag> = {}): DevtoolsFlag {
  return {
    key: "projects.ai-summary",
    isOn: false,
    source: "code",
    removeBy: null,
    isPastRemoval: false,
    ...overrides,
  };
}

function question(
  seq: number,
  data: {
    key: string;
    organizationId: string | null;
    isOn: boolean;
    source: string;
  },
): DevtoolsEntry {
  return {
    seq,
    at: "2027-01-15T12:00:00.000Z",
    session: "s1",
    requestId: "r1",
    page: "/en/dashboard",
    kind: "feature-flags.question",
    module: "feature-flags",
    durationMs: null,
    data,
  };
}

const ASKED = question(1, {
  key: "projects.asked",
  organizationId: "org-alpha",
  isOn: true,
  source: "organization",
});

function tab(
  entries: DevtoolsEntry[] = [],
  options: Parameters<typeof inFlagsApp>[1] = {},
) {
  return inFlagsApp(
    <DevtoolsFlagsTab entries={entries} snapshot={null} />,
    options,
  );
}

const listed = (...data: DevtoolsFlag[]) => ({ success: true, data });

function cellsOf(table: HTMLElement, key: string): (string | null)[] {
  const row = within(table).getByRole("row", { name: new RegExp(key) });
  return within(row)
    .getAllByRole("cell")
    .map(({ textContent }) => textContent);
}

beforeEach(() => {
  devtoolsFlags.mockReset();
  devtoolsFlags.mockResolvedValue(listed());
});

describe("the list of flags", () => {
  it("has the value of each flag and says in words where it is from", async () => {
    devtoolsFlags.mockResolvedValue(
      listed(
        flagOf({ key: "projects.a", isOn: false, source: "code" }),
        flagOf({ key: "projects.b", isOn: true, source: "app" }),
        flagOf({ key: "projects.c", isOn: true, source: "organization" }),
        flagOf({ key: "projects.d", isOn: false, source: "off-for-everybody" }),
      ),
    );
    render(tab());
    const table = await screen.findByRole("table", { name: LIST });

    expect(cellsOf(table, "projects.a")).toEqual(
      expect.arrayContaining(["Off", "The default in the code"]),
    );
    expect(cellsOf(table, "projects.b")).toEqual(
      expect.arrayContaining(["On", "The whole app"]),
    );
    expect(cellsOf(table, "projects.c")).toEqual(
      expect.arrayContaining(["On", "The organization"]),
    );
    expect(cellsOf(table, "projects.d")).toEqual(
      expect.arrayContaining(["Off", "Off for everybody"]),
    );
  });

  it("marks only a flag that is past its day of removal", async () => {
    devtoolsFlags.mockResolvedValue(
      listed(
        flagOf({
          key: "projects.late",
          removeBy: "2026-12-30",
          isPastRemoval: true,
        }),
        flagOf({ key: "projects.in-time", removeBy: "2027-06-30" }),
      ),
    );
    render(tab());
    const table = await screen.findByRole("table", { name: LIST });

    expect(cellsOf(table, "projects.late").join(" ")).toContain(
      "Due for removal since",
    );
    expect(cellsOf(table, "projects.in-time").join(" ")).not.toContain(
      "Due for removal",
    );
  });

  it("is replaced by a sentence when the code has no flags", async () => {
    render(tab());

    expect(
      await screen.findByText("There are no flags in the code yet"),
    ).toBeVisible();
    expect(screen.queryByRole("table", { name: LIST })).toBeNull();
    expect(screen.queryByText(UNAVAILABLE)).toBeNull();
  });

  it("is not loaded again for new questions", async () => {
    devtoolsFlags.mockResolvedValue(listed(flagOf()));
    const { rerender } = render(tab());
    await screen.findByRole("table", { name: LIST });

    rerender(tab([ASKED]));

    expect(await screen.findByText("projects.asked")).toBeVisible();
    expect(devtoolsFlags).toHaveBeenCalledTimes(1);
  });

  it("shows only the active organization, also when the older answer comes later", async () => {
    const answers: ((result: unknown) => void)[] = [];
    devtoolsFlags.mockImplementation(
      () => new Promise((resolve) => answers.push(resolve)),
    );
    const { rerender } = render(tab());
    await waitFor(() => expect(answers).toHaveLength(1));

    rerender(tab([], { organizationId: OTHER_ORGANIZATION_ID }));
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () =>
      answers[1]?.(listed(flagOf({ isOn: true, source: "organization" }))),
    );
    await act(async () =>
      answers[0]?.(listed(flagOf({ isOn: false, source: "code" }))),
    );

    expect(
      cellsOf(screen.getByRole("table", { name: LIST }), "projects.ai-summary"),
    ).toEqual(expect.arrayContaining(["On", "The organization"]));
  });

  it("drops the values of the previous organization before the new ones come", async () => {
    devtoolsFlags.mockResolvedValueOnce(listed(flagOf()));
    const { rerender } = render(tab());
    await screen.findByText("projects.ai-summary");
    devtoolsFlags.mockReturnValue(new Promise(() => undefined));

    rerender(tab([], { organizationId: OTHER_ORGANIZATION_ID }));

    await waitFor(() => expect(devtoolsFlags).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("projects.ai-summary")).toBeNull();
  });
});

describe("a list that could not be read", () => {
  it.each([
    [
      "the database failed",
      async () => ({
        success: false,
        code: "feature-flags.devtools-failed",
        error: "Could not read the flags",
      }),
    ],
    [
      "the person is not a global admin",
      async () => {
        throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
      },
    ],
  ])("says so and keeps the questions when %s", async (_name, answer) => {
    devtoolsFlags.mockImplementation(answer);
    render(tab([ASKED]));

    expect(await screen.findByText(UNAVAILABLE)).toBeVisible();
    expect(screen.getByText("projects.asked")).toBeVisible();
  });
});

describe("service mode", () => {
  it("asks first, and sends the confirmation of the active organization", async () => {
    render(tab([], { serviceMode: true }));
    const confirm = await screen.findByRole("button", { name: "Change" });
    expect(devtoolsFlags).not.toHaveBeenCalled();

    await userEvent.click(confirm);

    await waitFor(() =>
      expect(devtoolsFlags.mock.calls).toEqual([
        [{ serviceModeConfirmed: true, organizationId: ORGANIZATION_ID }],
      ]),
    );
  });

  it("says the list is not available after a cancel, and asks the server nothing", async () => {
    render(tab([], { serviceMode: true }));

    await userEvent.click(
      await screen.findByRole("button", { name: "Cancel" }),
    );

    expect(await screen.findByText(UNAVAILABLE)).toBeVisible();
    expect(devtoolsFlags).not.toHaveBeenCalled();
  });
});

describe("the questions of a request", () => {
  it("have the key, the organization, the answer and the source in words", () => {
    render(
      tab([
        ASKED,
        question(2, {
          key: "projects.not-read",
          organizationId: null,
          isOn: false,
          source: "not-read",
        }),
      ]),
    );
    const table = screen.getByRole("table", { name: QUESTIONS });

    expect(cellsOf(table, "projects.asked")).toEqual([
      "projects.asked",
      "org-alpha",
      "On",
      "The organization",
    ]);
    const cells = cellsOf(table, "projects.not-read");
    expect(cells).toEqual(
      expect.arrayContaining([
        "Off",
        "The default: saved values were not read",
      ]),
    );
    expect(cells).not.toContain("null");
  });

  it("are replaced by a sentence when there are none", () => {
    render(tab());

    expect(screen.getByText("No flag was asked about yet")).toBeVisible();
    expect(screen.queryByRole("table", { name: QUESTIONS })).toBeNull();
  });
});

describe("the console", () => {
  it("changes nothing itself and leads to the page of the flags", async () => {
    devtoolsFlags.mockResolvedValue(listed(flagOf()));
    render(tab([ASKED]));
    await screen.findByRole("table", { name: LIST });

    expect(
      screen
        .getByRole("link", { name: "Open the page of the flags" })
        .getAttribute("href"),
    ).toMatch(/^(\/en)?\/admin\/flags$/);
    expect(screen.queryAllByRole("button")).toEqual([]);
  });
});
