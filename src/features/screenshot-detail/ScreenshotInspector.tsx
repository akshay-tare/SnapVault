/**
 * Contextual right-side inspector panel for the selected screenshot.
 *
 * Provides three tabs:
 * - Details: metadata, category override, tags, searchable notes, export, editor, Trash/Purge.
 * - Text: detected OCR text, single-image scan, editable corrections, Copy, Export TXT.
 * - QR: locally decoded QR payloads, Rescan, and safe Copy actions.
 */
import { useEffect, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import {
  Calendar,
  Copy,
  Download,
  ExternalLink,
  HardDrive,
  Maximize2,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Star,
  Tag as TagIcon,
  Trash2,
  X,
} from "lucide-react";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { ScreenshotImage } from "@/shared/components/ScreenshotImage";
import { ScreenshotEditorModal } from "./ScreenshotEditorModal";
import { ipcClient, isTauriRuntime } from "@/shared/ipc/client";
import type { CategoryDto, ScreenshotDetail } from "@/shared/ipc/types";
import { formatDateTime, formatFileSize } from "@/shared/lib/format";

type InspectorTab = "details" | "text" | "qr";

interface ScreenshotInspectorProps {
  screenshotId: string;
  categories: CategoryDto[];
  onClose: () => void;
  onChanged: () => void;
  onOpenPreview: (id: string) => void;
  onNotify?: (msg: string) => void;
}

export function ScreenshotInspector({
  screenshotId,
  categories,
  onClose,
  onChanged,
  onOpenPreview,
  onNotify,
}: ScreenshotInspectorProps) {
  const [detail, setDetail] = useState<ScreenshotDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<InspectorTab>("details");
  const [newTag, setNewTag] = useState("");
  const [noteDraft, setNoteDraft] = useState("");
  const [correctionDraft, setCorrectionDraft] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [confirmPurgeOpen, setConfirmPurgeOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await ipcClient.getScreenshot(screenshotId);
      setDetail(data);
      setNoteDraft(data.summary.note);
      setCorrectionDraft(data.correctedText ?? "");
    } catch {
      setDetail(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [screenshotId]);

  const notify = (msg: string) => {
    if (onNotify) onNotify(msg);
  };

  const handleToggleFavorite = async () => {
    if (!detail) return;
    await ipcClient.setFavorite(detail.summary.id, !detail.summary.favorite);
    await load();
    onChanged();
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !newTag.trim()) return;
    await ipcClient.addTag(detail.summary.id, newTag.trim());
    setNewTag("");
    await load();
    onChanged();
  };

  const handleRemoveTag = async (tagId: string) => {
    if (!detail) return;
    await ipcClient.removeTag(detail.summary.id, tagId);
    await load();
    onChanged();
  };

  const handleCategoryChange = async (catId: string) => {
    if (!detail || !catId) return;
    await ipcClient.setCategory(detail.summary.id, catId);
    await load();
    onChanged();
  };

  const handleSaveNote = async () => {
    if (!detail) return;
    setSavingNote(true);
    try {
      await ipcClient.updateNote(detail.summary.id, noteDraft);
      await load();
      onChanged();
      notify("Note saved");
    } finally {
      setSavingNote(false);
    }
  };

  const handleSaveCorrection = async () => {
    if (!detail) return;
    setSavingCorrection(true);
    try {
      await ipcClient.saveTextCorrection(detail.summary.id, correctionDraft);
      await load();
      onChanged();
      notify("Text correction saved");
    } finally {
      setSavingCorrection(false);
    }
  };

  const handleRetryOcr = async () => {
    if (!detail) return;
    setBusyAction(true);
    try {
      await ipcClient.retryOcr(detail.summary.id);
      await load();
      onChanged();
      notify("OCR completed");
    } catch {
      notify("Tesseract OCR is not installed on this system");
    } finally {
      setBusyAction(false);
    }
  };

  const handleRescanQr = async () => {
    if (!detail) return;
    setBusyAction(true);
    try {
      const codes = await ipcClient.rescanQr(detail.summary.id);
      await load();
      onChanged();
      notify(codes.length > 0 ? `Found ${codes.length} QR code(s)` : "No QR codes found");
    } finally {
      setBusyAction(false);
    }
  };

  const handleExportImage = async () => {
    if (!detail || !isTauriRuntime()) return;
    const dest = await save({
      defaultPath: detail.summary.displayName,
      title: "Export Screenshot",
    });
    if (!dest) return;
    await ipcClient.exportScreenshot(detail.summary.id, dest);
    notify("Screenshot exported");
  };

  const handleExportText = async () => {
    if (!detail || !isTauriRuntime()) return;
    const content = detail.correctedText || detail.rawOcrText || "";
    if (!content) return;
    const dest = await save({
      defaultPath: `${detail.summary.displayName}.txt`,
      title: "Export Extracted Text",
      filters: [{ name: "Text", extensions: ["txt"] }],
    });
    if (!dest) return;
    await ipcClient.exportExtractedText(dest, content);
    notify("Text exported");
  };

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify(`${label} copied`);
    } catch {
      notify("Clipboard copy failed");
    }
  };

  const handleTrashOrRestore = async () => {
    if (!detail) return;
    if (detail.summary.deletedAt) {
      await ipcClient.restoreFromTrash([detail.summary.id]);
      notify("Screenshot restored");
    } else {
      await ipcClient.moveToTrash([detail.summary.id]);
      notify("Moved to Trash");
    }
    onChanged();
    await load();
  };

  const handlePurgeSingle = () => {
    if (!detail) return;
    setConfirmPurgeOpen(true);
  };

  const confirmPurgeSingle = async () => {
    if (!detail) return;
    setConfirmPurgeOpen(false);
    const res = await ipcClient.purgeItems([detail.summary.id]);
    notify(
      `Deleted ${res.deletedCount} item (${formatFileSize(res.reclaimedBytes)} reclaimed)`,
    );
    onChanged();
    onClose();
  };

  return (
    <aside
      aria-label="Screenshot details"
      className="flex h-full w-[340px] shrink-0 flex-col border-l border-[var(--border)] bg-[var(--canvas)]"
    >
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-4">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Screenshot details</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {detail && (
        <div
          role="tablist"
          aria-label="Inspector sections"
          className="flex shrink-0 border-b border-[var(--border-subtle)] px-3"
        >
          {(
            [
              ["details", "Details"],
              ["text", "Text"],
              ["qr", `QR (${detail.qrCodes.length})`],
            ] as [InspectorTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`border-b-2 px-3 py-2 text-xs font-medium transition ${
                tab === id
                  ? "border-[var(--primary)] text-[var(--primary)]"
                  : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="flex flex-1 flex-col gap-3 p-4">
          <div className="h-44 w-full animate-pulse rounded-lg bg-[var(--surface-hover)]" />
          <div className="h-4 w-2/3 animate-pulse rounded bg-[var(--surface-hover)]" />
          <div className="h-4 w-1/2 animate-pulse rounded bg-[var(--surface-hover)]" />
        </div>
      ) : !detail ? (
        <div className="p-4 text-sm text-[var(--text-secondary)]">
          Could not load screenshot details.
        </div>
      ) : (
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="relative h-40 w-full overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)]">
            <ScreenshotImage id={detail.summary.id} alt={detail.summary.displayName} />
          </div>

          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3
                className="truncate text-sm font-semibold text-[var(--text-primary)]"
                title={detail.summary.displayName}
              >
                {detail.summary.displayName}
              </h3>
              <p className="text-xs uppercase text-[var(--text-muted)]">{detail.summary.format}</p>
            </div>
            <button
              type="button"
              onClick={handleToggleFavorite}
              aria-label={detail.summary.favorite ? "Remove from favorites" : "Add to favorites"}
              className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]"
            >
              <Star
                className="h-4 w-4"
                fill={detail.summary.favorite ? "var(--primary)" : "none"}
                stroke={detail.summary.favorite ? "var(--primary)" : "currentColor"}
              />
            </button>
          </div>

          {tab === "details" && (
            <>
              <dl className="space-y-2 border-y border-[var(--border-subtle)] py-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <dt className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <Calendar className="h-3.5 w-3.5" />
                    Imported
                  </dt>
                  <dd className="tabular text-[var(--text-primary)]">
                    {formatDateTime(detail.summary.importedAt)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <Maximize2 className="h-3.5 w-3.5" />
                    Resolution
                  </dt>
                  <dd className="tabular text-[var(--text-primary)]">
                    {detail.summary.width} × {detail.summary.height}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <HardDrive className="h-3.5 w-3.5" />
                    File size
                  </dt>
                  <dd className="tabular text-[var(--text-primary)]">
                    {formatFileSize(detail.summary.sizeBytes)}
                  </dd>
                </div>
              </dl>

              <div>
                <label
                  htmlFor="inspector-category"
                  className="mb-1.5 block text-xs font-semibold text-[var(--text-primary)]"
                >
                  Category
                </label>
                <select
                  id="inspector-category"
                  value={detail.summary.categoryId ?? ""}
                  onChange={(e) => void handleCategoryChange(e.target.value)}
                  className="h-8 w-full rounded-md border border-[var(--border)] bg-[var(--canvas)] px-2 text-xs text-[var(--text-primary)]"
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <TagIcon className="h-3.5 w-3.5" />
                  Tags
                </div>
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {detail.summary.tags.map((tag) => (
                    <span
                      key={tag.id}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--surface)] px-2.5 py-0.5 text-xs text-[var(--text-primary)]"
                    >
                      {tag.name}
                      <button
                        type="button"
                        onClick={() => void handleRemoveTag(tag.id)}
                        aria-label={`Remove tag ${tag.name}`}
                        className="text-[var(--text-muted)] hover:text-[var(--danger)]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <form onSubmit={(e) => void handleAddTag(e)} className="flex gap-1.5">
                  <input
                    type="text"
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    placeholder="Add tag..."
                    className="h-8 flex-1 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                  <button
                    type="submit"
                    aria-label="Add tag"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </form>
              </div>

              <div>
                <label
                  htmlFor="inspector-note"
                  className="mb-1.5 block text-xs font-semibold text-[var(--text-primary)]"
                >
                  Notes
                </label>
                <textarea
                  id="inspector-note"
                  rows={3}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="Add local searchable note..."
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--canvas)] p-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                />
                {noteDraft !== detail.summary.note && (
                  <button
                    type="button"
                    disabled={savingNote}
                    onClick={() => void handleSaveNote()}
                    className="mt-1.5 rounded-md bg-[var(--primary)] px-2.5 py-1 text-xs font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-hover)] disabled:opacity-60"
                  >
                    {savingNote ? "Saving..." : "Save note"}
                  </button>
                )}
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenPreview(detail.summary.id)}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md bg-[var(--primary)] px-3 text-sm font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-hover)]"
                >
                  <ExternalLink className="h-4 w-4" />
                  Open preview
                </button>
                <button
                  type="button"
                  onClick={() => setEditorOpen(true)}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-3 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                >
                  <Pencil className="h-4 w-4" />
                  Edit copy / redact
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportImage()}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-3 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                >
                  <Download className="h-4 w-4" />
                  Export original
                </button>
                <button
                  type="button"
                  onClick={() => void handleTrashOrRestore()}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-3 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                >
                  {detail.summary.deletedAt ? (
                    <>
                      <RotateCcw className="h-4 w-4" />
                      Restore from trash
                    </>
                  ) : (
                    <>
                      <Trash2 className="h-4 w-4" />
                      Move to trash
                    </>
                  )}
                </button>
                {detail.summary.deletedAt && (
                  <button
                    type="button"
                    onClick={() => void handlePurgeSingle()}
                    className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md bg-[var(--danger)] px-3 text-sm font-medium text-white hover:opacity-90"
                  >
                    <Trash2 className="h-4 w-4" />
                    Delete permanently
                  </button>
                )}
              </div>
            </>
          )}

          {tab === "text" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  OCR status:{" "}
                  <span className="font-normal text-[var(--text-secondary)]">
                    {detail.summary.ocrStatus}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleRetryOcr()}
                  className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50"
                >
                  <RefreshCw className="h-3 w-3" />
                  Run OCR
                </button>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">
                    Raw recognition
                  </span>
                  {detail.rawOcrText && (
                    <button
                      type="button"
                      onClick={() => void handleCopy(detail.rawOcrText!, "Text")}
                      className="inline-flex items-center gap-1 text-[11px] text-[var(--primary)] hover:underline"
                    >
                      <Copy className="h-3 w-3" /> Copy
                    </button>
                  )}
                </div>
                <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-md border border-[var(--border-subtle)] bg-[var(--surface)] p-2.5 font-sans text-xs text-[var(--text-primary)]">
                  {detail.rawOcrText || "No text found yet."}
                </pre>
              </div>

              <div>
                <label
                  htmlFor="inspector-correction"
                  className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Your edited text (always searchable)
                </label>
                <textarea
                  id="inspector-correction"
                  rows={4}
                  value={correctionDraft}
                  onChange={(e) => setCorrectionDraft(e.target.value)}
                  placeholder="Enter corrected text..."
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--canvas)] p-2 text-xs text-[var(--text-primary)]"
                />
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={savingCorrection}
                    onClick={() => void handleSaveCorrection()}
                    className="rounded-md bg-[var(--primary)] px-3 py-1.5 text-xs font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-hover)] disabled:opacity-60"
                  >
                    {savingCorrection ? "Saving..." : "Save correction"}
                  </button>
                  {(detail.correctedText || detail.rawOcrText) && (
                    <button
                      type="button"
                      onClick={() => void handleExportText()}
                      className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                    >
                      Export TXT
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === "qr" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Decoded QR codes
                </span>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleRescanQr()}
                  className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50"
                >
                  <RefreshCw className="h-3 w-3" />
                  Rescan
                </button>
              </div>

              {detail.qrCodes.length === 0 ? (
                <div className="flex flex-col items-center rounded-lg border border-dashed border-[var(--border)] py-8 text-center text-xs text-[var(--text-secondary)]">
                  <QrCode className="mb-2 h-6 w-6 text-[var(--text-muted)]" />
                  No QR codes detected in this screenshot.
                </div>
              ) : (
                detail.qrCodes.map((qr) => (
                  <div
                    key={qr.id}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-xs"
                  >
                    <div className="mb-1 flex items-center justify-between">
                      <span className="rounded bg-[var(--canvas)] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--text-secondary)]">
                        {qr.payloadType}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopy(qr.payloadText, "QR payload")}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--primary)] hover:underline"
                      >
                        <Copy className="h-3 w-3" /> Copy
                      </button>
                    </div>
                    <p className="break-all font-mono text-[11px] text-[var(--text-primary)]">
                      {qr.payloadText}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmPurgeOpen}
        title="Delete permanently?"
        description={
          detail
            ? `Permanently delete "${detail.summary.displayName}" from your SnapVault library? External source files are never deleted.`
            : ""
        }
        confirmLabel="Delete permanently"
        danger
        onConfirm={() => void confirmPurgeSingle()}
        onCancel={() => setConfirmPurgeOpen(false)}
      />

      {editorOpen && detail && (
        <ScreenshotEditorModal
          screenshotId={detail.summary.id}
          filename={detail.summary.displayName}
          onClose={() => setEditorOpen(false)}
          onSaved={onChanged}
          onNotify={notify}
        />
      )}
    </aside>
  );
}
