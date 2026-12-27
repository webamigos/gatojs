import { describe, expect, it } from "vitest";
import en from "../i18n/en.json";
import pl from "../i18n/pl.json";
import auditLogsModule from "../module";

describe("the audit labels of an archive and a restore", () => {
  it("are declared by the module", () => {
    expect(auditLogsModule.auditActions).toEqual(
      expect.arrayContaining([
        { action: "record.archived", labelKey: "action-record-archived" },
        { action: "record.restored", labelKey: "action-record-restored" },
      ]),
    );
  });

  it("have texts in Polish and in English", () => {
    expect(pl).toMatchObject({
      "action-record-archived": "Przeniesienie do archiwum",
      "action-record-restored": "Przywrócenie z archiwum",
    });
    expect(en).toMatchObject({
      "action-record-archived": "Record archived",
      "action-record-restored": "Record restored",
    });
  });
});
