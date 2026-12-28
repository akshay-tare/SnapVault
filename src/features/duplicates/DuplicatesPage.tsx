/**
 * Duplicate review screen supporting both exact matching copies (SHA-256) and
 * possibly similar screenshots (64-bit perceptual dHash). Includes per-group
 * selection plus batch tagging, grouping into collections, and Trash with Undo.
 */
import { useEffect, useState } from "react";
import { Copy, FolderKanban, RefreshCw, Tag, Trash2 } from "lucide-react";
import { ScreenshotImage } from "@/shared/components/ScreenshotImage";
import { ipcClient } from "@/shared/ipc/client";
import type { CollectionDto, DuplicateGroupDto, ScreenshotSummary } from "@/shared/ipc/types";
import { formatDateTime, formatFileSize } from "@/shared/lib/format";

interface SimilarGroup {
  anchorHash: string;
  maxDistance: number;
  itemCount: number;
  items: ScreenshotSummary[];
}

interface DuplicatesPageProps {
  refreshToken: number;
  collections?: CollectionDto[];
  onChanged: () => void;
  onNotify?: (msg: string, undoIds?: string[]) => void;
}

export function DuplicatesPage({
  refreshToken,
  collections = [],
  onChanged,
  onNotify,
}: DuplicatesPageProps) {
  const [mode, setMode] = useState<"exact" | "similar">("exact");
  const [groups, setGroups] = useState<DuplicateGroupDto[]>([]);
  const [similarGroups, setSimilarGroups] = useState<SimilarGroup[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [tagDraft, setTagDraft] = useState("");
  const [newColName, setNewColName] = useState("");
  const [selectedColId, setSelectedColId] = useState("");
  const [applying, setApplying] = useState(false);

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

  const toggleGroup = (items: ScreenshotSummary[]) => {
    const ids = items.map((i) => i.id);
    const allSelected = ids.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const handleTagSelected = async (e: React.FormEvent) => {
    e.preventDefault();
    const tag = tagDraft.trim();
    if (!tag || selectedIds.size === 0 || applying) return;
    setApplying(true);
    try {
      const ids = Array.from(selectedIds);
      for (const id of ids) {
        await ipcClient.addTag(id, tag);
      }
      setTagDraft("");
      onNotify?.(`Tagged ${ids.length} screenshot${ids.length === 1 ? "" : "s"} with "${tag}"`);
      onChanged();
    } finally {
      setApplying(false);
    }
  };

  const handleAddToCollection = async () => {
    if (selectedIds.size === 0 || applying) return;
    const ids = Array.from(selectedIds);
    setApplying(true);
    try {
      let targetColId = selectedColId;
      let targetName = collections.find((c) => c.id === targetColId)?.name ?? "collection";
      if (!targetColId && newColName.trim()) {
        const created = await ipcClient.createCollection(newColName.trim());
        targetColId = created.id;
        targetName = created.name;
        setNewColName("");
      }
      if (!targetColId) return;
      await ipcClient.addToCollection(targetColId, ids);
      onNotify?.(`Added ${ids.length} screenshot${ids.length === 1 ? "" : "s"} to "${targetName}"`);
      onChanged();
    } finally {
      setApplying(false);
    }
  };

  const handleTrashSelected = async () => {
    if (selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    await ipcClient.moveToTrash(ids);
    setSelectedIds(new Set());
    onNotify?.(`Moved ${ids.length} screenshot${ids.length === 1 ? "" : "s"} to Trash`, ids);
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
              ? "Identical copies found in your library. Your original files stay safe in their folders."
              : "Screenshots that look alike. Always review them before moving anything to Trash."}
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
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--danger)] px-3 text-xs font-medium text-white hover:opacity-90"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Trash {selectedIds.size}
            </button>
          )}
        </div>
      </div>

      {/* Batch tag / group toolbar when screenshots are selected */}
      {selectedIds.size > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-[var(--primary)]/25 bg-[var(--selected-bg)] px-6 py-2.5 text-xs">
          <span className="tabular font-semibold text-[var(--text-primary)]">
            {selectedIds.size} selected
          </span>

          <form onSubmit={(e) => void handleTagSelected(e)} className="flex items-center gap-1.5">
            <Tag className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <input
              type="text"
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              placeholder="Add tag…"
              className="h-7.5 w-36 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-2 text-xs text-[var(--text-primary)]"
            />
            <button
              type="submit"
              disabled={!tagDraft.trim() || applying}
              className="h-7.5 rounded-md bg-[var(--primary)] px-2.5 font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-hover)] disabled:opacity-50"
            >
              Apply tag
            </button>
          </form>

          <div className="flex items-center gap-1.5">
            <FolderKanban className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <select
              value={selectedColId}
              onChange={(e) => setSelectedColId(e.target.value)}
              className="h-7.5 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-2 text-xs text-[var(--text-primary)]"
            >
              <option value="">New collection…</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {!selectedColId && (
              <input
                type="text"
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                placeholder="Group name…"
                className="h-7.5 w-36 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-2 text-xs text-[var(--text-primary)]"
              />
            )}
            <button
              type="button"
              disabled={(!selectedColId && !newColName.trim()) || applying}
              onClick={() => void handleAddToCollection()}
              className="h-7.5 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-2.5 font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50"
            >
              Group
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSelectedIds(new Set())}
            className="ml-auto text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            Clear
          </button>
        </div>
      )}

      <div className="flex-1 space-y-4 overflow-y-auto p-6">
        {loading ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-[var(--primary)]/25 bg-[var(--selected-bg)] p-5">
              <div className="mb-2 flex items-center gap-2.5 text-sm font-semibold text-[var(--text-primary)]">
                <RefreshCw className="h-4 w-4 animate-spin text-[var(--primary)]" />
                <span>
                  {mode === "exact"
                    ? "Looking for identical copies…"
                    : "Looking for similar screenshots…"}
                </span>
              </div>
              <p className="mb-3 text-xs text-[var(--text-secondary)]">
                {mode === "exact"
                  ? "Checking your library for exact matching screenshots."
                  : "Comparing how your screenshots look to group similar ones together."}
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
                ? "No identical copies were found in your library."
                : "No similar-looking screenshots were found."}
            </p>
          </div>
        ) : mode === "exact" ? (
          groups.map((group) => (
            <section
              key={group.blobHash}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] p-4"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  {group.itemCount} identical copies
                </div>
                <div className="flex items-center gap-3">
                  <div className="tabular text-xs text-[var(--text-secondary)]">
                    {formatFileSize(group.sizeBytes)} each ·{" "}
                    {formatFileSize(group.logicalDuplicateBytes)} in extra copies
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.items)}
                    className="rounded border border-[var(--border)] bg-[var(--canvas)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                  >
                    {group.items.every((i) => selectedIds.has(i.id))
                      ? "Deselect group"
                      : "Select group"}
                  </button>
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
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  {group.itemCount} possibly similar images
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-xs text-[var(--text-secondary)]">Looks similar</div>
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.items)}
                    className="rounded border border-[var(--border)] bg-[var(--canvas)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                  >
                    {group.items.every((i) => selectedIds.has(i.id))
                      ? "Deselect group"
                      : "Select group"}
                  </button>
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
