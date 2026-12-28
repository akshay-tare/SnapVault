/**
 * Organization screens: Categories (with one-click Auto-sort), Tags (with inline
 * Rename and Delete), Collections, and dynamic Smart Collections (saved keyword views).
 */
import { useEffect, useState } from "react";
import { FolderKanban, Plus, Sparkles, Tag, Trash2 } from "lucide-react";
import { ipcClient } from "@/shared/ipc/client";
import type { CategoryDto, CollectionDto, TagDto } from "@/shared/ipc/types";

interface SmartCollection {
  id: string;
  name: string;
  filterJson: string;
  createdAt: number;
}

export function CategoriesPage({
  categories,
  onSelectCategory,
  onChanged,
  onNotify,
}: {
  categories: CategoryDto[];
  onSelectCategory: (id: string) => void;
  onChanged?: () => void;
  onNotify?: (msg: string) => void;
}) {
  const [busy, setBusy] = useState(false);

  const handleAutoCategorize = async () => {
    setBusy(true);
    try {
      const updated = await ipcClient.autoCategorizeAll();
      onNotify?.(
        updated > 0
          ? `Sorted ${updated} screenshot${updated === 1 ? "" : "s"} into categories`
          : "All screenshots are already sorted",
      );
      onChanged?.();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="mb-1 text-xl font-semibold text-[var(--text-primary)]">Categories</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Automatically grouped using detected text and filenames. Any category you pick yourself
            is always kept.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleAutoCategorize()}
          className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[var(--primary)] px-3.5 text-sm font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-hover)] disabled:opacity-60"
        >
          <Sparkles className="h-4 w-4" />
          {busy ? "Sorting…" : "Auto-sort screenshots"}
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => onSelectCategory(cat.id)}
            className="flex flex-col items-start rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] p-4 text-left hover:border-[var(--primary)] hover:bg-[var(--selected-bg)]/40"
          >
            <span className="text-sm font-semibold text-[var(--text-primary)]">{cat.name}</span>
            <span className="tabular mt-1 text-xs text-[var(--text-secondary)]">
              {cat.count} screenshots
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function TagsPage({
  tags,
  onSelectTag,
  onChanged,
  onNotify,
}: {
  tags: TagDto[];
  onSelectTag: (id: string) => void;
  onChanged?: () => void;
  onNotify?: (msg: string) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");

  const handleRename = async (id: string) => {
    const next = editDraft.trim();
    if (!next) return;
    await ipcClient.renameTag(id, next);
    setEditingId(null);
    setEditDraft("");
    onNotify?.(`Renamed tag to "${next}"`);
    onChanged?.();
  };

  const handleDelete = async (tag: TagDto) => {
    await ipcClient.deleteTag(tag.id);
    onNotify?.(`Removed tag "${tag.name}" (screenshots kept safe)`);
    onChanged?.();
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto p-6">
      <h1 className="mb-1 text-xl font-semibold text-[var(--text-primary)]">Tags</h1>
      <p className="mb-5 text-xs text-[var(--text-secondary)]">
        Rename or remove tags anytime. Your screenshots are never deleted.
      </p>
      {tags.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border)] py-16 text-center">
          <Tag className="mb-2 h-8 w-8 text-[var(--text-muted)]" />
          <p className="text-sm font-medium text-[var(--text-primary)]">No tags yet</p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Select a screenshot and add tags from the right inspector.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {tags.map((tag) => (
            <div
              key={tag.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] px-3.5 py-2.5"
            >
              {editingId === tag.id ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleRename(tag.id);
                  }}
                  className="flex flex-1 items-center gap-1.5"
                >
                  <input
                    type="text"
                    autoFocus
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    className="h-7 flex-1 rounded border border-[var(--primary)] bg-[var(--canvas)] px-2 text-xs text-[var(--text-primary)]"
                  />
                  <button
                    type="submit"
                    className="h-7 rounded bg-[var(--primary)] px-2 text-xs font-medium text-[var(--primary-fg)]"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="h-7 rounded border border-[var(--border)] px-2 text-xs text-[var(--text-secondary)]"
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onSelectTag(tag.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <span className="truncate text-sm font-medium text-[var(--text-primary)] hover:text-[var(--primary)]">
                      {tag.name}
                    </span>
                    <span className="tabular rounded-full bg-[var(--surface)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
                      {tag.count}
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(tag.id);
                        setEditDraft(tag.name);
                      }}
                      className="rounded px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(tag)}
                      aria-label={`Delete tag ${tag.name}`}
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function CollectionsPage({
  collections,
  onSelectCollection,
  onApplySmartFilter,
  onChanged,
}: {
  collections: CollectionDto[];
  onSelectCollection: (id: string) => void;
  onApplySmartFilter?: (filterJson: string) => void;
  onChanged: () => void;
}) {
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [smartCollections, setSmartCollections] = useState<SmartCollection[]>([]);
  const [smartName, setSmartName] = useState("");
  const [smartQuery, setSmartQuery] = useState("");

  const loadSmart = async () => {
    try {
      setSmartCollections(await ipcClient.listSmartCollections());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadSmart();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await ipcClient.createCollection(name.trim(), desc.trim());
    setName("");
    setDesc("");
    onChanged();
  };

  const handleCreateSmart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!smartName.trim()) return;
    const filterJson = JSON.stringify({ query: smartQuery.trim() });
    await ipcClient.createSmartCollection(smartName.trim(), filterJson);
    setSmartName("");
    setSmartQuery("");
    await loadSmart();
  };

  const handleDeleteSmart = async (id: string) => {
    await ipcClient.deleteSmartCollection(id);
    await loadSmart();
  };

  const handleDelete = async (id: string) => {
    await ipcClient.deleteCollection(id);
    onChanged();
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto p-6">
      <h1 className="mb-1 text-xl font-semibold text-[var(--text-primary)]">Collections</h1>
      <p className="mb-5 text-xs text-[var(--text-secondary)]">
        Deleting a collection removes membership only; screenshots stay in your library.
      </p>

      <form onSubmit={(e) => void handleCreate(e)} className="mb-6 flex max-w-xl gap-2">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New collection name..."
          className="h-9 flex-1 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-3 text-sm"
        />
        <input
          type="text"
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          placeholder="Optional description"
          className="h-9 flex-1 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-3 text-sm"
        />
        <button
          type="submit"
          className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[var(--primary)] px-3 text-sm font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-hover)]"
        >
          <Plus className="h-4 w-4" />
          Create
        </button>
      </form>

      {collections.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border)] py-16 text-center">
          <FolderKanban className="mb-2 h-8 w-8 text-[var(--text-muted)]" />
          <p className="text-sm font-medium text-[var(--text-primary)]">No collections yet</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {collections.map((col) => (
            <div
              key={col.id}
              className="flex items-start justify-between rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] p-4"
            >
              <button
                type="button"
                onClick={() => onSelectCollection(col.id)}
                className="flex-1 text-left"
              >
                <div className="text-sm font-semibold text-[var(--text-primary)]">{col.name}</div>
                {col.description && (
                  <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    {col.description}
                  </div>
                )}
                <div className="tabular mt-2 text-xs text-[var(--text-muted)]">
                  {col.count} items
                </div>
              </button>
              <button
                type="button"
                onClick={() => void handleDelete(col.id)}
                aria-label={`Delete collection ${col.name}`}
                className="rounded p-1.5 text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="mt-8 border-t border-[var(--border-subtle)] pt-6">
        <div className="mb-1 flex items-center gap-1.5">
          <Sparkles className="h-4 w-4 text-[var(--primary)]" />
          <h2 className="text-base font-semibold text-[var(--text-primary)]">Smart collections</h2>
        </div>
        <p className="mb-4 text-xs text-[var(--text-secondary)]">
          Saved dynamic keyword views that update automatically as new screenshots are imported.
        </p>

        <form onSubmit={(e) => void handleCreateSmart(e)} className="mb-4 flex max-w-xl gap-2">
          <input
            type="text"
            value={smartName}
            onChange={(e) => setSmartName(e.target.value)}
            placeholder="Smart view name..."
            className="h-9 flex-1 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-3 text-sm"
          />
          <input
            type="text"
            value={smartQuery}
            onChange={(e) => setSmartQuery(e.target.value)}
            placeholder="Keyword filter (e.g. invoice)"
            className="h-9 flex-1 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-3 text-sm"
          />
          <button
            type="submit"
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--primary)] bg-[var(--selected-bg)] px-3 text-sm font-medium text-[var(--primary)] hover:opacity-90"
          >
            <Plus className="h-4 w-4" />
            Save
          </button>
        </form>

        {smartCollections.length > 0 && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {smartCollections.map((sc) => {
              let queryLabel = "";
              try {
                queryLabel = (JSON.parse(sc.filterJson) as { query?: string }).query ?? "";
              } catch {
                queryLabel = "";
              }
              return (
                <div
                  key={sc.id}
                  className="flex items-start justify-between rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] p-4"
                >
                  <button
                    type="button"
                    onClick={() => onApplySmartFilter?.(sc.filterJson)}
                    className="flex-1 text-left"
                  >
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      {sc.name}
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      {queryLabel ? `Matches "${queryLabel}"` : "All live screenshots"}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteSmart(sc.id)}
                    aria-label={`Delete smart collection ${sc.name}`}
                    className="rounded p-1.5 text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
