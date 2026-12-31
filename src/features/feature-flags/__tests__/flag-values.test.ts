import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createFlagValues,
  type FlagValues,
  type FlagValuesSource,
} from "../services/flag-values";

const DATABASE_DOWN = new Error("the database is down");

const clock = { now: 0 };
const readApp = vi.fn<FlagValuesSource["readApp"]>();
const readOrganization = vi.fn<FlagValuesSource["readOrganization"]>();
const reportFailure = vi.fn<(error: unknown) => void>();

let values: FlagValues;

beforeEach(() => {
  clock.now = 1_800_000_000_000;
  readApp.mockReset().mockResolvedValue([]);
  readOrganization.mockReset().mockResolvedValue([]);
  reportFailure.mockReset();
  values = createFlagValues(
    { readApp, readOrganization },
    { now: () => clock.now, reportFailure },
  );
});

function later(milliseconds: number): void {
  clock.now += milliseconds;
}

function held<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

const ON = [{ key: "projects.ai-summary", state: "on" }];
const OFF = [{ key: "projects.ai-summary", state: "off-for-everybody" }];
const ENABLED = [{ key: "projects.ai-summary", enabled: true }];
const DISABLED = [{ key: "projects.ai-summary", enabled: false }];

const APP_ON = new Map([["projects.ai-summary", "on"]]);
const APP_OFF = new Map([["projects.ai-summary", "off-for-everybody"]]);
const ORGANIZATION_ON = new Map([["projects.ai-summary", true]]);
const ORGANIZATION_OFF = new Map([["projects.ai-summary", false]]);

describe("the saved values of the whole app", () => {
  it("are read at the first question, not when the memory is created", async () => {
    expect(readApp).not.toHaveBeenCalled();
    readApp.mockResolvedValue([
      ...ON,
      { key: "projects.pdf-export", state: "off-for-everybody" },
    ]);

    expect(await values.app()).toEqual(
      new Map([
        ["projects.ai-summary", "on"],
        ["projects.pdf-export", "off-for-everybody"],
      ]),
    );
    expect(readApp).toHaveBeenCalledTimes(1);
  });

  it("come from the memory for 9.999 s and from the database at 10 s", async () => {
    readApp.mockResolvedValueOnce(ON).mockResolvedValueOnce(OFF);
    await values.app();

    later(9_999);
    expect(await values.app()).toEqual(APP_ON);
    expect(readApp).toHaveBeenCalledTimes(1);

    later(1);
    expect(await values.app()).toEqual(APP_OFF);
    expect(readApp).toHaveBeenCalledTimes(2);
  });

  it("are read once for ten questions at once", async () => {
    const read = held<{ key: string; state: string }[]>();
    readApp.mockReturnValue(read.promise);
    const questions = Array.from({ length: 10 }, () => values.app());
    read.resolve(ON);
    const answers = await Promise.all(questions);

    expect(readApp).toHaveBeenCalledTimes(1);
    expect(answers).toHaveLength(10);
    expect(answers[0]).toEqual(APP_ON);
    expect(answers[9]).toEqual(APP_ON);
  });

  it("are read once more for ten questions at once after 10 s", async () => {
    await values.app();
    later(10_000);
    await Promise.all(Array.from({ length: 10 }, () => values.app()));

    expect(readApp).toHaveBeenCalledTimes(2);
  });

  it("leave out a state that the code does not know", async () => {
    readApp.mockResolvedValue([
      { key: "projects.maybe", state: "maybe" },
      { key: "projects.empty", state: "" },
      { key: "projects.upper", state: "ON" },
      { key: "projects.inherited", state: "constructor" },
      ...ON,
    ]);

    expect(await values.app()).toEqual(APP_ON);
    expect(reportFailure).not.toHaveBeenCalled();
  });
});

describe("the saved values of an organization", () => {
  it("are read for the organization in the question", async () => {
    readOrganization.mockImplementation(async (organizationId) =>
      organizationId === "org-a" ? ENABLED : DISABLED,
    );

    expect(await values.organization("org-a")).toEqual(ORGANIZATION_ON);
    expect(await values.organization("org-b")).toEqual(ORGANIZATION_OFF);
    expect(await values.organization("org-a")).toEqual(ORGANIZATION_ON);
    expect(readOrganization.mock.calls).toEqual([["org-a"], ["org-b"]]);
  });

  it("come from the memory for 9.999 s and from the database at 10 s", async () => {
    readOrganization
      .mockResolvedValueOnce(ENABLED)
      .mockResolvedValueOnce(DISABLED);
    await values.organization("org-a");

    later(9_999);
    expect(await values.organization("org-a")).toEqual(ORGANIZATION_ON);
    expect(readOrganization).toHaveBeenCalledTimes(1);

    later(1);
    expect(await values.organization("org-a")).toEqual(ORGANIZATION_OFF);
    expect(readOrganization).toHaveBeenCalledTimes(2);
  });

  it("are read once for each organization when questions come at once", async () => {
    await Promise.all([
      ...Array.from({ length: 5 }, () => values.organization("org-a")),
      ...Array.from({ length: 5 }, () => values.organization("org-b")),
    ]);

    expect(readOrganization.mock.calls).toEqual([["org-a"], ["org-b"]]);
  });

  it("are not read by a question about the whole app", async () => {
    await values.app();

    expect(readOrganization).not.toHaveBeenCalled();
  });
});

describe("the size of the memory", () => {
  async function askThousand(): Promise<void> {
    for (let number = 0; number < 1000; number += 1) {
      await values.organization(`org-${number}`);
    }
    readOrganization.mockClear();
  }

  it("holds 1000 organizations", async () => {
    await askThousand();
    await values.organization("org-0");
    await values.organization("org-999");

    expect(readOrganization).not.toHaveBeenCalled();
  });

  it("drops the organization that was not asked for the longest time, not the oldest one", async () => {
    await askThousand();
    await values.organization("org-0");
    await values.organization("org-1000");
    expect(readOrganization.mock.calls).toEqual([["org-1000"]]);

    await values.organization("org-0");
    await values.organization("org-2");
    await values.organization("org-999");
    expect(readOrganization.mock.calls).toEqual([["org-1000"]]);

    await values.organization("org-1");
    expect(readOrganization.mock.calls).toEqual([["org-1000"], ["org-1"]]);
  });
});

describe("a database that does not answer", () => {
  it("gives no values at the first question and reports the error", async () => {
    readApp.mockRejectedValue(DATABASE_DOWN);
    readOrganization.mockRejectedValue(DATABASE_DOWN);

    expect(await values.app()).toEqual(new Map());
    expect(reportFailure).toHaveBeenCalledWith(DATABASE_DOWN);
    expect(await values.organization("org-a")).toEqual(new Map());
  });

  it("is not asked again for 10 s", async () => {
    readApp.mockRejectedValueOnce(DATABASE_DOWN).mockResolvedValue(ON);
    await values.app();

    later(9_999);
    expect(await values.app()).toEqual(new Map());
    expect(readApp).toHaveBeenCalledTimes(1);

    later(1);
    expect(await values.app()).toEqual(APP_ON);
    expect(readApp).toHaveBeenCalledTimes(2);
  });

  it("is asked once by ten questions at once", async () => {
    readApp.mockRejectedValue(DATABASE_DOWN);
    const answers = await Promise.all(
      Array.from({ length: 10 }, () => values.app()),
    );

    expect(readApp).toHaveBeenCalledTimes(1);
    expect(answers[9]).toEqual(new Map());
  });

  it.each([
    [299_999, APP_ON],
    [300_000, new Map()],
  ])(
    "%i ms after the last good read gives the right values of the app",
    async (age, expected) => {
      readApp.mockResolvedValueOnce(ON).mockRejectedValue(DATABASE_DOWN);
      await values.app();
      later(age);

      expect(await values.app()).toEqual(expected);
    },
  );

  it.each([
    [299_999, ORGANIZATION_ON],
    [300_000, new Map()],
  ])(
    "%i ms after the last good read gives the right values of an organization",
    async (age, expected) => {
      readOrganization
        .mockResolvedValueOnce(ENABLED)
        .mockRejectedValue(DATABASE_DOWN);
      await values.organization("org-a");
      later(age);

      expect(await values.organization("org-a")).toEqual(expected);
    },
  );

  it("does not make the last known values younger with each failure", async () => {
    readApp.mockResolvedValueOnce(ON).mockRejectedValue(DATABASE_DOWN);
    await values.app();
    later(295_000);
    expect(await values.app()).toEqual(APP_ON);
    expect(readApp).toHaveBeenCalledTimes(2);

    later(5_000);
    expect(await values.app()).toEqual(new Map());
    expect(readApp).toHaveBeenCalledTimes(2);
  });

  it("keeps the last known values of the organization in the question", async () => {
    readOrganization
      .mockResolvedValueOnce(ENABLED)
      .mockResolvedValueOnce(DISABLED)
      .mockRejectedValue(DATABASE_DOWN);
    await values.organization("org-a");
    await values.organization("org-b");
    later(10_000);

    expect(await values.organization("org-a")).toEqual(ORGANIZATION_ON);
    expect(await values.organization("org-b")).toEqual(ORGANIZATION_OFF);
  });

  it("gives the new values as soon as a read works again", async () => {
    readApp
      .mockResolvedValueOnce(ON)
      .mockRejectedValueOnce(DATABASE_DOWN)
      .mockResolvedValueOnce(OFF);
    await values.app();
    later(10_000);
    expect(await values.app()).toEqual(APP_ON);
    later(10_000);

    expect(await values.app()).toEqual(APP_OFF);
  });
});

describe("forgetting the values", () => {
  it("makes the next question read the database at once", async () => {
    readApp.mockResolvedValueOnce(ON).mockResolvedValueOnce(OFF);
    readOrganization
      .mockResolvedValueOnce(ENABLED)
      .mockResolvedValueOnce(DISABLED);
    await values.app();
    await values.organization("org-a");
    values.forget();

    expect(await values.app()).toEqual(APP_OFF);
    expect(await values.organization("org-a")).toEqual(ORGANIZATION_OFF);
  });

  it("does not let a read that started before bring the old values back", async () => {
    const before = held<{ key: string; state: string }[]>();
    readApp.mockReturnValueOnce(before.promise).mockResolvedValue(OFF);
    const early = values.app();
    values.forget();
    const afterChange = values.app();
    before.resolve(ON);
    await early;

    expect(await afterChange).toEqual(APP_OFF);
    expect(await values.app()).toEqual(APP_OFF);
  });
});
