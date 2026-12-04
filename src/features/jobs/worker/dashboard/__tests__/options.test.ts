// @vitest-environment node
import { describe, expect, it } from "vitest";
import { dashboardOptionsFrom } from "../options";

const PASSWORD = "correct-horse-battery-staple";
const queues = () => [];

describe("dashboardOptionsFrom", () => {
  it("builds read-only options from a complete credential pair", () => {
    expect(
      dashboardOptionsFrom(
        {
          JOBS_DASHBOARD_USER: "admin",
          JOBS_DASHBOARD_PASSWORD: PASSWORD,
          JOBS_DASHBOARD_READ_ONLY: true,
        },
        queues,
      ),
    ).toStrictEqual({
      user: "admin",
      password: PASSWORD,
      readOnly: true,
      queues,
    });
  });

  it("passes read-only false through", () => {
    expect(
      dashboardOptionsFrom(
        {
          JOBS_DASHBOARD_USER: "admin",
          JOBS_DASHBOARD_PASSWORD: PASSWORD,
          JOBS_DASHBOARD_READ_ONLY: false,
        },
        queues,
      ),
    ).toStrictEqual({
      user: "admin",
      password: PASSWORD,
      readOnly: false,
      queues,
    });
  });

  it.each([
    ["no user", undefined, PASSWORD],
    ["no password", "admin", undefined],
    ["neither", undefined, undefined],
    ["an empty user", "", PASSWORD],
    ["an empty password", "admin", ""],
    ["both empty", "", ""],
  ])("is disabled with %s", (_label, user, password) => {
    expect(
      dashboardOptionsFrom(
        {
          JOBS_DASHBOARD_USER: user,
          JOBS_DASHBOARD_PASSWORD: password,
          JOBS_DASHBOARD_READ_ONLY: true,
        },
        queues,
      ),
    ).toBeUndefined();
  });
});
