import type { z } from "zod";
import type { answerKindSchema } from "./answer.schemas";

export type AnswerKind = z.infer<typeof answerKindSchema>;

export interface SavedAnswer {
  answeredOn: string;
}

export interface AnswerDetails extends SavedAnswer {
  answer: AnswerKind;
  name: string | null;
  email: string | null;
  comment: string | null;
  consentText: string | null;
  recordedBy: string | null;
}
