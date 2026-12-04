import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import {
  createBasicAuthGuard,
  type BasicAuthGuard,
} from "./dashboard/basic-auth";
import type { DashboardHandler } from "./dashboard/mount";
import type { WorkerDashboardOptions } from "./dashboard/options";

const DASHBOARD_PREFIX = "/admin/queues";

function isDashboardPath(url: string | undefined): boolean {
  const pathname = (url ?? "").split("?")[0];
  return (
    pathname === DASHBOARD_PREFIX || pathname.startsWith(`${DASHBOARD_PREFIX}/`)
  );
}

export interface WorkerHttpOptions {
  port: number;
  host?: string;
  dashboard?: WorkerDashboardOptions;
}

export interface WorkerHttpServer {
  port: number;
  markUnhealthy(): void;
  close(): Promise<void>;
}

export function startWorkerHttp(
  options: WorkerHttpOptions,
): Promise<WorkerHttpServer> {
  let healthy = true;
  const dashboard = options.dashboard;
  const guard =
    dashboard === undefined
      ? undefined
      : createBasicAuthGuard({
          user: dashboard.user,
          password: dashboard.password,
        });
  let dashboardHandler: Promise<DashboardHandler> | undefined;

  function handleDashboard(
    request: IncomingMessage,
    response: ServerResponse,
    enabled: { options: WorkerDashboardOptions; guard: BasicAuthGuard },
  ): void {
    const verdict = enabled.guard.check(
      request.headers.authorization,
      request.socket.remoteAddress ?? "unknown",
    );
    if (verdict.status === "unauthorized") {
      response.writeHead(401, {
        "content-type": "text/plain",
        "www-authenticate": 'Basic realm="jobs"',
      });
      response.end("unauthorized");
      return;
    }
    if (verdict.status === "locked") {
      response.writeHead(429, {
        "content-type": "text/plain",
        "retry-after": String(verdict.retryAfterSeconds),
      });
      response.end("too many failed attempts");
      return;
    }
    dashboardHandler ??= import("./dashboard/mount").then(
      ({ createDashboardHandler }) => createDashboardHandler(enabled.options),
    );
    dashboardHandler.then(
      (handler) => handler(request, response),
      () => {
        response.writeHead(500, { "content-type": "text/plain" });
        response.end("dashboard unavailable");
      },
    );
  }

  const server: Server = createServer((request, response) => {
    if (request.method === "GET" && request.url === "/health") {
      response.writeHead(healthy ? 200 : 503, {
        "content-type": "text/plain",
      });
      response.end(healthy ? "ok" : "unhealthy");
      return;
    }
    if (
      dashboard !== undefined &&
      guard !== undefined &&
      isDashboardPath(request.url)
    ) {
      handleDashboard(request, response, { options: dashboard, guard });
      return;
    }
    response.writeHead(404, { "content-type": "text/plain" });
    response.end("not found");
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, options.host, () => {
      server.off("error", reject);
      resolve({
        port: (server.address() as AddressInfo).port,
        markUnhealthy() {
          healthy = false;
        },
        close() {
          return new Promise((done, fail) => {
            server.close((error) => (error ? fail(error) : done()));
            server.closeAllConnections();
          });
        },
      });
    });
  });
}
