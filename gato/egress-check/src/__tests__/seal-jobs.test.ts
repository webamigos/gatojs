import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { sealCompose, type ComposeFile, type SealOptions } from "../seal.ts";

const baseOptions: SealOptions = {
  image: "app:check",
  toolsImage: "tools:check",
  checkImage: "check:check",
  subnet: "172.30.0.0/16",
  resolver: "172.30.0.53",
  bridge: "gato-egress",
  pushSchema: false,
  jobs: false,
  workerImage: "worker:check",
};

const withJobs: SealOptions = { ...baseOptions, jobs: true };

function smallCompose(): ComposeFile {
  return {
    services: {
      app: {
        image: "orig-app",
        build: { context: "." },
        ports: ["3000:3000"],
      },
      migrate: { image: "orig-app", build: { context: "." } },
      db: { image: "postgres:16", ports: ["5432:5432"] },
      redis: { image: "redis:7", ports: ["6379:6379"] },
      worker: {
        image: "orig-worker",
        build: { context: ".", dockerfile: "docker/worker.Dockerfile" },
        ports: ["3100:3100"],
        network_mode: "host",
        depends_on: { redis: { condition: "service_healthy" } },
      },
    },
  };
}

describe("sealCompose without the jobs leg", () => {
  it("drops redis and worker and keeps the other services", () => {
    const names = Object.keys(
      sealCompose(smallCompose(), baseOptions).services,
    );
    assert.equal(names.includes("redis"), false);
    assert.equal(names.includes("worker"), false);
    for (const kept of ["app", "migrate", "db"]) {
      assert.ok(names.includes(kept), kept);
    }
  });

  it("adds relay, sink, canary and capture", () => {
    const names = Object.keys(
      sealCompose(smallCompose(), baseOptions).services,
    );
    for (const added of ["relay", "sink", "canary", "capture"]) {
      assert.ok(names.includes(added), added);
    }
  });
});

describe("sealCompose with the jobs leg", () => {
  it("keeps redis and worker", () => {
    const { services } = sealCompose(smallCompose(), withJobs);
    assert.ok("redis" in services);
    assert.ok("worker" in services);
  });

  it("seals redis and worker on the sealed network with the resolver as DNS", () => {
    const { services } = sealCompose(smallCompose(), withJobs);
    for (const name of ["redis", "worker"]) {
      assert.deepStrictEqual(services[name].networks, ["sealed"], name);
      assert.deepStrictEqual(services[name].dns, ["172.30.0.53"], name);
    }
  });

  it("removes build, ports and network_mode from redis and worker", () => {
    const { services } = sealCompose(smallCompose(), withJobs);
    for (const name of ["redis", "worker"]) {
      assert.equal(services[name].build, undefined, name);
      assert.equal(services[name].ports, undefined, name);
      assert.equal(services[name].network_mode, undefined, name);
    }
  });

  it("takes the worker image from workerImage and not from the app image", () => {
    const { services } = sealCompose(smallCompose(), withJobs);
    assert.equal(services.worker.image, "worker:check");
  });

  it("keeps the app and migrate images on the app image", () => {
    const { services } = sealCompose(smallCompose(), withJobs);
    assert.equal(services.app.image, "app:check");
    assert.equal(services.migrate.image, "app:check");
  });

  it("leaves the redis image and the db image untouched", () => {
    const { services } = sealCompose(smallCompose(), withJobs);
    assert.equal(services.redis.image, "redis:7");
    assert.equal(services.db.image, "postgres:16");
    assert.deepStrictEqual(services.db.networks, ["sealed"]);
    assert.deepStrictEqual(services.db.dns, ["172.30.0.53"]);
    assert.equal(services.db.ports, undefined);
  });

  it("keeps worker dependencies", () => {
    const { services } = sealCompose(smallCompose(), withJobs);
    assert.deepStrictEqual(services.worker.depends_on, {
      redis: { condition: "service_healthy" },
    });
  });

  it("still adds relay, sink, canary and capture", () => {
    const names = Object.keys(sealCompose(smallCompose(), withJobs).services);
    for (const added of ["relay", "sink", "canary", "capture"]) {
      assert.ok(names.includes(added), added);
    }
  });

  it("does not mutate the input compose", () => {
    const compose = smallCompose();
    sealCompose(compose, withJobs);
    assert.deepStrictEqual(compose, smallCompose());
  });
});

describe("sealCompose with the jobs leg on the repository compose", () => {
  const repositoryCompose = (): ComposeFile =>
    parse(
      readFileSync(
        new URL("../../../../docker-compose.selfhost.yml", import.meta.url),
        "utf8",
      ),
    ) as ComposeFile;

  it("keeps redis and worker sealed with no build or ports", () => {
    const { services } = sealCompose(repositoryCompose(), withJobs);
    for (const name of ["redis", "worker"]) {
      assert.deepStrictEqual(services[name].networks, ["sealed"], name);
      assert.deepStrictEqual(services[name].dns, ["172.30.0.53"], name);
      assert.equal(services[name].build, undefined, name);
      assert.equal(services[name].ports, undefined, name);
    }
    assert.equal(services.worker.image, "worker:check");
  });

  it("drops redis and worker when the jobs leg is off", () => {
    const { services } = sealCompose(repositoryCompose(), baseOptions);
    assert.equal("redis" in services, false);
    assert.equal("worker" in services, false);
  });
});
