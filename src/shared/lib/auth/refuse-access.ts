import { notFound } from "next/navigation";
import { ModuleAccessDeniedError } from "./module-access-denied-error";
import { currentRequestPrincipal } from "./request-principal";

export function refuseAccess(key: string): never {
  if (currentRequestPrincipal() !== null) {
    throw new ModuleAccessDeniedError(key);
  }
  notFound();
}
