import { findListExport } from "../registry";
import { ListExportButton } from "./list-export-button";

export default async function ListSlotButton({ list }: { list: string }) {
  return (await findListExport(list)) && <ListExportButton exportKey={list} />;
}
