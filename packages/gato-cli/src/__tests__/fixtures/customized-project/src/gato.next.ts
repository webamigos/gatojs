import type { ProjectNextConfig } from "./shared/lib/next-config/apply-project-next-config";

const projectNextConfig: ProjectNextConfig = (config) => ({
  ...config,
  poweredByHeader: false,
  images: { remotePatterns: [{ hostname: "images.example.com" }] },
});

export default projectNextConfig;
