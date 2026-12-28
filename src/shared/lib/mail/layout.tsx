import type { ReactNode } from "react";
import {
  Body,
  Button,
  Container,
  Head,
  Hr,
  Html,
  Img,
  Preview,
  Section,
  Text,
} from "@react-email/components";
import type { Locale } from "@/i18n/config";
import { currentMailLayout } from "./layout-store";

const FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

interface EmailLayoutProps {
  preview: string;
  locale: Locale;
  children?: ReactNode;
}

export function EmailLayout({ preview, locale, children }: EmailLayoutProps) {
  const { colors, logo, projectName, organizationName, footer } =
    currentMailLayout();
  return (
    <Html lang={locale}>
      <Head />
      <Preview>{preview}</Preview>
      <Body
        style={{
          backgroundColor: colors.background,
          fontFamily: FONT_FAMILY,
        }}
      >
        <Container
          style={{
            margin: "0 auto 64px",
            padding: "20px 0 48px",
            backgroundColor: colors.surface,
            borderTop: `4px solid ${colors.accent}`,
          }}
        >
          <Section style={{ padding: "0 48px" }}>
            {logo === null ? (
              <Text
                style={{ fontSize: 20, fontWeight: 700, color: colors.accent }}
              >
                {projectName}
              </Text>
            ) : (
              <Img
                src={logo.src}
                alt={logo.alt}
                width={logo.width}
                height={logo.height}
              />
            )}
            {organizationName === null ? null : (
              <Text style={{ fontSize: 14, color: colors.muted }}>
                {organizationName}
              </Text>
            )}
            <Hr style={{ margin: "20px 0", borderColor: colors.border }} />
            {children}
            <Hr style={{ margin: "20px 0", borderColor: colors.border }} />
            <Text
              style={{ fontSize: 12, lineHeight: "16px", color: colors.muted }}
            >
              {footer}
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

export function EmailText({
  tone = "body",
  children,
}: {
  tone?: "body" | "muted";
  children: ReactNode;
}) {
  const { colors } = currentMailLayout();
  return (
    <Text
      style={{
        fontSize: tone === "body" ? 16 : 14,
        lineHeight: tone === "body" ? "24px" : "20px",
        color: tone === "body" ? colors.text : colors.muted,
      }}
    >
      {children}
    </Text>
  );
}

export function EmailDivider() {
  const { colors } = currentMailLayout();
  return <Hr style={{ margin: "20px 0", borderColor: colors.border }} />;
}

export function EmailButton({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  const { colors } = currentMailLayout();
  return (
    <Button
      href={href}
      style={{
        display: "block",
        boxSizing: "border-box",
        width: "100%",
        padding: "10px",
        borderRadius: 5,
        backgroundColor: colors.accent,
        color: "#ffffff",
        fontSize: 16,
        fontWeight: 700,
        textAlign: "center",
        textDecoration: "none",
      }}
    >
      {children}
    </Button>
  );
}
