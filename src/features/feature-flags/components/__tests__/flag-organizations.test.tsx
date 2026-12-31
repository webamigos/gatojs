import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerQuestion } from "@/test/confirm-dialog";

const { setOrganizationValueCommand } = vi.hoisted(() => ({
  setOrganizationValueCommand: vi.fn(),
}));

vi.mock(
  "@/i18n/routing",
  async () => (await import("./flags-ui-fixture")).routing,
);
vi.mock(
  "next/navigation",
  async () => (await import("./flags-ui-fixture")).navigation,
);
vi.mock("sonner", async () => (await import("./flags-ui-fixture")).sonner);
vi.mock("../../services/commands/set-organization-value-command", () => ({
  setOrganizationValueCommand,
}));

import type { PaginatedResult } from "@/shared/types/common";
import type { FlagOrganization } from "../../services/queries/flag-details-query";
import { FlagOrganizations } from "../flag-organizations";
import {
  CHANGE_FAILED,
  currentSearch,
  inFlagsApp,
  ORGANIZATION_ID,
  push,
  refresh,
  toastSuccess,
} from "./flags-ui-fixture";

const ALFA: FlagOrganization = {
  id: "0190a000-0000-7000-8000-0000000000a1",
  name: "Alfa",
  value: "on",
  note: "asked for it",
  isOn: true,
};

const BETA: FlagOrganization = {
  id: "0190a000-0000-7000-8000-0000000000b2",
  name: "Beta",
  value: "default",
  note: null,
  isOn: false,
};

const DO_NOT_COUNT =
  "The flag is off for everybody, so these values do not count now";

interface Shown {
  items?: FlagOrganization[];
  page?: Partial<PaginatedResult<FlagOrganization>>;
  isOffForEverybody?: boolean;
  search?: string;
}

function show(
  { items = [ALFA, BETA], page, isOffForEverybody = false, search }: Shown = {},
  options: Parameters<typeof inFlagsApp>[1] = {},
) {
  return render(
    inFlagsApp(
      <FlagOrganizations
        flagKey="projects.ai-summary"
        isOffForEverybody={isOffForEverybody}
        list={{
          items,
          totalItems: items.length,
          totalPages: 1,
          currentPage: 1,
          pageSize: 20,
          ...page,
        }}
        search={search}
      />,
      options,
    ),
  );
}

const rowOf = (name: string) =>
  screen.getByRole("row", { name: new RegExp(name) });
const inRow = (name: string) => within(rowOf(name));
const valueOf = (name: string) =>
  screen.getByRole("combobox", { name: `Value for ${name}` });
const shownText = (box: HTMLElement) => box.textContent?.replace("▼", "");
const reasonOf = (name: string) =>
  inRow(name).getByRole("textbox", { name: "Reason" });

async function choose(user: UserEvent, name: string, value: string) {
  await user.click(valueOf(name));
  await user.click(await screen.findByRole("option", { name: value }));
  await waitFor(() => expect(shownText(valueOf(name))).toBe(value));
}

async function save(user: UserEvent, name: string) {
  await user.click(inRow(name).getByRole("button", { name: "Save" }));
}

beforeEach(() => {
  currentSearch.value = "";
  setOrganizationValueCommand
    .mockReset()
    .mockResolvedValue({ success: true, data: { key: "projects.ai-summary" } });
});

describe("the list of organizations", () => {
  it("shows for each one its value, its reason and the result in words", () => {
    show();

    expect(screen.getByRole("table", { name: "Organizations" })).toBeVisible();
    expect(shownText(valueOf("Alfa"))).toBe("On");
    expect(reasonOf("Alfa")).toHaveValue("asked for it");
    expect(inRow("Alfa").getByText("Works as: On")).toBeVisible();
    expect(shownText(valueOf("Beta"))).toBe("Default");
    expect(reasonOf("Beta")).toHaveValue("");
    expect(inRow("Beta").getByText("Works as: Off")).toBeVisible();
  });

  it("says that the values do not count when the flag is off for everybody", () => {
    show({ items: [{ ...ALFA, isOn: false }], isOffForEverybody: true });

    expect(screen.getByText(DO_NOT_COUNT)).toBeVisible();
    expect(shownText(valueOf("Alfa"))).toBe("On");
    expect(inRow("Alfa").getByText("Works as: Off")).toBeVisible();
  });

  it("does not say it for a flag in any other state", () => {
    show();

    expect(screen.queryByText(DO_NOT_COUNT)).toBeNull();
  });

  it("speaks Polish on a Polish page", () => {
    show({ items: [ALFA] }, { locale: "pl" });

    expect(
      shownText(screen.getByRole("combobox", { name: "Wartość dla: Alfa" })),
    ).toBe("Włączona");
    expect(screen.getByText("Działa jako: Włączona")).toBeVisible();
  });
});

describe("the search of organizations", () => {
  it("puts the text into the address and goes back to the first page", async () => {
    const user = userEvent.setup();
    currentSearch.value = "page=2";
    show();

    await user.type(
      screen.getByRole("searchbox", { name: "Search organizations" }),
      "alf{Enter}",
    );

    expect(push.mock.calls).toEqual([
      ["/admin/flags/projects.ai-summary?search=alf"],
    ]);
  });

  it("shows the text of the address", () => {
    show({ search: "alf" });

    expect(
      screen.getByRole("searchbox", { name: "Search organizations" }),
    ).toHaveValue("alf");
  });

  it("says when no organization fits", () => {
    show({ items: [], page: { totalPages: 0 }, search: "nobody" });

    expect(screen.getByText("No organization fits the search")).toBeVisible();
    expect(
      screen.getByRole("searchbox", { name: "Search organizations" }),
    ).toHaveValue("nobody");
  });

  it("stays in the address on the next page", async () => {
    const user = userEvent.setup();
    currentSearch.value = "search=org";
    show({ page: { totalItems: 21, totalPages: 2 }, search: "org" });

    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(push.mock.calls).toEqual([
      ["/admin/flags/projects.ai-summary?search=org&page=2"],
    ]);
  });
});

describe("the value of an organization", () => {
  it("is one of three", async () => {
    const user = userEvent.setup();
    show();

    await user.click(valueOf("Beta"));

    expect(
      (await screen.findAllByRole("option")).map(
        (option) => option.textContent,
      ),
    ).toEqual(["Default", "On", "Off"]);
  });

  it("is saved for this organization without a reason, then the page is loaded again", async () => {
    const user = userEvent.setup();
    show();

    await choose(user, "Beta", "Off");
    expect(setOrganizationValueCommand).not.toHaveBeenCalled();
    await save(user, "Beta");

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Saved"));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(setOrganizationValueCommand).toHaveBeenCalledTimes(1);
    expect(setOrganizationValueCommand.mock.calls[0]).toHaveLength(1);
    const [input] = setOrganizationValueCommand.mock.calls[0] ?? [];
    expect(input).toMatchObject({
      key: "projects.ai-summary",
      targetOrganizationId: "0190a000-0000-7000-8000-0000000000b2",
      value: "off",
    });
    expect(input.note || undefined).toBeUndefined();
  });

  it("is saved with a reason", async () => {
    const user = userEvent.setup();
    show();

    await choose(user, "Beta", "On");
    await user.type(reasonOf("Beta"), "a pilot");
    await save(user, "Beta");

    await waitFor(() =>
      expect(setOrganizationValueCommand.mock.calls).toEqual([
        [
          {
            key: "projects.ai-summary",
            targetOrganizationId: "0190a000-0000-7000-8000-0000000000b2",
            value: "on",
            note: "a pilot",
          },
        ],
      ]),
    );
  });

  it("goes back to the default", async () => {
    const user = userEvent.setup();
    show();

    await choose(user, "Alfa", "Default");
    await save(user, "Alfa");

    await waitFor(() =>
      expect(setOrganizationValueCommand).toHaveBeenCalledTimes(1),
    );
    expect(setOrganizationValueCommand.mock.calls[0]?.[0]).toMatchObject({
      targetOrganizationId: "0190a000-0000-7000-8000-0000000000a1",
      value: "default",
    });
  });

  it("has no reason while it is the default, and none is sent", async () => {
    const user = userEvent.setup();
    show();
    expect(reasonOf("Beta")).toBeDisabled();
    expect(reasonOf("Alfa")).toBeEnabled();

    await choose(user, "Alfa", "Default");
    expect(reasonOf("Alfa")).toBeDisabled();
    await save(user, "Alfa");

    await waitFor(() =>
      expect(setOrganizationValueCommand.mock.calls).toEqual([
        [
          {
            key: "projects.ai-summary",
            targetOrganizationId: "0190a000-0000-7000-8000-0000000000a1",
            value: "default",
          },
        ],
      ]),
    );
  });

  it("stays chosen next to the error of the command, only in its own row", async () => {
    const user = userEvent.setup();
    setOrganizationValueCommand.mockResolvedValue(CHANGE_FAILED);
    show();

    await choose(user, "Beta", "On");
    await user.type(reasonOf("Beta"), "a pilot");
    await save(user, "Beta");

    expect(
      await inRow("Beta").findByText("The flag was not changed"),
    ).toBeVisible();
    expect(inRow("Alfa").queryByText("The flag was not changed")).toBeNull();
    expect(shownText(valueOf("Beta"))).toBe("On");
    expect(reasonOf("Beta")).toHaveValue("a pilot");
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("is sent once for two clicks", async () => {
    const user = userEvent.setup();
    setOrganizationValueCommand.mockReturnValue(new Promise(() => {}));
    show();
    await choose(user, "Beta", "On");

    await user.dblClick(inRow("Beta").getByRole("button", { name: "Save" }));

    expect(setOrganizationValueCommand).toHaveBeenCalledTimes(1);
  });
});

describe("in service mode", () => {
  it("Cancel sends nothing and keeps the chosen value and the reason", async () => {
    const user = userEvent.setup();
    show({}, { serviceMode: true });
    await choose(user, "Beta", "On");
    await user.type(reasonOf("Beta"), "a pilot");
    await save(user, "Beta");

    await answerQuestion("Service mode", "Cancel");

    expect(setOrganizationValueCommand).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(shownText(valueOf("Beta"))).toBe("On");
    expect(reasonOf("Beta")).toHaveValue("a pilot");
  });

  it("sends the confirmation of the active organization, not of the one in the row", async () => {
    const user = userEvent.setup();
    show({}, { serviceMode: true });
    await choose(user, "Beta", "On");
    await save(user, "Beta");

    await answerQuestion("Service mode", "Change");

    await waitFor(() =>
      expect(setOrganizationValueCommand).toHaveBeenCalledTimes(1),
    );
    expect(setOrganizationValueCommand.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: ORGANIZATION_ID,
    });
  });
});
