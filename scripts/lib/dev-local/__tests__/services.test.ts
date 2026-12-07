import { describe, expect, it } from "vitest";
import { composeProjectName } from "../compose-project";
import { hasWorker, installedModules, servicesFor } from "../services";

describe("servicesFor", () => {
  it("runs only db and mail for a module without services", () => {
    expect(servicesFor(["api-keys"], {})).toEqual(["db", "mail"]);
  });

  it("adds redis for jobs", () => {
    expect(servicesFor(["jobs"], {})).toEqual(["db", "mail", "redis"]);
  });

  it("leaves minio out when uploads use local storage", () => {
    expect(servicesFor(["uploads"], { STORAGE_PROVIDER: "local" })).toEqual([
      "db",
      "mail",
    ]);
  });

  it("leaves minio out when the storage provider is unset", () => {
    expect(servicesFor(["uploads"], {})).toEqual(["db", "mail"]);
  });

  it("adds minio and minio-init for uploads on s3", () => {
    expect(servicesFor(["uploads"], { STORAGE_PROVIDER: "s3" })).toEqual([
      "db",
      "mail",
      "minio",
      "minio-init",
    ]);
  });

  it("leaves minio out on s3 when uploads is not installed", () => {
    expect(servicesFor(["api-keys"], { STORAGE_PROVIDER: "s3" })).toEqual([
      "db",
      "mail",
    ]);
  });

  it("combines jobs and uploads on s3", () => {
    expect(
      servicesFor(["jobs", "uploads"], { STORAGE_PROVIDER: "s3" }),
    ).toEqual(["db", "mail", "redis", "minio", "minio-init"]);
  });
});

describe("hasWorker", () => {
  it("is true with jobs", () => {
    expect(hasWorker(["jobs"])).toBe(true);
  });

  it("is false without jobs", () => {
    expect(hasWorker(["uploads"])).toBe(false);
  });
});

describe("composeProjectName", () => {
  it("appends -local to the slug", () => {
    expect(composeProjectName("gato-project")).toBe("gato-project-local");
    expect(composeProjectName("acme")).toBe("acme-local");
  });
});

describe("installedModules", () => {
  it("lists modules, then project modules", () => {
    expect(
      installedModules({
        modules: { jobs: {}, uploads: {} },
        projectModules: { crm: {} },
      }),
    ).toEqual(["jobs", "uploads", "crm"]);
  });

  it("works without projectModules", () => {
    expect(installedModules({ modules: { jobs: {}, uploads: {} } })).toEqual([
      "jobs",
      "uploads",
    ]);
  });
});
