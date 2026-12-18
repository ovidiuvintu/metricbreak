import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { investigationApi } from "./investigationApi";
import { useActiveInvestigationBookmarks } from "./useActiveInvestigationBookmarks";

vi.mock("./investigationApi", () => ({
  investigationApi: { listBookmarks: vi.fn() },
}));

const bookmark = {
  bookmarkId: "b1",
  investigationId: "inv",
  sampleSequence: 10,
  timestampNanoseconds: 0,
  title: "Hit",
  annotation: null,
  createdAtUtc: "",
  modifiedAtUtc: "",
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(investigationApi.listBookmarks).mockResolvedValue({ bookmarks: [bookmark] });
});

describe("useActiveInvestigationBookmarks", () => {
  it("loads saved bookmarks for an investigation without a project", async () => {
    const { result } = renderHook(() => useActiveInvestigationBookmarks("pressure.csv", "inv", null));
    await waitFor(() => expect(result.current).toEqual([bookmark]));
    expect(investigationApi.listBookmarks).toHaveBeenCalledWith("inv", null);
  });

  it("loads saved bookmarks for a project investigation", async () => {
    const { result } = renderHook(() => useActiveInvestigationBookmarks("pressure.csv", "inv", "project"));
    await waitFor(() => expect(result.current).toEqual([bookmark]));
    expect(investigationApi.listBookmarks).toHaveBeenCalledWith("inv", "project");
  });

  it("clears bookmarks when no investigation is active", async () => {
    const { result } = renderHook(() => useActiveInvestigationBookmarks("pressure.csv", null, null));
    await waitFor(() => expect(result.current).toEqual([]));
    expect(investigationApi.listBookmarks).not.toHaveBeenCalled();
  });
});
