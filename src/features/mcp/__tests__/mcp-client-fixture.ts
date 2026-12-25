import { expect } from "vitest";
import { loadRoute, requestTo, type CallOptions } from "./mcp-route-fixture";

export const GENERATIONS = ["2026-07-28", "2025-06-18"] as const;
export type Generation = (typeof GENERATIONS)[number];

export interface RpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface RpcAnswer {
  jsonrpc: "2.0";
  id: unknown;
  result?: Record<string, unknown>;
  error?: RpcError;
}

export interface ToolAnswer {
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export interface ListedTool {
  name: string;
  title: string;
  description: string;
  annotations: Record<string, unknown>;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
}

type Params = Record<string, unknown>;

const NEW_CLIENT_META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "test", version: "1.0.0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

function requestOf(
  generation: Generation,
  method: string,
  params: Params,
  options: CallOptions,
): Request {
  const isNew = generation === "2026-07-28";
  const request = requestTo("POST", {
    ...options,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 7,
      method,
      params: isNew ? { ...params, _meta: NEW_CLIENT_META } : params,
    }),
  });
  request.headers.delete("mcp-name");
  request.headers.delete("mcp-method");
  request.headers.set("mcp-protocol-version", generation);
  if (isNew) {
    request.headers.set("mcp-method", method);
    if (typeof params.name === "string") {
      request.headers.set("mcp-name", params.name);
    }
  }
  return request;
}

export async function sendRpc(
  generation: Generation,
  method: string,
  params: Params,
  options: CallOptions,
): Promise<Response> {
  return (await loadRoute()).POST(
    requestOf(generation, method, params, options),
  );
}

export async function rpcAnswerOf(response: Response): Promise<RpcAnswer> {
  const text = await response.text();
  const data = /^data: (.+)$/m.exec(text)?.[1] ?? text;
  return JSON.parse(data) as RpcAnswer;
}

export async function askMcp(
  method: string,
  params: Params,
  options: CallOptions,
  generation: Generation = "2026-07-28",
): Promise<RpcAnswer> {
  return rpcAnswerOf(await sendRpc(generation, method, params, options));
}

export async function listedTools(
  token: string,
  generation?: Generation,
): Promise<ListedTool[]> {
  const { result } = await askMcp("tools/list", {}, { token }, generation);
  return (result as unknown as { tools: ListedTool[] }).tools;
}

export async function listedNames(
  token: string,
  generation?: Generation,
): Promise<string[]> {
  return (await listedTools(token, generation)).map(({ name }) => name).sort();
}

export function callTool(
  token: string,
  name: string,
  args: unknown = {},
  { generation, headers }: { generation?: Generation; headers?: Params } = {},
): Promise<RpcAnswer> {
  return askMcp(
    "tools/call",
    { name, arguments: args },
    { token, headers: headers as Record<string, string> },
    generation,
  );
}

export async function toolAnswer(
  ...call: Parameters<typeof callTool>
): Promise<ToolAnswer> {
  const { result, error } = await callTool(...call);
  expect(error).toBeUndefined();
  return result as unknown as ToolAnswer;
}
