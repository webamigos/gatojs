export interface MailTemplateSample {
  id: string;
  file: string;
  exportName: string;
  props: Record<string, unknown>;
  shows: string[];
}

export const PROJECT_TEMPLATE: MailTemplateSample = {
  id: "probe.reminder",
  file: "src/features/jobs/worker/__tests__/project-mail-fixture.tsx",
  exportName: "projectReminderEmail",
  props: {
    tickets: ["Ticket 41 is late", "Ticket 42 is late"],
    url: "https://app.example.com/tickets",
  },
  shows: [
    "Ticket 41 is late",
    "Ticket 42 is late",
    'href="https://app.example.com/tickets"',
  ],
};

export const SHIPPED_TEMPLATES: readonly MailTemplateSample[] = [
  {
    id: "auth.email-verification",
    file: "src/shared/lib/mail/emails/email-verification.tsx",
    exportName: "emailVerificationEmail",
    props: { verifyUrl: "https://app.example.com/verify" },
    shows: [">intro<", 'href="https://app.example.com/verify"'],
  },
  {
    id: "auth.magic-link",
    file: "src/shared/lib/mail/emails/magic-link.tsx",
    exportName: "magicLinkEmail",
    props: { signInUrl: "https://app.example.com/magic", expiresInMinutes: 10 },
    shows: [">intro<", 'href="https://app.example.com/magic"'],
  },
  {
    id: "organizations.invitation",
    file: "src/shared/lib/mail/emails/organization-invitation.tsx",
    exportName: "organizationInvitationEmail",
    props: {
      organizationName: "Org A",
      acceptUrl: "https://app.example.com/accept",
    },
    shows: [">greeting<", 'href="https://app.example.com/accept"'],
  },
  {
    id: "auth.password-reset",
    file: "src/shared/lib/mail/emails/password-reset.tsx",
    exportName: "passwordResetEmail",
    props: { resetUrl: "https://app.example.com/reset" },
    shows: [">instruction<", 'href="https://app.example.com/reset"'],
  },
  {
    id: "auth.two-factor-changed",
    file: "src/shared/lib/mail/emails/two-factor-changed.tsx",
    exportName: "twoFactorChangedEmail",
    props: { change: "enabled", remaining: null, otherSessionsEnded: false },
    shows: [">enabled<", ">footer<"],
  },
  {
    id: "users.welcome",
    file: "src/shared/lib/mail/emails/welcome-set-password.tsx",
    exportName: "welcomeSetPasswordEmail",
    props: { resetUrl: "https://app.example.com/welcome" },
    shows: [">greeting<", 'href="https://app.example.com/welcome"'],
  },
  {
    id: "users.welcome-sign-in",
    file: "src/shared/lib/mail/emails/welcome-sign-in.tsx",
    exportName: "welcomeSignInEmail",
    props: { signInUrl: "https://app.example.com/sign-in" },
    shows: [">greeting<", 'href="https://app.example.com/sign-in"'],
  },
  {
    id: "users.impersonation-notice",
    file: "src/features/users/emails/impersonation-notice.tsx",
    exportName: "impersonationNoticeEmail",
    props: {
      organizationName: "Org A",
      startedAt: "27 Dec 2026, 10:00",
      latestEndAt: "27 Dec 2026, 11:00",
      actor: "administrator",
    },
    shows: [">signed-in<", ">session-end<"],
  },
  {
    id: "inquiries.confirmation",
    file: "src/features/inquiries/emails/confirmation.tsx",
    exportName: "confirmationEmail",
    props: { organization: "Org A" },
    shows: [">body<", ">not-you<"],
  },
  {
    id: "inquiries.new-inquiry",
    file: "src/features/inquiries/emails/new-inquiry.tsx",
    exportName: "newInquiryEmail",
    props: { url: "https://app.example.com/inquiries/1" },
    shows: [">body<", ">cta<", 'href="https://app.example.com/inquiries/1"'],
  },
  {
    id: "quotes.quote-answered",
    file: "src/features/quotes/emails/quote-answered.tsx",
    exportName: "quoteAnsweredEmail",
    props: {
      number: "Q/1/2027",
      answer: "accepted",
      url: "https://app.example.com/quotes/1",
    },
    shows: [">cta<", 'href="https://app.example.com/quotes/1"'],
  },
  {
    id: "webhooks.endpoint-disabled",
    file: "src/features/webhooks/emails/endpoint-disabled.tsx",
    exportName: "endpointDisabledEmail",
    props: {
      description: "Billing",
      host: "hooks.example.com",
      days: 5,
      error: "timeout",
      url: "https://app.example.com/webhooks/1",
    },
    shows: [">body<", 'href="https://app.example.com/webhooks/1"'],
  },
  {
    id: "workflows.waiting-digest",
    file: "src/features/workflows/emails/waiting-digest.tsx",
    exportName: "waitingDigestEmail",
    props: {
      total: 2,
      records: [
        {
          kind: "Invoice",
          label: "INV 7",
          days: 3,
          url: "https://app.example.com/invoices/7",
        },
      ],
      incomplete: true,
      listUrl: "https://app.example.com/waiting",
    },
    shows: [
      ">intro<",
      "INV 7",
      ">incomplete<",
      'href="https://app.example.com/invoices/7"',
      'href="https://app.example.com/waiting"',
      ">turn-off<",
    ],
  },
];
