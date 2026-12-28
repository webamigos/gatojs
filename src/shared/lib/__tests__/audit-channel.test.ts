// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { runInImportScope } from "@/shared/lib/import/import-scope";
import { runInJobScope } from "@/shared/lib/jobs/job-scope";
import {
  trackAudit,
  type AuditChannel,
  type AuditEvent,
  type AuditSink,
} from "../audit";

const EVENT: AuditEvent = {
  organizationId: "o1",
  actorUserId: "u1",
  action: "member.invited",
  entityType: "invitation",
};

function recordingSink() {
  const events: AuditEvent[] = [];
  const sink: AuditSink = async (event) => {
    events.push(event);
  };
  return { sink, events };
}

describe("trackAudit channel", () => {
  it("leaves the channel undefined outside a job", async () => {
    const { sink, events } = recordingSink();

    await trackAudit(EVENT, [sink]);

    expect(events[0]?.channel).toBeUndefined();
  });

  it("defaults the channel to SYSTEM inside a job", async () => {
    const { sink, events } = recordingSink();

    await runInJobScope(() => trackAudit(EVENT, [sink]));

    expect(events[0]?.channel).toBe("SYSTEM");
  });

  it("keeps an explicit API channel inside a job", async () => {
    const { sink, events } = recordingSink();

    await runInJobScope(() => trackAudit({ ...EVENT, channel: "API" }, [sink]));

    expect(events[0]?.channel).toBe("API");
  });

  it("keeps an explicit WEB channel inside a job", async () => {
    const { sink, events } = recordingSink();

    await runInJobScope(() => trackAudit({ ...EVENT, channel: "WEB" }, [sink]));

    expect(events[0]?.channel).toBe("WEB");
  });

  it("keeps an explicit API channel outside a job", async () => {
    const { sink, events } = recordingSink();

    await trackAudit({ ...EVENT, channel: "API" }, [sink]);

    expect(events[0]?.channel).toBe("API");
  });

  it("uses SYSTEM after an await inside a job", async () => {
    const { sink, events } = recordingSink();

    await runInJobScope(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      await trackAudit(EVENT, [sink]);
    });

    expect(events[0]?.channel).toBe("SYSTEM");
  });

  it("gives every sink the SYSTEM channel and the rest of the event untouched", async () => {
    const first = recordingSink();
    const second = recordingSink();

    await runInJobScope(() =>
      trackAudit({ ...EVENT, entityId: "e1", newData: { a: 1 } }, [
        first.sink,
        second.sink,
      ]),
    );

    const expected = {
      organizationId: "o1",
      actorUserId: "u1",
      action: "member.invited",
      entityType: "invitation",
      entityId: "e1",
      newData: { a: 1 },
      channel: "SYSTEM",
    };
    expect(first.events[0]).toEqual(expected);
    expect(second.events[0]).toEqual(expected);
  });

  it("defaults the channel to SYSTEM inside an import that is not a job", async () => {
    const { sink, events } = recordingSink();

    await runInImportScope({ dryRun: false }, () => trackAudit(EVENT, [sink]));

    expect(events).toEqual([
      {
        organizationId: "o1",
        actorUserId: "u1",
        action: "member.invited",
        entityType: "invitation",
        channel: "SYSTEM",
      },
    ]);
  });

  it("defaults the channel of an account entry to SYSTEM inside an import that is not a job", async () => {
    const { sink, events } = recordingSink();

    await runInImportScope({ dryRun: false }, () =>
      trackAudit(
        {
          organizationId: null,
          subjectUserId: "u2",
          actorUserId: "u1",
          action: "account.imported",
        },
        [sink],
      ),
    );

    expect(events).toEqual([
      {
        organizationId: null,
        subjectUserId: "u2",
        actorUserId: "u1",
        action: "account.imported",
        channel: "SYSTEM",
      },
    ]);
  });

  it.each(["API", "WEB"] as const)(
    "keeps an explicit %s channel inside an import that is not a job",
    async (channel) => {
      const { sink, events } = recordingSink();

      await runInImportScope({ dryRun: false }, () =>
        trackAudit({ ...EVENT, channel }, [sink]),
      );

      expect(events.map((event) => event.channel)).toEqual([channel]);
    },
  );

  it("leaves the channel undefined after an import", async () => {
    const { sink, events } = recordingSink();
    await runInImportScope({ dryRun: false }, async () => undefined);

    await trackAudit(EVENT, [sink]);

    expect(events).toHaveLength(1);
    expect(events[0]?.channel).toBeUndefined();
  });

  it("accepts SYSTEM as an AuditChannel value", () => {
    const channel: AuditChannel = "SYSTEM";
    const sink = vi.fn<AuditSink>(async () => undefined);

    expect(channel).toBe("SYSTEM");
    expect(sink).not.toHaveBeenCalled();
  });
});
