import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";

const EXAMPLE = path.resolve(import.meta.dirname, "..");
const START_LIMIT_MS = 20_000;
const LISTENING = /running on (http:\/\/127\.0\.0\.1:\d+)/;

export interface Example {
  url: string;
  output(): string;
  stop(): Promise<void>;
}

export interface Arrived {
  method: string | undefined;
  url: string | undefined;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

export interface LocalServer {
  url: string;
  arrivals: Arrived[];
  stop(): Promise<void>;
}

function listeningUrl(
  child: ChildProcess,
  output: () => string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const fail = (problem: string) =>
      reject(new Error(`The example ${problem}:\n${output()}`));
    const timer = setTimeout(
      () => fail("did not start in time"),
      START_LIMIT_MS,
    );
    child.once("error", (error) => fail(error.message));
    child.once("exit", (code) => {
      clearTimeout(timer);
      fail(`stopped with code ${code}`);
    });
    child.stderr?.on("data", () => {
      const url = LISTENING.exec(output())?.[1];
      if (url !== undefined) {
        clearTimeout(timer);
        resolve(url);
      }
    });
  });
}

export async function startExample(secret: string): Promise<Example> {
  execFileSync("uv", ["sync", "--locked", "--quiet"], { cwd: EXAMPLE });
  const data = mkdtempSync(path.join(os.tmpdir(), "service-example-"));
  const child = spawn(
    path.join(EXAMPLE, ".venv/bin/uvicorn"),
    ["client_app:app", "--app-dir", "tests", "--port", "0"],
    {
      cwd: EXAMPLE,
      env: {
        NODE_ENV: "test",
        PATH: process.env.PATH,
        PYTHONPATH: EXAMPLE,
        PYTHONDONTWRITEBYTECODE: "1",
        REPORTS_SERVICE_SECRET: secret,
        REPORTS_DATABASE: path.join(data, "test.db"),
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  let text = "";
  const collect = (chunk: Buffer) => {
    text += chunk.toString("utf8");
  };
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  const output = () => text;

  return {
    url: await listeningUrl(child, output),
    output,
    stop: () =>
      new Promise((resolve) => {
        const finish = () => {
          rmSync(data, { recursive: true, force: true });
          resolve();
        };
        if (child.exitCode !== null) {
          finish();
          return;
        }
        child.once("exit", finish);
        child.kill("SIGKILL");
      }),
  };
}

export async function startLocalServer(
  answer: (arrived: Arrived, response: http.ServerResponse) => void,
): Promise<LocalServer> {
  const arrivals: Arrived[] = [];
  const server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const arrived = {
        method: request.method,
        url: request.url,
        headers: request.headers,
        body: Buffer.concat(chunks),
      };
      arrivals.push(arrived);
      answer(arrived, response);
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    arrivals,
    stop: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
