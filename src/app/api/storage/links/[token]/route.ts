import { answerLinkedRead, answerLinkedWrite } from "@/features/storage/api";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";

export const runtime = "nodejs";

type LinkContext = { params: Promise<{ token: string }> };

export async function GET(
  _request: Request,
  { params }: LinkContext,
): Promise<Response> {
  if (!isModuleEnabled("storage")) {
    return new Response(null, { status: 404 });
  }
  const { token } = await params;
  return answerLinkedRead(token);
}

export async function PUT(
  request: Request,
  { params }: LinkContext,
): Promise<Response> {
  if (!isModuleEnabled("storage")) {
    return new Response(null, { status: 404 });
  }
  const { token } = await params;
  return answerLinkedWrite(token, request);
}
