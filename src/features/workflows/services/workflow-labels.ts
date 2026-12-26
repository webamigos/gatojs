import { getTranslations } from "next-intl/server";
import type { Workflow } from "../define-workflow";

export async function workflowLabels({
  module,
}: Pick<Workflow, "module">): Promise<(labelKey: string) => string> {
  const t = await getTranslations(module);
  return (labelKey) => t(labelKey);
}
