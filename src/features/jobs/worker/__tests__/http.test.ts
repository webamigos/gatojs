// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { startWorkerHttp, type WorkerHttpServer } from "../http";

let server: WorkerHttpServer | undefined;

async function start(): Promise<WorkerHttpServer> {
  server = await startWorkerHttp({ port: 0, host: "127.0.0.1" });
  return server;
}

function url(target: WorkerHttpServer, path: string): string {
  return `http://127.0.0.1:${target.port}${path}`;
}

afterEach(async () => {
  await server?.close();
  server = undefined;
});

describe("worker HTTP server", () => {
  it("listens on a real port when asked for port 0", async () => {
    const target = await start();

    expect(target.port).toBeGreaterThan(0);
  });

  it("answers GET /health with 200 ok while healthy", async () => {
    const target = await start();

    const response = await fetch(url(target, "/health"));

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
  });

  it("answers GET /health with 503 after markUnhealthy()", async () => {
    const target = await start();
    await fetch(url(target, "/health"));

    target.markUnhealthy();
    const response = await fetch(url(target, "/health"));

    expect(response.status).toBe(503);
  });

  it("stays unhealthy after a second markUnhealthy()", async () => {
    const target = await start();

    target.markUnhealthy();
    target.markUnhealthy();

    expect((await fetch(url(target, "/health"))).status).toBe(503);
  });

  it.each(["/other", "/", "/healthz", "/health/x"])(
    "answers GET %s with 404",
    async (path) => {
      const target = await start();

      expect((await fetch(url(target, path))).status).toBe(404);
    },
  );

  it("stops accepting connections after close()", async () => {
    const target = await start();
    const address = url(target, "/health");

    await target.close();
    server = undefined;

    await expect(fetch(address)).rejects.toThrow();
  });

  it("answers POST /health with 404", async () => {
    const target = await start();

    const response = await fetch(url(target, "/health"), { method: "POST" });

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("not found");
  });

  it("answers 503 unhealthy as text/plain after markUnhealthy()", async () => {
    const target = await start();
    target.markUnhealthy();

    const response = await fetch(url(target, "/health"));

    expect(response.status).toBe(503);
    expect(response.headers.get("content-type")).toBe("text/plain");
    expect(await response.text()).toBe("unhealthy");
  });

  it("answers 200 ok as text/plain while healthy", async () => {
    const target = await start();

    const response = await fetch(url(target, "/health"));

    expect(response.headers.get("content-type")).toBe("text/plain");
    expect(await response.text()).toBe("ok");
  });

  it("rejects when the port is already taken", async () => {
    const first = await start();

    await expect(
      startWorkerHttp({ port: first.port, host: "127.0.0.1" }),
    ).rejects.toMatchObject({ code: "EADDRINUSE" });
  });
});
