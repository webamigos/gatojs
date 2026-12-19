import { legalConfig } from "./legal.config";
import {
  resolveLegalConfig,
  type ResolvedLegalConfig,
  type LegalConfigError,
} from "./legal-config";

export const legalSettings: {
  config: ResolvedLegalConfig;
  error: LegalConfigError | null;
} = resolveLegalConfig(legalConfig);
