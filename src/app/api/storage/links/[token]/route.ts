import {
  answerLinkedRead,
  answerLinkedWrite,
} from "@/features/storage/link-route";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";

type LinkContext = { params: Promise<{ token: string }> };

export async function GET(
  request: Request,
  { params }: LinkContext,
): Promise<Response> {
  if (!isModuleEnabled("storage")) {
    return new Response(null, { status: 404 });
  }
  const { token } = await params;
  return answerLinkedRead(token, request.signal);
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
