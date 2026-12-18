import type { MailTransportDescriptor } from "@gatojs/env";
import {
  enabledModuleEntries,
  type GatoConfig,
} from "@/shared/lib/modules/gato-config";

type MailTransportEntry = {
  module: string;
  value: { id: string; detectFrom?: string };
};

export function mailTransportDescriptorsOf(
  entries: readonly MailTransportEntry[],
  config: GatoConfig,
): MailTransportDescriptor[] {
  const enabled = new Set(enabledModuleEntries(entries, config));
  return entries.map((entry) => {
    const descriptor: MailTransportDescriptor = {
      id: entry.value.id,
      module: entry.module,
      enabled: enabled.has(entry),
    };
    if (entry.value.detectFrom !== undefined) {
      descriptor.detectFrom = entry.value.detectFrom;
    }
    return descriptor;
  });
}
