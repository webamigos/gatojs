"use client";

import { useEffect, useState } from "react";
import type { PreviewTotalsInput } from "../contracts/quote.schemas";
import type { PreviewItem, TotalsPreview } from "../contracts/quote.types";
import { fetchPreview } from "./fetch-preview";

const WAIT_MS = 400;
const CONNECTION = "connection";

export type ItemFacts = ReadonlyMap<string, PreviewItem | null>;

interface PreviewQuestion {
  rowKeys: readonly string[];
  input: PreviewTotalsInput;
  isComplete: boolean;
}

interface ShownPreview {
  asked: string | null;
  totals: TotalsPreview["totals"];
  items: ItemFacts;
  code: string | undefined;
}

const NOTHING_YET: ShownPreview = {
  asked: null,
  totals: null,
  items: new Map(),
  code: undefined,
};

// WHY: the last facts of a product stay while the server counts again or refuses, so the row does
// not lose its unit and its price for a moment.
export function useTotalsPreview(
  questionFrom: (facts: ItemFacts) => PreviewQuestion | null,
) {
  const [shown, setShown] = useState(NOTHING_YET);
  const [attempt, setAttempt] = useState(0);
  const question = questionFrom(shown.items);
  const asked =
    question === null ? null : JSON.stringify({ ...question, attempt });

  useEffect(() => {
    if (asked === null) {
      return;
    }
    const { rowKeys, input } = JSON.parse(asked) as PreviewQuestion;
    const controller = new AbortController();
    const refuse = (code: string) =>
      setShown(({ items }) => ({ asked, totals: null, items, code }));

    async function count() {
      try {
        const answer = await fetchPreview(input, controller.signal);
        if (controller.signal.aborted) {
          return;
        }
        if (!answer.success) {
          refuse(answer.code);
          return;
        }
        const { items, totals } = answer.preview;
        setShown((before) => ({
          asked,
          totals,
          items: new Map([
            ...before.items,
            ...rowKeys.map((key, index) => [key, items[index]] as const),
          ]),
          code: undefined,
        }));
      } catch {
        if (!controller.signal.aborted) {
          refuse(CONNECTION);
        }
      }
    }

    const timer = setTimeout(() => void count(), WAIT_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [asked]);

  return {
    facts: shown.items,
    totals: question?.isComplete ? shown.totals : null,
    code: asked === shown.asked ? shown.code : undefined,
    isCounting: asked !== null && asked !== shown.asked,
    isConnectionLost: asked === shown.asked && shown.code === CONNECTION,
    retry: () => setAttempt((count) => count + 1),
  };
}
