import { useEffect, useState } from "react";
import { Copy, RefreshCw, Trash2 } from "lucide-react";
import { ScreenshotImage } from "@/shared/components/ScreenshotImage";
import { ipcClient } from "@/shared/ipc/client";
import type { DuplicateGroupDto, ScreenshotSummary } from "@/shared/ipc/types";
import { formatDateTime, formatFileSize } from "@/shared/lib/format";

interface SimilarGroup {
  anchorHash: string;
  maxDistance: number;
  itemCount: number;
  items: ScreenshotSummary[];
}

interface DuplicatesPageProps {
  refreshToken: number;
  onChanged: () => void;
}

export function DuplicatesPage({ refreshToken, onChanged }: DuplicatesPageProps) {
  const [mode, setMode] = useState<"exact" | "similar">("exact");
  const [groups, setGroups] = useState<DuplicateGroupDto[]>([]);
  const [similarGroups, setSimilarGroups] = useState<SimilarGroup[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      if (mode === "exact") {
        setGroups(await ipcClient.listDuplicateGroups());
      } else {
        setSimilarGroups(await ipcClient.listSimilarGroups(8));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [refreshToken, mode]);

  const toggle = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleTrashSelected = async () => {
    if (selectedIds.size === 0) return;
    await ipcClient.moveToTrash(Array.from(selectedIds));
    setSelectedIds(new Set());
    onChanged();
    await load();
  };

  const activeGroups = mode === "exact" ? groups : similarGroups;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-6 py-4">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">Duplicate review</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {mode === "exact"
              ? "Grouped by full SHA-256 byte identity. External source files are never deleted."
              : "Possibly similar images grouped by perceptual dHash (Hamming distance ≤ 8). Always review manually before trashing."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-md border border-[var(--border)] text-xs">
            <button
              type="button"
              onClick={() => {
                setSelectedIds(new Set());
                setMode("exact");
              }}
              className={`px-3 py-1.5 font-medium ${
                mode === "exact"
                  ? "bg-[var(--selected-bg)] text-[var(--primary)]"
                  : "bg-[var(--canvas)] text-[var(--text-secondary)] hover:bg-[var(--surface)]"
              }`}
            >
              Exact duplicates
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedIds(new Set());
                setMode("similar");
              }}
              className={`border-l border-[var(--border)] px-3 py-1.5 font-medium ${
                mode === "similar"
                  ? "bg-[var(--selected-bg)] text-[var(--primary)]"
                  : "bg-[var(--canvas)] text-[var(--text-secondary)] hover:bg-[var(--surface)]"
              }`}
            >
              Possibly similar
            </button>
          </div>
          {selectedIds.size > 0 && (
            <button
              type="button"
              onClick={() => void handleTrashSelected()}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[var(--danger)] px-3 text-sm font-medium text-white hover:opacity-90"
            >
              <Trash2 className="h-4 w-4" />
              Move {selectedIds.size} to trash
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-6">
        {loading ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-[var(--primary)]/25 bg-[var(--selected-bg)] p-5">
              <div className="mb-2 flex items-center gap-2.5 text-sm font-semibold text-[var(--text-primary)]">
                <RefreshCw className="h-4 w-4 animate-spin text-[var(--primary)]" />
                <span>
                  {mode === "exact"
                    ? "Scanning for exact duplicates…"
                    : "Computing perceptual hashes…"}
                </span>
              </div>
              <p className="mb-3 text-xs text-[var(--text-secondary)]">
                {mode === "exact"
                  ? "Comparing SHA-256 byte identities across your managed library."
                  : "Analyzing visual fingerprints (64-bit dHash) to group similar screenshots."}
              </p>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--canvas)]">
                <div className="h-full w-1/2 animate-pulse rounded-full bg-[var(--primary)]" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="h-40 animate-pulse rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)]"
                />
              ))}
            </div>
          </div>
        ) : activeGroups.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border)] py-16 text-center">
            <Copy className="mb-3 h-8 w-8 text-[var(--text-muted)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {mode === "exact" ? "No exact duplicates found" : "No visually similar groups found"}
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {mode === "exact"
                ? "Your library currently has no identical copies sharing the same SHA-256 hash."
                : "No distinct screenshots were within the perceptual similarity threshold."}
            </p>
          </div>
        ) : mode === "exact" ? (
          groups.map((group) => (
            <section
              key={group.blobHash}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] p-4"
            >
              <div className="mb-3 flex items-center justify-between">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  {group.itemCount} identical copies
                </div>
                <div className="tabular text-xs text-[var(--text-secondary)]">
                  {formatFileSize(group.sizeBytes)} each ·{" "}
                  {formatFileSize(group.logicalDuplicateBytes)} logical duplicate bytes
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                {group.items.map((item) => {
                  const checked = selectedIds.has(item.id);
                  return (
                    <label
                      key={item.id}
                      className={`flex cursor-pointer flex-col rounded-lg border p-2 transition ${
                        checked
                          ? "border-[var(--primary)] bg-[var(--selected-bg)]"
                          : "border-[var(--border-subtle)] bg-[var(--canvas)] hover:bg-[var(--surface)]"
                      }`}
                    >
                      <div className="mb-2 h-32 overflow-hidden rounded bg-[var(--surface)]">
                        <ScreenshotImage id={item.id} alt={item.displayName} />
                      </div>
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggle(item.id)}
                          className="mt-0.5"
                        />
                        <div className="min-w-0">
                          <div
                            className="truncate text-xs font-medium text-[var(--text-primary)]"
                            title={item.displayName}
                          >
                            {item.displayName}
                          </div>
                          <div className="tabular text-[11px] text-[var(--text-muted)]">
                            {formatDateTime(item.importedAt)}
                          </div>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </section>
          ))
        ) : (
          similarGroups.map((group) => (
            <section
              key={group.anchorHash}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] p-4"
            >
              <div className="mb-3 flex items-center justify-between">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  {group.itemCount} possibly similar images
                </div>
                <div className="text-xs text-[var(--text-secondary)]">
                  dHash threshold ≤ {group.maxDistance}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                {group.items.map((item) => {
                  const checked = selectedIds.has(item.id);
                  return (
                    <label
                      key={item.id}
                      className={`flex cursor-pointer flex-col rounded-lg border p-2 transition ${
                        checked
                          ? "border-[var(--primary)] bg-[var(--selected-bg)]"
                          : "border-[var(--border-subtle)] bg-[var(--canvas)] hover:bg-[var(--surface)]"
                      }`}
                    >
                      <div className="mb-2 h-32 overflow-hidden rounded bg-[var(--surface)]">
                        <ScreenshotImage id={item.id} alt={item.displayName} />
                      </div>
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggle(item.id)}
                          className="mt-0.5"
                        />
                        <div className="min-w-0">
                          <div
                            className="truncate text-xs font-medium text-[var(--text-primary)]"
                            title={item.displayName}
                          >
                            {item.displayName}
                          </div>
                          <div className="tabular text-[11px] text-[var(--text-muted)]">
                            {item.width} × {item.height} · {formatFileSize(item.sizeBytes)}
                          </div>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
