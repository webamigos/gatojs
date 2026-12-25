import { parseJson, type ParsedResponse } from "./response-body";
import { errorCodeIn } from "./response-error";

export type StreamMessage =
  | { kind: "event"; value: unknown }
  | { kind: "result"; value: unknown }
  | { kind: "error"; code: string };

const MISMATCH = { ok: false, problem: "schema-mismatch" } as const;

function onlyEntryOf(json: unknown): [string, unknown] | undefined {
  if (typeof json !== "object" || json === null) {
    return undefined;
  }

  const [entry, ...others] = Object.entries(json);
  return others.length === 0 ? entry : undefined;
}

export function parseMessage(line: Buffer): ParsedResponse<StreamMessage> {
  const json = parseJson(line);
  if (!json.ok) {
    return json;
  }

  const [kind, value] = onlyEntryOf(json.value) ?? [];
  if (kind === "event" || kind === "result") {
    return { ok: true, value: { kind, value } };
  }

  const code = kind === "error" ? errorCodeIn(json.value) : undefined;
  return code === undefined
    ? MISMATCH
    : { ok: true, value: { kind: "error", code } };
}
