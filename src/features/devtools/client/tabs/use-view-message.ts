import { useTranslations } from "next-intl";
import type { ViewMessage } from "../../contracts/views/message";

export function useViewMessage(): (message: ViewMessage) => string {
  const t = useTranslations();
  return (message) => t(message.key, message.values);
}
