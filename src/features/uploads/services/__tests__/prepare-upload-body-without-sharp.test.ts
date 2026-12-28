import { describe, expect, it, vi } from "vitest";

vi.mock("sharp", () => {
  throw new Error('Could not load the "sharp" module');
});

import type { ModuleUploadPurpose } from "@/shared/lib/modules/define-module";

const PNG = { mimeType: "image/png", extension: "png" };
const BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const photo: ModuleUploadPurpose = {
  key: "photo",
  mimeTypes: ["image/png"],
  maxBytes: 1_048_576,
  visibility: "organization",
};

describe("prepareUploadBody where sharp cannot be loaded", () => {
  it("returns an image of a purpose without resizeImage unchanged", async () => {
    const { prepareUploadBody } = await import("../prepare-upload-body");

    await expect(prepareUploadBody(BYTES, photo, PNG)).resolves.toEqual({
      bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      mimeType: "image/png",
      extension: "png",
    });
  });

  it("says that it cannot resize, and does not blame the image", async () => {
    const { prepareUploadBody } = await import("../prepare-upload-body");

    await expect(
      prepareUploadBody(
        BYTES,
        { ...photo, resizeImage: { maxWidth: 100 } },
        PNG,
      ),
    ).rejects.toMatchObject({
      name: "ResizeUnavailableError",
      message: "Images cannot be resized in this process",
      cause: expect.any(Error),
    });
  });
});
