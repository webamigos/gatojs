import { vi } from "vitest";
import type {
  InMemoryStorage,
  useInMemoryStorage,
} from "@/features/storage/testing";

type OpenStorage = ReturnType<typeof useInMemoryStorage>;
type Row = Record<string, unknown>;

const FOUR_MEBIBYTES = 4_194_304;

const CALENDAR_FORMAT = {
  mimeType: "text/calendar",
  extension: "ics",
  startsWith: "BEGIN:VCALENDAR",
};

const WORD =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const EXCEL =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const uploadModules = [
  { key: "storage", nav: [], routePrefixes: [] },
  {
    key: "uploads",
    nav: [],
    routePrefixes: [],
    uploadPurposes: [
      {
        key: "calendar",
        mimeTypes: [],
        textFormats: [CALENDAR_FORMAT],
        maxBytes: FOUR_MEBIBYTES,
        visibility: "organization",
      },
      {
        key: "calendar-or-pdf",
        mimeTypes: ["application/pdf"],
        textFormats: [CALENDAR_FORMAT],
        maxBytes: FOUR_MEBIBYTES,
        visibility: "organization",
      },
      {
        key: "table",
        mimeTypes: [],
        textFormats: [{ mimeType: "text/csv", extension: "csv" }],
        maxBytes: FOUR_MEBIBYTES,
        visibility: "organization",
      },
      {
        key: "tiny",
        mimeTypes: [],
        textFormats: [{ mimeType: "text/csv", extension: "csv" }],
        maxBytes: 10,
        visibility: "organization",
      },
      {
        key: "office",
        mimeTypes: [WORD, EXCEL],
        maxBytes: 8_388_608,
        visibility: "organization",
      },
      {
        key: "scan",
        mimeTypes: ["image/png", "application/pdf"],
        maxBytes: FOUR_MEBIBYTES,
        visibility: "organization",
      },
      {
        key: "photo",
        mimeTypes: ["image/png", "application/pdf"],
        maxBytes: 1_048_576,
        visibility: "public",
        resizeImage: { maxWidth: 1200 },
      },
    ],
  },
];

export function createUploadWorld() {
  const rows: Row[] = [];
  const auditEntries: unknown[] = [];
  const announced: unknown[] = [];
  const loggedErrors: unknown[][] = [];
  const failures = {
    insert: null as Error | null,
    session: null as Error | null,
  };
  const intl = {
    locale: "en" as "en" | "pl",
    failTranslations: false,
    translationCalls: 0,
  };
  const session = { value: null as unknown };
  const member = { role: null as string | null };
  const account = { banned: false, banExpires: null as Date | null };
  let opened: OpenStorage | undefined;

  const upload = {
    async create({ data }: { data: Row }) {
      if (failures.insert) {
        throw failures.insert;
      }
      rows.push(data);
      return data;
    },
  };

  const world = {
    rows,
    auditEntries,
    announced,
    loggedErrors,
    failures,
    intl,
    session,
    prisma: {
      member: {
        findFirst: async () =>
          member.role === null
            ? null
            : { role: member.role, organization: { timezone: null } },
      },
      organization: {
        findUnique: async ({ where }: { where: { id: string } }) => ({
          id: where.id,
          timezone: null,
        }),
      },
      user: { findUnique: async () => ({ ...account }) },
      upload,
      $transaction: async (work: (tx: unknown) => Promise<unknown>) =>
        work({ upload }),
    },
    logger: {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: (...args: unknown[]) => {
        loggedErrors.push(args);
      },
    },
    async serverRegistry() {
      const { events } = await import("@/features/uploads/events");
      return {
        gatoConfig: {},
        auditSinks: [],
        moduleCommandHooks: [],
        moduleSchedules: [],
        moduleEvents: [{ module: "uploads", value: events }],
        moduleJobs: [],
        jobRuntimes: [],
        moduleSubscribers: [
          {
            module: "probe",
            value: {
              "uploads.created": {
                id: "probe.plain",
                run: (event: unknown) => {
                  announced.push(event);
                },
              },
            },
          },
        ],
      };
    },
    signIn({
      userId = "user-1",
      organizationId = "org-a",
      userRole = "user",
      memberRole = "member",
      banned = false,
      banExpires = null,
    }: {
      userId?: string;
      organizationId?: string | null;
      userRole?: string;
      memberRole?: string | null;
      banned?: boolean;
      banExpires?: Date | null;
    } = {}): void {
      session.value = {
        user: { id: userId, role: userRole, banned, banExpires },
        session: { activeOrganizationId: organizationId },
      };
      account.banned = banned;
      account.banExpires = banExpires;
      member.role = memberRole;
    },
    signInAsServiceAccount(): void {
      world.signIn({ userRole: "superadmin", memberRole: null });
    },
    async readSession(): Promise<unknown> {
      if (failures.session) {
        throw failures.session;
      }
      return session.value;
    },
    signOut(): void {
      session.value = null;
    },
    open(storage: OpenStorage): void {
      rows.length = 0;
      auditEntries.length = 0;
      announced.length = 0;
      loggedErrors.length = 0;
      failures.insert = null;
      failures.session = null;
      intl.failTranslations = false;
      opened = storage;
      world.signIn();
    },
    close(): void {
      opened?.reset();
      opened = undefined;
    },
    storage(): InMemoryStorage {
      if (opened === undefined) {
        throw new Error("the upload world is not open");
      }
      return opened.storage;
    },
    traces() {
      return {
        objects: world.storage().keys(),
        rows,
        auditEntries,
        announced,
      };
    },
  };
  return world;
}

export type UploadWorld = ReturnType<typeof createUploadWorld>;

export const NO_TRACES = {
  objects: [],
  rows: [],
  auditEntries: [],
  announced: [],
};
