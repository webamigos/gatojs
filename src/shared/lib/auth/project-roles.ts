import gatoConfig from "@/gato.config";
import { modules } from "@/modules.data.generated";
import { buildRoleCatalog, type RoleCatalog } from "./role-catalog";

export const roleCatalog: RoleCatalog = buildRoleCatalog({
  config: gatoConfig,
  modules,
});
