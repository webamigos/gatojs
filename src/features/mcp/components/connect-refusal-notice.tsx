import { useTranslations } from "next-intl";
import type { ConnectRefusal } from "../contracts/connect.types";
import { connectRefusalKey } from "./connect-error";
import { ConnectNotice } from "./connect-notice";
import { GoToAppLink } from "./go-to-app-link";

export function ConnectRefusalNotice({ refusal }: { refusal: ConnectRefusal }) {
  const t = useTranslations("mcp");
  return (
    <ConnectNotice
      title={t("consent-title")}
      message={t(connectRefusalKey(refusal))}
      action={<GoToAppLink />}
    />
  );
}
