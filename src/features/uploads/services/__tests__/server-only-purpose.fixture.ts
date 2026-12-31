import type {
  ModuleDef,
  ModuleUploadPurpose,
} from "@/shared/lib/modules/define-module";

const REPORT_FILE: ModuleUploadPurpose = {
  key: "report-file",
  mimeTypes: ["application/pdf"],
  maxBytes: 10_485_760,
  visibility: "server",
};

const purposes: ModuleUploadPurpose[] = [REPORT_FILE];

const TEST_REPORTS: ModuleDef = {
  key: "test-reports",
  nav: [],
  routePrefixes: [],
  uploadPurposes: purposes,
};

export function declareReportFile(): void {
  purposes.splice(0, purposes.length, REPORT_FILE);
}

export function removeReportFile(): void {
  purposes.length = 0;
}

export function openReportFileToTheOrganization(): void {
  purposes.splice(0, purposes.length, {
    ...REPORT_FILE,
    visibility: "organization",
  });
}

export function withReportFile<T extends { modules: readonly ModuleDef[] }>(
  original: T,
) {
  return { ...original, modules: [...original.modules, TEST_REPORTS] };
}
