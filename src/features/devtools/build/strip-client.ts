import path from "node:path";
import type { NextConfig } from "next";

export const DEVTOOLS_CLIENT_SPECIFIER = "@/features/devtools/client";
export const DEVTOOLS_STUB_PATH = "./src/features/devtools/client/stub.tsx";

const EXACT_SPECIFIER_PATTERN = /^@\/features\/devtools\/client$/;

type WebpackHook = NonNullable<NextConfig["webpack"]>;

export function withDevtoolsStripped(
  config: NextConfig,
  rootDir: string,
): NextConfig {
  const previousWebpack = config.webpack;
  const webpack: WebpackHook = (webpackConfig, options) => {
    const prepared = previousWebpack
      ? previousWebpack(webpackConfig, options)
      : webpackConfig;
    prepared.plugins.push(
      new options.webpack.NormalModuleReplacementPlugin(
        EXACT_SPECIFIER_PATTERN,
        path.resolve(rootDir, DEVTOOLS_STUB_PATH),
      ),
    );
    return prepared;
  };
  return {
    ...config,
    turbopack: {
      ...config.turbopack,
      resolveAlias: {
        ...config.turbopack?.resolveAlias,
        [DEVTOOLS_CLIENT_SPECIFIER]: DEVTOOLS_STUB_PATH,
      },
    },
    webpack,
  };
}
