import http from "node:http";
import type { AddressInfo } from "node:net";

export interface ReceivedRequest {
  method: string | undefined;
  url: string | undefined;
  headers: http.IncomingHttpHeaders;
  body: string;
}

export interface LocalServer {
  port: number;
  received: ReceivedRequest[];
  connectionCount: () => number;
  firstRequest: Promise<void>;
  firstSocketClosed: Promise<void>;
  stop: () => Promise<void>;
}

export async function startLocalServer(
  answer: (response: http.ServerResponse) => void,
  host = "127.0.0.1",
): Promise<LocalServer> {
  const received: ReceivedRequest[] = [];
  let connections = 0;
  const requestArrived = Promise.withResolvers<void>();
  const socketClosed = Promise.withResolvers<void>();

  const server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      received.push({
        method: request.method,
        url: request.url,
        headers: request.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      requestArrived.resolve();
      answer(response);
    });
  });
  server.on("connection", (socket) => {
    connections += 1;
    socket.on("close", () => socketClosed.resolve());
  });
  await new Promise<void>((resolve) => {
    server.listen(0, host, resolve);
  });

  return {
    port: (server.address() as AddressInfo).port,
    received,
    connectionCount: () => connections,
    firstRequest: requestArrived.promise,
    firstSocketClosed: socketClosed.promise,
    stop: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
