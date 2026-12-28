import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DuplicatesPage } from "./DuplicatesPage";

vi.mock("@/shared/ipc/client", () => ({
  isTauriRuntime: () => false,
  ipcClient: {
    listDuplicateGroups: vi.fn().mockResolvedValue([
      {
        blobHash: "abc123",
        sizeBytes: 2048,
        itemCount: 2,
        logicalDuplicateBytes: 2048,
        items: [
          {
            id: "s1",
            displayName: "shot-1.png",
            blobHash: "abc123",
            format: "png",
            width: 100,
            height: 100,
            sizeBytes: 2048,
            importedAt: 1700000000000,
            capturedAt: null,
            favorite: false,
            note: "",
            categoryId: null,
            categoryName: null,
            tags: [],
            ocrStatus: "completed",
            qrCount: 0,
            deletedAt: null,
            revision: 1,
          },
          {
            id: "s2",
            displayName: "shot-2.png",
            blobHash: "abc123",
            format: "png",
            width: 100,
            height: 100,
            sizeBytes: 2048,
            importedAt: 1700000001000,
            capturedAt: null,
            favorite: false,
            note: "",
            categoryId: null,
            categoryName: null,
            tags: [],
            ocrStatus: "completed",
            qrCount: 0,
            deletedAt: null,
            revision: 1,
          },
        ],
      },
    ]),
    listSimilarGroups: vi.fn().mockResolvedValue([]),
    addTag: vi.fn().mockResolvedValue({ id: "t1", name: "ui", count: 1 }),
    moveToTrash: vi.fn().mockResolvedValue(2),
    createCollection: vi.fn(),
    addToCollection: vi.fn(),
  },
}));

describe("DuplicatesPage", () => {
  it("renders exact duplicate group, selects group, and displays batch toolbar", async () => {
    render(<DuplicatesPage refreshToken={0} onChanged={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText("2 identical copies")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Select group" }));
    expect(screen.getByText("2 selected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply tag" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Group" })).toBeInTheDocument();
  });

  it("switches to Possibly similar tab and renders empty state", async () => {
    render(<DuplicatesPage refreshToken={0} onChanged={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Possibly similar" }));
    await waitFor(() => {
      expect(screen.getByText("No visually similar groups found")).toBeInTheDocument();
    });
  });
});
