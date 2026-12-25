import { NextResponse } from "next/server";
import { closeWhenCallerLeaves } from "@/features/uploads/services/close-when-caller-leaves";
import { readUploadForDownload } from "@/features/uploads/services/read-upload";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!isModuleEnabled("uploads")) {
    return new NextResponse(null, { status: 404 });
  }
  const { id } = await params;
  const result = await readUploadForDownload(id);
  if (result.status === 404) {
    return new NextResponse(null, { status: 404 });
  }
  const response = new NextResponse(result.body, {
    status: 200,
    headers: result.headers,
  });
  closeWhenCallerLeaves(result.body, request.signal);
  return response;
}
