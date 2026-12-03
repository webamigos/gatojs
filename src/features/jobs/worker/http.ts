import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export interface WorkerHttpOptions {
  port: number;
  host?: string;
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
  const server: Server = createServer((request, response) => {
    if (request.method === "GET" && request.url === "/health") {
      response.writeHead(healthy ? 200 : 503, {
        "content-type": "text/plain",
      });
      response.end(healthy ? "ok" : "unhealthy");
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
