import { useEffect, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import {
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Maximize2,
  RefreshCw,
  Sparkles,
  Square,
} from "lucide-react";
import { ScreenshotImage } from "@/shared/components/ScreenshotImage";
import { ipcClient, isTauriRuntime } from "@/shared/ipc/client";
import { formatDateTime } from "@/shared/lib/format";

export interface OcrProgressState {
  active: boolean;
  processed: number;
  total: number;
  succeeded: number;
  failed: number;
  currentFile: string;
  cancelled: boolean;
}

interface ExtractedTextItem {
  screenshotId: string;
  displayName: string;
  importedAt: number;
  status: string;
  rawText: string;
  correctedText: string | null;
}

export function ExtractedTextPage({
  refreshToken,
  ocrProgress,
  onChanged,
  onNotify,
  onOpenPreview,
}: {
  refreshToken: number;
  ocrProgress: OcrProgressState;
  onChanged: () => void;
  onNotify: (msg: string) => void;
  onOpenPreview?: (id: string) => void;
}) {
  const [filter, setFilter] = useState<"all" | "extracted" | "failed">("all");
  const [items, setItems] = useState<ExtractedTextItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [runningSingle, setRunningSingle] = useState(false);
  const [startingBatch, setStartingBatch] = useState(false);

  const load = async (showSpinner = false) => {
    if (showSpinner || !hasLoadedOnce) setLoading(true);
    try {
      const data = await ipcClient.listExtractedTextItems(filter === "all" ? undefined : filter);
      setItems(data);
      setHasLoadedOnce(true);
      if (data.length > 0 && !data.some((d) => d.screenshotId === selectedId)) {
        setSelectedId(data[0].screenshotId);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(!hasLoadedOnce);
  }, [filter]);

  // Silent live refresh during background OCR (no flicker)
  useEffect(() => {
    if (hasLoadedOnce) {
      void load(false);
    }
  }, [refreshToken]);

  const active = items.find((i) => i.screenshotId === selectedId) ?? null;

  useEffect(() => {
    setDraft(active?.correctedText ?? "");
  }, [active?.screenshotId, active?.correctedText]);

  const handleSave = async () => {
    if (!active) return;
    setSaving(true);
    try {
      await ipcClient.saveTextCorrection(active.screenshotId, draft);
      onNotify("Correction saved");
      onChanged();
      await load(false);
    } finally {
      setSaving(false);
    }
  };

  const handleRetryOcr = async () => {
    if (!active || runningSingle) return;
    setRunningSingle(true);
    try {
      await ipcClient.retryOcr(active.screenshotId);
      onNotify("OCR completed");
      onChanged();
      await load(false);
    } catch {
      onNotify("Tesseract OCR failed or is unavailable");
    } finally {
      setRunningSingle(false);
    }
  };

  const handleRunAllOcr = async () => {
    if (startingBatch || ocrProgress.active) return;
    setStartingBatch(true);
    try {
      const count = await ipcClient.startBatchOcr();
      if (count === 0) {
        onNotify("All screenshots already have OCR extracted");
      } else {
        onNotify(`Started OCR for ${count} screenshot(s)`);
      }
    } catch (err) {
      const msg =
        typeof err === "object" && err !== null && "safeMessage" in err
          ? String((err as { safeMessage: string }).safeMessage)
          : "Could not start batch OCR";
      onNotify(msg);
    } finally {
      setStartingBatch(false);
    }
  };

  const handleCancelAllOcr = async () => {
    await ipcClient.cancelBatchOcr();
    onNotify("Stopping OCR after current image…");
  };

  const handleExport = async () => {
    if (!active || !isTauriRuntime()) return;
    const content = active.correctedText || active.rawText;
    if (!content) return;
    const dest = await save({
      defaultPath: `${active.displayName}.txt`,
      title: "Export Extracted Text",
      filters: [{ name: "Text", extensions: ["txt"] }],
    });
    if (!dest) return;
    await ipcClient.exportExtractedText(dest, content);
    onNotify("Text exported");
  };

  const handleCopy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    onNotify("Text copied");
  };

  const isBatchActive = ocrProgress.active || startingBatch;
  const pct =
    ocrProgress.total > 0
      ? Math.min(100, Math.round((ocrProgress.processed / ocrProgress.total) * 100))
      : 0;
  const showFinishedSummary = !isBatchActive && ocrProgress.total > 0;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-6 py-3.5">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">Extracted text</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Two-pane local OCR reading workspace. User corrections never overwrite raw OCR.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {isBatchActive ? (
            <button
              type="button"
              onClick={() => void handleCancelAllOcr()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--danger)] px-3 text-xs font-medium text-white hover:opacity-90"
            >
              <Square className="h-3 w-3 fill-current" />
              Stop OCR
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleRunAllOcr()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--primary)] px-3 text-xs font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-hover)]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Run OCR for all
            </button>
          )}

          <div className="inline-flex overflow-hidden rounded-md border border-[var(--border)] text-xs">
            {(["all", "extracted", "failed"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`px-3 py-1.5 font-medium capitalize ${
                  filter === f
                    ? "bg-[var(--selected-bg)] text-[var(--primary)]"
                    : "bg-[var(--canvas)] text-[var(--text-secondary)] hover:bg-[var(--surface)]"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Live batch OCR progress banner */}
      {isBatchActive && (
        <div className="shrink-0 border-b border-[var(--primary)]/25 bg-[var(--selected-bg)] px-6 py-3">
          <div className="mb-1.5 flex items-center justify-between gap-4 text-xs">
            <div className="flex min-w-0 items-center gap-2">
              <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--primary)]" />
              <span className="tabular font-semibold text-[var(--text-primary)]">
                {ocrProgress.total > 0
                  ? `Extracting text: ${ocrProgress.processed} / ${ocrProgress.total} (${pct}%)`
                  : "Preparing OCR queue…"}
              </span>
              {ocrProgress.currentFile && (
                <span className="truncate text-[var(--text-secondary)]">
                  · {ocrProgress.currentFile}
                </span>
              )}
            </div>
            <div className="tabular shrink-0 text-[11px] font-medium text-[var(--text-secondary)]">
              {ocrProgress.succeeded} ok · {ocrProgress.failed} failed
            </div>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--canvas)]">
            <div
              className={`h-full rounded-full bg-[var(--primary)] transition-all duration-200 ${
                ocrProgress.total === 0 ? "w-1/3 animate-pulse" : ""
              }`}
              style={ocrProgress.total > 0 ? { width: `${pct}%` } : undefined}
            />
          </div>
        </div>
      )}

      {/* Finished / cancelled summary banner */}
      {showFinishedSummary && (
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface)] px-6 py-2 text-xs text-[var(--text-secondary)]">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-3.5 w-3.5 text-[var(--success)]" />
            <span className="tabular font-medium text-[var(--text-primary)]">
              {ocrProgress.cancelled ? "OCR stopped" : "OCR complete"}: {ocrProgress.processed} /{" "}
              {ocrProgress.total}
            </span>
            <span className="tabular">
              ({ocrProgress.succeeded} ok, {ocrProgress.failed} failed)
            </span>
          </div>
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left list */}
        <div className="w-80 shrink-0 overflow-y-auto border-r border-[var(--border-subtle)] bg-[var(--surface)]/50">
          {loading ? (
            <div className="p-4 text-xs text-[var(--text-secondary)]">Loading…</div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center p-8 text-center text-xs text-[var(--text-secondary)]">
              <FileText className="mb-2 h-7 w-7 text-[var(--text-muted)]" />
              No screenshots match this filter.
            </div>
          ) : (
            items.map((item) => {
              const excerpt = item.correctedText || item.rawText;
              const isSelected = item.screenshotId === selectedId;
              const statusDot =
                item.status === "completed"
                  ? "bg-[var(--success)]"
                  : item.status === "failed"
                    ? "bg-[var(--danger)]"
                    : "bg-[var(--border)]";
              return (
                <button
                  key={item.screenshotId}
                  type="button"
                  onClick={() => setSelectedId(item.screenshotId)}
                  className={`flex w-full items-start gap-2.5 border-b border-[var(--border-subtle)] p-3 text-left transition ${
                    isSelected ? "bg-[var(--selected-bg)]" : "hover:bg-[var(--surface-hover)]"
                  }`}
                >
                  <div className="h-10 w-14 shrink-0 overflow-hidden rounded bg-[var(--surface)]">
                    <ScreenshotImage id={item.screenshotId} alt={item.displayName} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDot}`} />
                      <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {item.displayName}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">
                      {excerpt || (item.status === "no_text" ? "No readable text" : `Status: ${item.status}`)}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right reading pane */}
        <div className="flex-1 overflow-y-auto p-6">
          {!active ? (
            <div className="flex h-full items-center justify-center text-sm text-[var(--text-secondary)]">
              Select a screenshot to inspect or correct its text.
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="truncate text-base font-semibold text-[var(--text-primary)]">
                    {active.displayName}
                  </h2>
                  <p className="tabular text-xs text-[var(--text-muted)]">
                    {formatDateTime(active.importedAt)} · Status:{" "}
                    <span className="font-medium text-[var(--text-secondary)]">{active.status}</span>
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={runningSingle}
                    onClick={() => void handleRetryOcr()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${runningSingle ? "animate-spin" : ""}`} />
                    {runningSingle ? "Running OCR…" : "Run OCR"}
                  </button>
                  {(active.correctedText || active.rawText) && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleCopy(active.correctedText || active.rawText)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                      >
                        <Copy className="h-3.5 w-3.5" /> Copy
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExport()}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--primary)] px-2.5 text-xs font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-hover)]"
                      >
                        <Download className="h-3.5 w-3.5" /> Export TXT
                      </button>
                    </>
                  )}
                </div>
              </div>

              {runningSingle && (
                <div className="overflow-hidden rounded-lg border border-[var(--primary)]/30 bg-[var(--selected-bg)] p-3 text-xs">
                  <div className="mb-1.5 flex items-center gap-2 font-medium text-[var(--primary)]">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    Extracting text from {active.displayName}…
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--canvas)]">
                    <div className="h-full w-2/3 animate-pulse rounded-full bg-[var(--primary)]" />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
                {/* Image preview */}
                <div className="flex flex-col">
                  <div className="mb-1.5 flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                      Screenshot preview
                    </h3>
                    {onOpenPreview && (
                      <button
                        type="button"
                        onClick={() => onOpenPreview(active.screenshotId)}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--primary)] hover:bg-[var(--selected-bg)]"
                      >
                        <Maximize2 className="h-3 w-3" /> Full screen
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenPreview?.(active.screenshotId)}
                    title="Click to open full screen preview"
                    className="flex h-[360px] w-full cursor-zoom-in items-center justify-center overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 transition hover:border-[var(--primary)]"
                  >
                    <ScreenshotImage
                      id={active.screenshotId}
                      alt={active.displayName}
                      variant="original"
                      className="max-h-full max-w-full rounded object-contain"
                    />
                  </button>
                </div>

                {/* Text & correction */}
                <div className="space-y-4">
                  <div>
                    <h3 className="mb-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                      Raw recognition
                    </h3>
                    <pre className="max-h-[160px] min-h-[96px] overflow-y-auto whitespace-pre-wrap rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3.5 font-sans text-sm text-[var(--text-primary)]">
                      {active.rawText ||
                        (active.status === "no_text"
                          ? "OCR completed — no readable text detected in this screenshot."
                          : "No raw OCR text available yet. Click Run OCR or Run OCR for all.")}
                    </pre>
                  </div>

                  <div>
                    <label
                      htmlFor="text-page-correction"
                      className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      My correction (searchable)
                    </label>
                    <textarea
                      id="text-page-correction"
                      rows={6}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      placeholder="Enter corrected or transcribed text..."
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--canvas)] p-3 text-sm text-[var(--text-primary)]"
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSave()}
                      className="mt-2 rounded-md bg-[var(--primary)] px-4 py-1.5 text-xs font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-hover)] disabled:opacity-60"
                    >
                      {saving ? "Saving..." : "Save correction"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
