import type { PerLocale } from "@/i18n/per-locale";
import type { EmailColor, GatoBranding } from "./gato-config";

export interface ResolvedEmailLogo {
  src: string;
  alt: string;
  width: number;
  height: number;
}

export interface ResolvedEmailBranding {
  logo: ResolvedEmailLogo | null;
  colors: Record<EmailColor, string>;
  footer: PerLocale<string>;
}

export const DEFAULT_EMAIL_COLORS: Record<EmailColor, string> = {
  background: "#f6f9fc",
  surface: "#ffffff",
  text: "#525f7f",
  muted: "#8898aa",
  accent: "#1a1a2e",
  border: "#e6ebf1",
};

const RASTER_LOGO_EXTENSION = /\.(png|jpe?g|gif|webp)$/i;

function absoluteSrc(src: string, appUrl: string): string {
  return src.startsWith("/") ? `${appUrl.replace(/\/+$/, "")}${src}` : src;
}

function resolveLogo(
  branding: GatoBranding,
  appUrl: string,
): ResolvedEmailLogo | null {
  const logo =
    branding.email?.logo ??
    (branding.logo !== undefined &&
    RASTER_LOGO_EXTENSION.test(branding.logo.src)
      ? branding.logo
      : undefined);
  if (logo === undefined) {
    return null;
  }
  return {
    src: absoluteSrc(logo.src, appUrl),
    alt: logo.alt,
    width: logo.width,
    height: logo.height,
  };
}

export function resolveEmailBranding(
  branding: GatoBranding,
  appUrl: string,
): ResolvedEmailBranding {
  return {
    logo: resolveLogo(branding, appUrl),
    colors: { ...DEFAULT_EMAIL_COLORS, ...branding.email?.colors },
    footer: { ...branding.email?.footer },
  };
}
