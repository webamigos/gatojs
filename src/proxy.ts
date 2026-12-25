import { statSync } from "node:fs";
import path from "node:path";
import createMiddleware from "next-intl/middleware";
import gatoConfig from "@/gato.config";
import projectProxyHooks from "@/gato.proxy";
import { publicFiles } from "@/public-files.generated";
import { createGatoProxy } from "@/shared/lib/proxy/gato-proxy";
import { routing } from "./i18n/routing";

const development = process.env.NODE_ENV === "development";
const publicDirectory = path.join(process.cwd(), "public");

function isFileInDirectory(directory: string, pathname: string): boolean {
  const file = path.join(directory, pathname);
  if (!file.startsWith(`${directory}${path.sep}`)) {
    return false;
  }
  try {
    return statSync(file).isFile();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== undefined) {
      return false;
    }
    throw error;
  }
}

export default createGatoProxy({
  intl: createMiddleware(routing),
  hooks: projectProxyHooks,
  config: gatoConfig,
  development,
  publicFiles,
  ...(development
    ? {
        onDisk: (pathname: string) =>
          isFileInDirectory(publicDirectory, pathname),
      }
    : {}),
});

export const config = {
  matcher: [
    "/((?!api(?:/|$)|_next/|_vercel|favicon\\.ico$|robots\\.txt$|sitemap[^/]*\\.xml$|manifest\\.(?:json|webmanifest)$|(?:icon|apple-icon|opengraph-image|twitter-image)\\d*\\.[a-z0-9]+$|\\.well-known/oauth-(?:protected-resource|authorization-server)(?:/|$)).*)",
  ],
};
