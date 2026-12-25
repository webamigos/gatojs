import { NextResponse } from "next/server";
import { createRawUpload } from "@/features/uploads/services/commands/create-upload";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!isModuleEnabled("uploads")) {
    return new NextResponse(null, { status: 404 });
  }
  const { body, status } = await createRawUpload(request);
  return body
    ? NextResponse.json(body, { status })
    : new NextResponse(null, { status });
}
