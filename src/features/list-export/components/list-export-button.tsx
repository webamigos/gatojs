import { EXPORT_FORMATS, ListExportError } from "@/shared/lib/list/list-export";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import { findListExport } from "../registry";
import { mayExport } from "../services/may-export";
import { ListExportMenu } from "./list-export-menu";

export async function ListExportButton({ exportKey }: { exportKey: string }) {
  if (!isModuleEnabled("list-export")) {
    return null;
  }
  const definition = await findListExport(exportKey);
  if (definition === null) {
    throw new ListExportError(`There is no export ${exportKey}`);
  }
  return (await mayExport(definition)) ? (
    <ListExportMenu
      exportKey={exportKey}
      formats={definition.formats ?? EXPORT_FORMATS}
    />
  ) : null;
}
