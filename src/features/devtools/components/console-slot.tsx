import { resolveTargetEnv } from "@gatojs/env";
import { getMessages } from "next-intl/server";
import { DevConsole } from "@/features/devtools/client";
import type { SlotContext } from "@/shared/lib/modules/slots";
import { bindRequestToSession } from "../services/attribution";
import { isDevtoolsEnabled } from "../services/enabled";

export default async function ConsoleSlot({ locale }: SlotContext<"app.root">) {
  if (process.env.NODE_ENV !== "development" || !isDevtoolsEnabled()) {
    return null;
  }
  await bindRequestToSession();
  return (
    <DevConsole
      targetEnv={resolveTargetEnv(process.env)}
      locale={locale}
      appMessages={await getMessages()}
    />
  );
}
