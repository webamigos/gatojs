const MAX_CHARACTERS = 50_000;

type JsonObject = Record<string, unknown>;

export interface SerializedToolResult {
  text: string;
  value: JsonObject;
}

export class ToolResultTooLargeError extends Error {
  name = "ToolResultTooLargeError";

  constructor() {
    super(
      `The result has more than ${MAX_CHARACTERS} characters and could not be shortened to fit`,
    );
  }
}

function largestList(value: JsonObject): [string, unknown[]] | null {
  let largest: [string, unknown[]] | null = null;
  let mostCharacters = 0;
  for (const [field, list] of Object.entries(value)) {
    if (!Array.isArray(list) || list.length === 0) {
      continue;
    }
    const characters = JSON.stringify(list).length;
    if (characters > mostCharacters) {
      largest = [field, list];
      mostCharacters = characters;
    }
  }
  return largest;
}

function shortened(value: JsonObject): JsonObject {
  const largest = largestList(value);
  if (largest === null || largest[1].length === 1) {
    throw new ToolResultTooLargeError();
  }
  const [field, list] = largest;
  return {
    ...value,
    [field]: list.slice(0, Math.floor(list.length / 2)),
    ...("hasMore" in value ? { hasMore: true } : {}),
    truncated: true,
  };
}

export function serializeToolResult(result: object): SerializedToolResult {
  let text = JSON.stringify(result);
  let value = JSON.parse(text) as JsonObject;
  while (text.length > MAX_CHARACTERS) {
    value = shortened(value);
    text = JSON.stringify(value);
  }
  return { text, value };
}
