export interface ThrownSummary {
  name: string;
  message: string;
}

const UNREADABLE_THROWN: ThrownSummary = {
  name: "Error",
  message: "[unreadable thrown value]",
};

const UNCOPYABLE = "[uncopyable]";

export function summarizeThrown(error: unknown): ThrownSummary {
  try {
    return error instanceof Error
      ? { name: String(error.name), message: String(error.message) }
      : { name: "Error", message: String(error) };
  } catch {
    return UNREADABLE_THROWN;
  }
}

export function snapshot(value: unknown): unknown {
  try {
    return structuredClone(value);
  } catch {
    return UNCOPYABLE;
  }
}
