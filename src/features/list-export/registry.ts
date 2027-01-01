import { moduleListExports } from "@/modules.generated";
import {
  ListExportError,
  type ListExport,
} from "@/shared/lib/list/list-export";
import type { ModuleEntry } from "@/shared/lib/modules/gato-config";

type ListExportsLoader = ModuleEntry<{
  load: () => Promise<{ listExports: readonly unknown[] }>;
}>;

const loaders: readonly ListExportsLoader[] = moduleListExports;

export async function findListExport(
  key: string,
): Promise<ListExport<unknown> | null> {
  const loader = loaders.find(({ module }) => module === key.split(".")[0]);
  if (loader === undefined) {
    return null;
  }
  const { listExports } = await loader.value.load();
  // WHY: each export has its own type of a row, and only its own columns read these rows.
  const definitions = listExports as readonly ListExport<unknown>[];
  const foreign = definitions.find(
    ({ source }) => source.module !== loader.module,
  );
  if (foreign !== undefined) {
    throw new ListExportError(
      `The export ${foreign.key} is in the module ${loader.module}, but its list is of another module`,
    );
  }
  const keys = definitions.map((definition) => definition.key);
  const repeated = keys.find((known, index) => keys.indexOf(known) !== index);
  if (repeated !== undefined) {
    throw new ListExportError(`Two exports have the key ${repeated}`);
  }
  return definitions.find((definition) => definition.key === key) ?? null;
}
