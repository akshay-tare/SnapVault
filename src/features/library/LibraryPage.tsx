/**
 * Primary screenshot library view supporting Grid, List, and day-grouped Timeline modes,
 * numbered pagination, category/tag/file-type filters, batch actions, and platform-native
 * multi-selection (`Ctrl`/`Cmd` + Click, `Shift` + Click, `Ctrl`/`Cmd` + `A`, `Esc`).
 */
import { useEffect, useRef, useState } from "react";
import { Calendar, Grid3X3, List, RotateCcw, Star, Trash2, Upload, X } from "lucide-react";
import {
  clearFilters,
  setActiveCategoryId,
  setActiveFormat,
  setActiveTagId,
  setSelectedId,
  setSort,
  setThumbSize,
  setViewMode,
  useAppDispatch,
  useAppSelector,
  type SortKey,
} from "@/app/store/store";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { ScreenshotImage } from "@/shared/components/ScreenshotImage";
import { ipcClient } from "@/shared/ipc/client";
import type { CategoryDto, ScreenshotSummary, TagDto } from "@/shared/ipc/types";
import { formatDateTime, formatFileSize } from "@/shared/lib/format";

interface LibraryPageProps {
  title: string;
  items: ScreenshotSummary[];
  total: number;
  loading: boolean;
  page?: number;
  pageSize?: number;
  onPageChange?: (page: number) => void;
  isTrash?: boolean;
  emptyTitle: string;
  emptyDescription: string;
  categories: CategoryDto[];
  tags: TagDto[];
  onImport: () => void;
  onChanged: () => void;
  onOpenPreview: (id: string) => void;
}

export function LibraryPage({
  title,
  items,
  total,
  loading,
  page = 1,
  pageSize = 100,
  onPageChange,
  isTrash = false,
  emptyTitle,
  emptyDescription,
  categories,
  tags,
  onImport,
  onChanged,
  onOpenPreview,
}: LibraryPageProps) {
  const dispatch = useAppDispatch();
  const {
    viewMode,
    sortBy,
    sortDir,
    thumbSize,
    selectedId,
    activeCategoryId,
    activeTagId,
    activeFormat,
    searchQuery,
  } = useAppSelector((s) => s.ui);

  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [groupByDay, setGroupByDay] = useState(false);
  const [confirmPurgeOpen, setConfirmPurgeOpen] = useState(false);
  const anchorIdRef = useRef<string | null>(null);

  const hasFilters = Boolean(activeCategoryId || activeTagId || activeFormat);

  // Platform-native Ctrl+A (Windows/Linux) / Cmd+A (macOS) select all visible
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      const isMac = /mac/i.test(navigator.platform || navigator.userAgent);
      const modPressed = isMac ? e.metaKey : e.ctrlKey;
      if (modPressed && e.key.toLowerCase() === "a" && items.length > 0) {
        e.preventDefault();
        setCheckedIds(new Set(items.map((i) => i.id)));
      } else if (e.key === "Escape" && checkedIds.size > 0) {
        setCheckedIds(new Set());
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [items, checkedIds.size]);

  const handleItemClick = (e: React.MouseEvent, itemId: string) => {
    const isMac = /mac/i.test(navigator.platform || navigator.userAgent);
    const toggleMod = isMac ? e.metaKey : e.ctrlKey;

    if (e.shiftKey && anchorIdRef.current) {
      const ids = items.map((i) => i.id);
      const a = ids.indexOf(anchorIdRef.current);
      const b = ids.indexOf(itemId);
      if (a !== -1 && b !== -1) {
        const [start, end] = a < b ? [a, b] : [b, a];
        const range = ids.slice(start, end + 1);
        setCheckedIds((prev) => {
          const next = new Set(prev);
          for (const rid of range) next.add(rid);
          return next;
        });
        dispatch(setSelectedId(itemId));
        return;
      }
    }

    if (toggleMod) {
      setCheckedIds((prev) => {
        const next = new Set(prev);
        if (next.has(itemId)) next.delete(itemId);
        else next.add(itemId);
        return next;
      });
      anchorIdRef.current = itemId;
      dispatch(setSelectedId(itemId));
      return;
    }

    anchorIdRef.current = itemId;
    setCheckedIds(new Set());
    dispatch(setSelectedId(itemId));
  };

  const toggleChecked = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    anchorIdRef.current = id;
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBatchTrash = async () => {
    if (checkedIds.size === 0) return;
    await ipcClient.moveToTrash(Array.from(checkedIds));
    setCheckedIds(new Set());
    onChanged();
  };

  const handleBatchRestore = async () => {
    if (checkedIds.size === 0) return;
    await ipcClient.restoreFromTrash(Array.from(checkedIds));
    setCheckedIds(new Set());
    onChanged();
  };

  const handleBatchPurge = () => {
    if (checkedIds.size === 0) return;
    setConfirmPurgeOpen(true);
  };

  const confirmBatchPurge = async () => {
    setConfirmPurgeOpen(false);
    await ipcClient.purgeItems(Array.from(checkedIds));
    setCheckedIds(new Set());
    onChanged();
  };

  const handleToggleFavorite = async (e: React.MouseEvent, item: ScreenshotSummary) => {
    e.stopPropagation();
    await ipcClient.setFavorite(item.id, !item.favorite);
    onChanged();
  };

  const handleRestoreAll = async () => {
    if (items.length === 0) return;
    await ipcClient.restoreFromTrash(items.map((i) => i.id));
    onChanged();
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="shrink-0 border-b border-[var(--border-subtle)] px-6 pb-3 pt-4">
        <div className="mb-3 flex items-baseline justify-between gap-4">
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-2xl font-semibold leading-8 text-[var(--text-primary)]">{title}</h1>
            <span className="tabular text-sm font-medium text-[var(--text-muted)]">{total}</span>
          </div>
          {isTrash && items.length > 0 && (
            <button
              type="button"
              onClick={() => void handleRestoreAll()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restore visible
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by category"
              value={activeCategoryId ?? ""}
              onChange={(e) => dispatch(setActiveCategoryId(e.target.value || null))}
              className="h-8 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-2.5 text-xs text-[var(--text-primary)]"
            >
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by tag"
              value={activeTagId ?? ""}
              onChange={(e) => dispatch(setActiveTagId(e.target.value || null))}
              className="h-8 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-2.5 text-xs text-[var(--text-primary)]"
            >
              <option value="">All tags</option>
              {tags.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by file type"
              value={activeFormat ?? ""}
              onChange={(e) => dispatch(setActiveFormat(e.target.value || null))}
              className="h-8 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-2.5 text-xs text-[var(--text-primary)]"
            >
              <option value="">All types</option>
              <option value="png">PNG</option>
              <option value="jpeg">JPEG</option>
              <option value="webp">WebP</option>
              <option value="bmp">BMP</option>
            </select>

            {hasFilters && (
              <button
                type="button"
                onClick={() => dispatch(clearFilters())}
                className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-[var(--primary)] hover:bg-[var(--selected-bg)]"
              >
                <X className="h-3.5 w-3.5" />
                Clear filters
              </button>
            )}
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <span>Sort:</span>
              <select
                aria-label="Sort screenshots"
                value={`${sortBy}:${sortDir}`}
                onChange={(e) => {
                  const [sb, sd] = e.target.value.split(":") as [SortKey, "asc" | "desc"];
                  dispatch(setSort({ sortBy: sb, sortDir: sd }));
                }}
                className="h-8 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-2 text-xs text-[var(--text-primary)]"
              >
                <option value="imported:desc">Newest</option>
                <option value="imported:asc">Oldest</option>
                <option value="name:asc">Name (A–Z)</option>
                <option value="size:desc">Largest</option>
                <option value="resolution:desc">Highest resolution</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setGroupByDay((v) => !v)}
              aria-label="Group by date"
              aria-pressed={groupByDay}
              className={`inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs font-medium ${
                groupByDay
                  ? "border-[var(--primary)] bg-[var(--selected-bg)] text-[var(--primary)]"
                  : "border-[var(--border)] bg-[var(--canvas)] text-[var(--text-secondary)] hover:bg-[var(--surface)]"
              }`}
            >
              <Calendar className="h-3.5 w-3.5" />
              Timeline
            </button>

            <div className="inline-flex overflow-hidden rounded-md border border-[var(--border)]">
              <button
                type="button"
                onClick={() => dispatch(setViewMode("grid"))}
                aria-label="Grid view"
                aria-pressed={viewMode === "grid"}
                className={`inline-flex h-8 w-8 items-center justify-center ${
                  viewMode === "grid"
                    ? "bg-[var(--selected-bg)] text-[var(--primary)]"
                    : "bg-[var(--canvas)] text-[var(--text-secondary)] hover:bg-[var(--surface)]"
                }`}
              >
                <Grid3X3 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => dispatch(setViewMode("list"))}
                aria-label="List view"
                aria-pressed={viewMode === "list"}
                className={`inline-flex h-8 w-8 items-center justify-center border-l border-[var(--border)] ${
                  viewMode === "list"
                    ? "bg-[var(--selected-bg)] text-[var(--primary)]"
                    : "bg-[var(--canvas)] text-[var(--text-secondary)] hover:bg-[var(--surface)]"
                }`}
              >
                <List className="h-4 w-4" />
              </button>
            </div>

            {viewMode === "grid" && (
              <input
                type="range"
                aria-label="Thumbnail size"
                min={160}
                max={320}
                value={thumbSize}
                onChange={(e) => dispatch(setThumbSize(Number(e.target.value)))}
                className="w-24 accent-[var(--primary)]"
              />
            )}
          </div>
        </div>

        {checkedIds.size > 0 && (
          <div className="mt-3 flex items-center justify-between rounded-lg border border-[var(--primary)]/30 bg-[var(--selected-bg)] px-3 py-2 text-xs">
            <span className="font-semibold text-[var(--text-primary)]">
              {checkedIds.size} selected
            </span>
            <div className="flex items-center gap-2">
              {isTrash ? (
                <>
                  <button
                    type="button"
                    onClick={() => void handleBatchRestore()}
                    className="inline-flex h-7 items-center gap-1 rounded bg-[var(--canvas)] px-2.5 font-medium text-[var(--text-primary)] hover:bg-[var(--surface)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Restore
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleBatchPurge()}
                    className="inline-flex h-7 items-center gap-1 rounded bg-[var(--danger)] px-2.5 font-medium text-white hover:opacity-90"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete permanently
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleBatchTrash()}
                  className="inline-flex h-7 items-center gap-1 rounded bg-[var(--danger)] px-2.5 font-medium text-white hover:opacity-90"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Move to trash
                </button>
              )}
              <button
                type="button"
                onClick={() => setCheckedIds(new Set())}
                className="rounded px-2 py-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Clear
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {loading ? (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="h-44 animate-pulse rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)]"
              />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="flex h-full min-h-[280px] flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border)] p-8 text-center">
            {isTrash ? (
              <Trash2 className="mb-3 h-8 w-8 text-[var(--text-muted)]" />
            ) : (
              <Upload className="mb-3 h-8 w-8 text-[var(--text-muted)]" />
            )}
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {searchQuery ? `No screenshots match "${searchQuery}"` : emptyTitle}
            </h2>
            <p className="mt-1 max-w-sm text-xs text-[var(--text-secondary)]">
              {searchQuery
                ? "Try clearing your filters or searching with different keywords."
                : emptyDescription}
            </p>
            {!isTrash && !searchQuery && !hasFilters && (
              <button
                type="button"
                onClick={onImport}
                className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-md bg-[var(--primary)] px-4 text-sm font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-hover)]"
              >
                <Upload className="h-4 w-4" />
                Import files
              </button>
            )}
          </div>
        ) : viewMode === "grid" ? (
          groupByDay ? (
            <div className="space-y-6">
              {Object.entries(
                items.reduce<Record<string, ScreenshotSummary[]>>((acc, item) => {
                  const day = new Date(item.importedAt).toLocaleDateString(undefined, {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  });
                  if (!acc[day]) acc[day] = [];
                  acc[day].push(item);
                  return acc;
                }, {}),
              ).map(([day, groupItems]) => (
                <section key={day}>
                  <h2 className="mb-3 border-b border-[var(--border-subtle)] pb-1.5 text-sm font-semibold text-[var(--text-primary)]">
                    {day}{" "}
                    <span className="tabular text-xs font-normal text-[var(--text-muted)]">
                      ({groupItems.length})
                    </span>
                  </h2>
                  <div
                    className="grid gap-4"
                    style={{
                      gridTemplateColumns: `repeat(auto-fill, minmax(${thumbSize}px, 1fr))`,
                    }}
                  >
                    {groupItems.map((item) => {
                        const selected = item.id === selectedId || checkedIds.has(item.id);
                        return (
                          <div
                            key={item.id}
                            role="button"
                            tabIndex={0}
                            onClick={(e) => handleItemClick(e, item.id)}
                          onDoubleClick={() => onOpenPreview(item.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") onOpenPreview(item.id);
                            if (e.key === " ") {
                              e.preventDefault();
                              dispatch(setSelectedId(item.id));
                            }
                          }}
                          className={`group flex cursor-pointer flex-col overflow-hidden rounded-lg border transition ${
                            selected
                              ? "border-[var(--primary)] bg-[var(--selected-bg)] ring-1 ring-[var(--primary)]"
                              : "border-[var(--border-subtle)] bg-[var(--surface-raised)] hover:border-[var(--border)]"
                          }`}
                        >
                          <div className="relative aspect-[16/10] w-full overflow-hidden bg-[var(--surface)]">
                            <ScreenshotImage id={item.id} alt={item.displayName} />
                            <input
                              type="checkbox"
                              aria-label={`Select ${item.displayName}`}
                              checked={checkedIds.has(item.id)}
                              onClick={(e) => toggleChecked(e, item.id)}
                              onChange={() => undefined}
                              className={`absolute left-2 top-2 h-4 w-4 cursor-pointer accent-[var(--primary)] transition ${
                                checkedIds.has(item.id)
                                  ? "opacity-100"
                                  : "opacity-0 group-hover:opacity-100"
                              }`}
                            />
                            <button
                              type="button"
                              onClick={(e) => void handleToggleFavorite(e, item)}
                              aria-label={item.favorite ? "Unfavorite" : "Favorite"}
                              className={`absolute right-2 top-2 rounded-full bg-[var(--canvas)]/90 p-1 shadow-[var(--shadow-sm)] transition ${
                                item.favorite ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                              }`}
                            >
                              <Star
                                className="h-3.5 w-3.5"
                                fill={item.favorite ? "var(--primary)" : "none"}
                                stroke={item.favorite ? "var(--primary)" : "var(--text-secondary)"}
                              />
                            </button>
                          </div>
                          <div className="p-2.5">
                            <div
                              className="truncate text-[13px] font-medium text-[var(--text-primary)]"
                              title={item.displayName}
                            >
                              {item.displayName}
                            </div>
                            <div className="tabular mt-0.5 text-[11px] text-[var(--text-muted)]">
                              {formatDateTime(item.importedAt)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <div
              className="grid gap-4"
              style={{
                gridTemplateColumns: `repeat(auto-fill, minmax(${thumbSize}px, 1fr))`,
              }}
            >
              {items.map((item) => {
                const selected = item.id === selectedId || checkedIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={(e) => handleItemClick(e, item.id)}
                    onDoubleClick={() => onOpenPreview(item.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") onOpenPreview(item.id);
                      if (e.key === " ") {
                        e.preventDefault();
                        dispatch(setSelectedId(item.id));
                      }
                    }}
                    className={`group flex cursor-pointer flex-col overflow-hidden rounded-lg border transition ${
                      selected
                        ? "border-[var(--primary)] bg-[var(--selected-bg)] ring-1 ring-[var(--primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-raised)] hover:border-[var(--border)]"
                    }`}
                  >
                    <div className="relative aspect-[16/10] w-full overflow-hidden bg-[var(--surface)]">
                      <ScreenshotImage id={item.id} alt={item.displayName} />
                      <input
                        type="checkbox"
                        aria-label={`Select ${item.displayName}`}
                        checked={checkedIds.has(item.id)}
                        onClick={(e) => toggleChecked(e, item.id)}
                        onChange={() => undefined}
                        className={`absolute left-2 top-2 h-4 w-4 cursor-pointer accent-[var(--primary)] transition ${
                          checkedIds.has(item.id) ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                        }`}
                      />
                      <button
                        type="button"
                        onClick={(e) => void handleToggleFavorite(e, item)}
                        aria-label={item.favorite ? "Unfavorite" : "Favorite"}
                        className={`absolute right-2 top-2 rounded-full bg-[var(--canvas)]/90 p-1 shadow-[var(--shadow-sm)] transition ${
                          item.favorite ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                        }`}
                      >
                        <Star
                          className="h-3.5 w-3.5"
                          fill={item.favorite ? "var(--primary)" : "none"}
                          stroke={item.favorite ? "var(--primary)" : "var(--text-secondary)"}
                        />
                      </button>
                    </div>
                    <div className="p-2.5">
                      <div
                        className="truncate text-[13px] font-medium text-[var(--text-primary)]"
                        title={item.displayName}
                      >
                        {item.displayName}
                      </div>
                      <div className="tabular mt-0.5 text-[11px] text-[var(--text-muted)]">
                        {formatDateTime(item.importedAt)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <div className="overflow-hidden rounded-lg border border-[var(--border)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]">
                <tr>
                  <th className="px-3 py-2 font-medium">Name</th>
                  <th className="px-3 py-2 font-medium">Type</th>
                  <th className="px-3 py-2 font-medium">Resolution</th>
                  <th className="px-3 py-2 font-medium">Size</th>
                  <th className="px-3 py-2 font-medium">Imported</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] bg-[var(--canvas)]">
                {items.map((item) => {
                  const selected = item.id === selectedId || checkedIds.has(item.id);
                  return (
                    <tr
                      key={item.id}
                      onClick={(e) => handleItemClick(e, item.id)}
                      onDoubleClick={() => onOpenPreview(item.id)}
                      className={`cursor-pointer ${
                        selected ? "bg-[var(--selected-bg)]" : "hover:bg-[var(--surface)]"
                      }`}
                    >
                      <td className="px-3 py-2 font-medium text-[var(--text-primary)]">
                        <div className="flex items-center gap-2.5">
                          <div className="h-8 w-12 shrink-0 overflow-hidden rounded bg-[var(--surface)]">
                            <ScreenshotImage id={item.id} alt={item.displayName} />
                          </div>
                          <span className="truncate">{item.displayName}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2 uppercase text-[var(--text-secondary)]">
                        {item.format}
                      </td>
                      <td className="tabular px-3 py-2 text-[var(--text-secondary)]">
                        {item.width} × {item.height}
                      </td>
                      <td className="tabular px-3 py-2 text-[var(--text-secondary)]">
                        {formatFileSize(item.sizeBytes)}
                      </td>
                      <td className="tabular px-3 py-2 text-[var(--text-secondary)]">
                        {formatDateTime(item.importedAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!loading && total > pageSize && onPageChange && (() => {
          const totalPages = Math.max(1, Math.ceil(total / pageSize));
          const pages: (number | "...")[] = [];
          for (let p = 1; p <= totalPages; p++) {
            if (p === 1 || p === totalPages || Math.abs(p - page) <= 2) {
              pages.push(p);
            } else if (pages[pages.length - 1] !== "...") {
              pages.push("...");
            }
          }
          const startItem = (page - 1) * pageSize + 1;
          const endItem = Math.min(page * pageSize, total);
          return (
            <nav
              aria-label="Pagination"
              className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pb-4 pt-4"
            >
              <span className="tabular text-xs text-[var(--text-muted)]">
                Showing {startItem}–{endItem} of {total}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => onPageChange(page - 1)}
                  className="h-8 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-40"
                >
                  Prev
                </button>
                {pages.map((p, idx) =>
                  p === "..." ? (
                    <span key={`e-${idx}`} className="px-1.5 text-xs text-[var(--text-muted)]">
                      …
                    </span>
                  ) : (
                    <button
                      key={p}
                      type="button"
                      aria-current={p === page ? "page" : undefined}
                      onClick={() => onPageChange(p)}
                      className={`tabular h-8 min-w-8 rounded-md border px-2 text-xs font-medium transition ${
                        p === page
                          ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-fg)]"
                          : "border-[var(--border)] bg-[var(--canvas)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                      }`}
                    >
                      {p}
                    </button>
                  ),
                )}
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => onPageChange(page + 1)}
                  className="h-8 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </nav>
          );
        })()}
      </div>

      <ConfirmDialog
        open={confirmPurgeOpen}
        title="Delete permanently?"
        description={`Permanently delete ${checkedIds.size} screenshot(s) from your SnapVault library? External source files are never deleted.`}
        confirmLabel="Delete permanently"
        danger
        onConfirm={() => void confirmBatchPurge()}
        onCancel={() => setConfirmPurgeOpen(false)}
      />
    </div>
  );
}
