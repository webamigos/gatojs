import type { ModuleDef } from "@/shared/lib/modules/define-module";
import workflowsModule from "../module";
import { invoicePermissions } from "./invoice-access-fixture";
import { requestsModule } from "./requests-module-fixture";

// WHY: the generated list refuses roles with permissions of a module that it does not know.
export const invoiceModules: readonly ModuleDef[] = [
  workflowsModule,
  { ...requestsModule, permissions: invoicePermissions },
];
