import { z } from "zod";
import { readProjectFile } from "./project-exceptions";

export const PROJECT_FILE = "data-scope.project.json";
export const PROJECT_SECTION = "withoutDataScope";
const MALFORMED = `${PROJECT_FILE} must be JSON like { "${PROJECT_SECTION}": { "<path>#<function>": "<reason>" } }`;

const UPLOADS = "src/features/uploads/services";

export const DATA_SCOPE_EXCEPTIONS: Readonly<Record<string, string>> = {
  [`${UPLOADS}/save-upload.ts#refusalBeforeWrite`]:
    "Checks that the id chosen by server code is free in the organization. It selects the id only and answers uploads.exists.",
  [`${UPLOADS}/store-upload.ts#isRecorded`]:
    "Looks for the row that this same call has just written, after a commit without an answer. It returns a boolean.",
  [`${UPLOADS}/delete-upload.ts#deleteRow`]:
    "Part of deleteUpload, which server code calls also from a job or for an API key, without a person. It checks the organization, and the caller decides who may delete.",
  [`${UPLOADS}/commands/upload-commands.ts#deleteUpload`]:
    "The permission uploads.delete-others decides, not the scope. A person who has it without uploads.view-all can delete a file by its id, and a member learns that a file with a known id exists. No data of the file is returned.",
  [`${UPLOADS}/open-upload.ts#openUpload`]:
    "Server code calls it also from a job or for an API key, without a person. It checks the organization, and the caller checks the record that owns the file first (D15).",
  [`${UPLOADS}/read-upload.ts#readUploadForDownload`]:
    "The link of a file checks the organization only, and a public file has no session (D15). A project with secret files serves them through its own route.",
  [`${UPLOADS}/jobs/delete-orphaned-uploads.ts#findOrphanKeysInNamespace`]:
    "The cleanup job has no person. It must know the key of every file of the organization, or it would delete a file that is in use.",
};

const projectFileSchema = z.strictObject({
  [PROJECT_SECTION]: z.record(z.string(), z.string()).default({}),
});

export function readDataScopeExceptions(source: string | null): {
  exceptions: ReadonlyMap<string, string>;
  problems: string[];
} {
  const projectFile = readProjectFile(projectFileSchema, source);
  return projectFile === null
    ? { exceptions: new Map(), problems: [MALFORMED] }
    : {
        exceptions: new Map(Object.entries(projectFile[PROJECT_SECTION])),
        problems: [],
      };
}
