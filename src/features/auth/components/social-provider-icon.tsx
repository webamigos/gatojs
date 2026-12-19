import type { ReactNode } from "react";

const ICON_PROPS = {
  "aria-hidden": true,
  width: 18,
  height: 18,
  viewBox: "0 0 24 24",
  focusable: false,
} as const;

function GoogleIcon() {
  return (
    <svg {...ICON_PROPS}>
      <path
        fill="#4285F4"
        d="M23 12.27c0-.8-.07-1.56-.2-2.27H12v4.3h6.17a5.28 5.28 0 0 1-2.29 3.46v2.87h3.7C21.74 18.6 23 15.7 23 12.27z"
      />
      <path
        fill="#34A853"
        d="M12 23.5c3.1 0 5.7-1.03 7.58-2.8l-3.7-2.87c-1.03.69-2.35 1.1-3.88 1.1-2.98 0-5.5-2.01-6.4-4.72H1.78v2.97A11.5 11.5 0 0 0 12 23.5z"
      />
      <path
        fill="#FBBC05"
        d="M5.6 14.2a6.9 6.9 0 0 1 0-4.4V6.83H1.78a11.5 11.5 0 0 0 0 10.34L5.6 14.2z"
      />
      <path
        fill="#EA4335"
        d="M12 5.08c1.69 0 3.2.58 4.39 1.72l3.29-3.29C17.7 1.65 15.1.5 12 .5 7.5.5 3.62 3.08 1.78 6.83L5.6 9.8C6.5 7.09 9.02 5.08 12 5.08z"
      />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg {...ICON_PROPS} fill="currentColor">
      <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.16-1.18 3.16-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5z" />
    </svg>
  );
}

function MicrosoftIcon() {
  return (
    <svg {...ICON_PROPS}>
      <path fill="#F25022" d="M2 2h9.5v9.5H2z" />
      <path fill="#7FBA00" d="M12.5 2H22v9.5h-9.5z" />
      <path fill="#00A4EF" d="M2 12.5h9.5V22H2z" />
      <path fill="#FFB900" d="M12.5 12.5H22V22h-9.5z" />
    </svg>
  );
}

function NeutralIcon() {
  return (
    <svg
      {...ICON_PROPS}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </svg>
  );
}

const ICONS: Readonly<Record<string, () => ReactNode>> = {
  google: GoogleIcon,
  github: GitHubIcon,
  microsoft: MicrosoftIcon,
};

export function SocialProviderIcon({ providerId }: { providerId: string }) {
  const Icon = Object.hasOwn(ICONS, providerId)
    ? ICONS[providerId]
    : NeutralIcon;
  return <Icon />;
}
