import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { ProcessGroups } from "../process-group";

const refusal = (code: string) => () => {
  throw Object.assign(new Error(code), { code });
};

describe("ProcessGroups", () => {
  let kill: MockInstance<typeof process.kill>;
  let groups: ProcessGroups;
  let stop: AbortController;

  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    kill = vi.spyOn(process, "kill").mockReturnValue(true);
    stop = new AbortController();
    groups = new ProcessGroups();
    groups.add(4242);
  });

  afterEach(() => {
    stop.abort();
    vi.restoreAllMocks();
  });

  it("forgets a group that is gone, because its number can belong to another one later", () => {
    kill.mockImplementation(refusal("ESRCH"));

    groups.signal("SIGTERM");
    groups.signal("SIGKILL");

    expect(kill.mock.calls).toEqual([[-4242, "SIGTERM"]]);
  });

  it("keeps a group that may not be signalled now, such as one under another user", () => {
    kill.mockImplementation(refusal("EPERM"));

    groups.signal("SIGTERM");
    groups.signal("SIGKILL");

    expect(kill.mock.calls).toEqual([
      [-4242, "SIGTERM"],
      [-4242, "SIGKILL"],
    ]);
  });

  it("stops waiting when the group is gone, long before the time is over", async () => {
    kill
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(true)
      .mockImplementation(refusal("ESRCH"));

    await expect(
      groups.waitUntilGone(60_000, stop.signal),
    ).resolves.toBeUndefined();
  });

  it("does not wait at all with no time to wait", async () => {
    await expect(groups.waitUntilGone(0, stop.signal)).resolves.toBeUndefined();
  });
});
