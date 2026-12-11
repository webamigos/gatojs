import { useTranslations } from "next-intl";
import type { Translate } from "../contracts/views/translate";

export function useTranslate(namespace: "modules" | "slots"): Translate {
  return useTranslations(namespace) as unknown as Translate;
}
