import { isAppState, type AppState } from "../effective-value";
import type { FlagTransaction } from "./save-flag-change";

export interface AppValue {
  state: "default" | AppState;
  note: string | null;
}

export const NO_APP_VALUE: AppValue = { state: "default", note: null };

export async function readAppValue(
  tx: FlagTransaction,
  key: string,
): Promise<AppValue> {
  const saved = await tx.featureFlagValue.findUnique({
    where: { key },
    select: { state: true, note: true },
  });
  return saved !== null && isAppState(saved.state)
    ? { state: saved.state, note: saved.note }
    : NO_APP_VALUE;
}
