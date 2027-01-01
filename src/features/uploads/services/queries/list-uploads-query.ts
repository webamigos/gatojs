import "server-only";

import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import {
  rowsOfWindow,
  toOffsetPage,
  type OffsetWindow,
} from "@/shared/lib/list/offset-window";
import { prisma } from "@/shared/lib/prisma";
import type { UploadList } from "../../contracts/upload-list.schemas";
import { uploadScope } from "../upload-scope";

export async function listUploadsQuery(
  window: OffsetWindow,
): Promise<UploadList> {
  const context = await requireModuleAccess("uploads");
  const { organizationId } = context;
  const rows = await prisma.upload.findMany({
    ...rowsOfWindow(window),
    where: uploadScope.where(context, {
      organizationId,
      visibility: { not: "SERVER" },
    }),
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      fileName: true,
      mimeType: true,
      size: true,
      purpose: true,
      createdAt: true,
      uploadedBy: { select: { name: true } },
    },
  });
  const { items, hasMore } = toOffsetPage(rows, window);
  return {
    items: items.map(
      ({ fileName, mimeType, createdAt, uploadedBy, ...file }) => ({
        ...file,
        name: fileName,
        type: mimeType,
        createdAt: createdAt.toISOString(),
        uploadedBy: uploadedBy?.name ?? null,
      }),
    ),
    hasMore,
  };
}
