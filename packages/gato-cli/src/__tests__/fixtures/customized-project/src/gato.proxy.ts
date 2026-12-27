import { NextResponse } from "next/server";
import { defineProxyHooks } from "@/shared/lib/proxy/proxy-hooks";

export default defineProxyHooks({
  before: (request) =>
    request.nextUrl.pathname === "/old-partners"
      ? NextResponse.redirect(new URL("/partners", request.url))
      : undefined,
  after: (_request, response) => {
    response.headers.set("x-partner-portal", "1");
  },
});
