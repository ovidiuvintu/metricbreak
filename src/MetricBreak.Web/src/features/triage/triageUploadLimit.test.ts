import { describe, expect, it } from "vitest";

import {
  MAX_TRIAGE_UPLOAD_BYTES,
  fitUpload,
  uploadLimitWarning,
} from "./triageUploadLimit";

const mb = 1024 * 1024;

describe("triage upload limit", () => {
  it("keeps files that fit and names the ones left out", () => {
    const files = [
      { name: "a.csv", size: 200 * mb },
      { name: "b.csv", size: 200 * mb },
      { name: "c.csv", size: 200 * mb },
    ];

    const { included, omitted } = fitUpload(files);

    expect(included.map((file) => file.name)).toEqual(["a.csv", "b.csv"]);
    expect(omitted.map((file) => file.name)).toEqual(["c.csv"]);
    expect(uploadLimitWarning(omitted)).toBe(
      "Triage can upload 512 MB at a time. Left out c.csv (200 MB).",
    );
  });

  it("skips a file larger than the limit and keeps a later file that fits", () => {
    const files = [
      { name: "huge.csv", size: MAX_TRIAGE_UPLOAD_BYTES + mb },
      { name: "small.csv", size: 2 * mb },
    ];

    const { included, omitted } = fitUpload(files);

    expect(included.map((file) => file.name)).toEqual(["small.csv"]);
    expect(uploadLimitWarning(omitted)).toBe(
      "Triage can upload 512 MB at a time. Left out huge.csv (513 MB).",
    );
  });
});
