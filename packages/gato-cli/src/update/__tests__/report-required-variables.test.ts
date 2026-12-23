import { describe, expect, it } from "vitest";
import { missingRequiredVariables } from "../report.js";

const API_KEYS = {
  env: [{ name: "API_KEY_PEPPER", example: "example", required: true }],
};

const JOBS = {
  env: [
    { name: "REDIS_URL", example: "redis://localhost", required: true },
    { name: "REDIS_PASSWORD", example: "" },
    { name: "JOBS_CONCURRENCY", example: "5", required: false },
  ],
};

describe("missingRequiredVariables", () => {
  it("lists required variables of every manifest in order, without the optional ones", () => {
    expect(
      missingRequiredVariables({
        projectEnv: {},
        manifests: [API_KEYS, JOBS],
      }),
    ).toEqual(["API_KEY_PEPPER", "REDIS_URL"]);
  });

  it("leaves out a variable the project sets", () => {
    expect(
      missingRequiredVariables({
        projectEnv: { API_KEY_PEPPER: "x" },
        manifests: [API_KEYS, JOBS],
      }),
    ).toEqual(["REDIS_URL"]);
  });

  it("counts an empty value as missing", () => {
    expect(
      missingRequiredVariables({
        projectEnv: { API_KEY_PEPPER: "" },
        manifests: [API_KEYS],
      }),
    ).toEqual(["API_KEY_PEPPER"]);
  });

  it("lists nothing for a module without variables", () => {
    expect(
      missingRequiredVariables({ projectEnv: {}, manifests: [{ env: [] }] }),
    ).toEqual([]);
  });
});
