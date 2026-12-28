/**
 * Full-height two-pane OCR reading and editing workspace.
 *
 * Displays a searchable/filterable screenshot list on the left, side-by-side image
 * preview and detected text on the right (both expandable to full screen), editable
 * searchable corrections that preserve raw OCR, and background "Scan all text" controls.
 */
import { useEffect, useMemo, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import {
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Maximize2,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  X,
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

function StatusBadge({ status }: { status: string }) {
  if (status === "completed") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--success)]">
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" />
        Extracted
      </span>
    );
  }
  if (status === "no_text") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-hover)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
        No text
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger)]">
        Failed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning)]">
      Pending
    </span>
  );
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
  const [listQuery, setListQuery] = useState("");
  const [items, setItems] = useState<ExtractedTextItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [runningSingle, setRunningSingle] = useState(false);
  const [startingBatch, setStartingBatch] = useState(false);
  const [rawFullscreen, setRawFullscreen] = useState(false);

  useEffect(() => {
    if (!rawFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setRawFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rawFullscreen]);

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

  useEffect(() => {
    if (hasLoadedOnce) {
      void load(false);
    }
  }, [refreshToken]);

  const filteredItems = useMemo(() => {
    const q = listQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.displayName.toLowerCase().includes(q) ||
        i.rawText.toLowerCase().includes(q) ||
        (i.correctedText ?? "").toLowerCase().includes(q),
    );
  }, [items, listQuery]);

  const active =
    filteredItems.find((i) => i.screenshotId === selectedId) ??
    items.find((i) => i.screenshotId === selectedId) ??
    null;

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
  const hasCorrectionChanges = active !== null && draft !== (active.correctedText ?? "");
  const wordCount = active?.rawText
    ? active.rawText.trim().split(/\s+/).filter(Boolean).length
    : 0;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--canvas)]">
      {/* Top header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-6 py-3">
        <div>
          <h1 className="text-lg font-semibold leading-6 text-[var(--text-primary)]">
            Extracted text
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Read and edit text found in your screenshots. Your original detected text is always kept safe.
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
              Stop scan
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleRunAllOcr()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--primary)] px-3 text-xs font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-hover)]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Scan all text
            </button>
          )}

          <div className="inline-flex overflow-hidden rounded-md border border-[var(--border)] text-xs">
            {(["all", "extracted", "failed"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`px-3 py-1.5 font-medium capitalize transition ${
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
        <div className="shrink-0 border-b border-[var(--primary)]/25 bg-[var(--selected-bg)] px-6 py-2.5">
          <div className="mb-1.5 flex items-center justify-between gap-4 text-xs">
            <div className="flex min-w-0 items-center gap-2">
              <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--primary)]" />
              <span className="tabular font-semibold text-[var(--text-primary)]">
                {ocrProgress.total > 0
                  ? `Scanning text: ${ocrProgress.processed} / ${ocrProgress.total} (${pct}%)`
                  : "Preparing text scan…"}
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
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--canvas)]">
            <div
              className={`h-full rounded-full bg-[var(--primary)] transition-all duration-200 ${
                ocrProgress.total === 0 ? "w-1/3 animate-pulse" : ""
              }`}
              style={ocrProgress.total > 0 ? { width: `${pct}%` } : undefined}
            />
          </div>
        </div>
      )}

      {showFinishedSummary && (
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface)] px-6 py-1.5 text-xs text-[var(--text-secondary)]">
          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--success)]" />
          <span className="tabular font-medium text-[var(--text-primary)]">
            {ocrProgress.cancelled ? "Scan stopped" : "Scan complete"}: {ocrProgress.processed} /{" "}
            {ocrProgress.total}
          </span>
          <span className="tabular">
            ({ocrProgress.succeeded} ok, {ocrProgress.failed} failed)
          </span>
        </div>
      )}

      {/* Main split workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left list */}
        <div className="flex w-[300px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--surface)]/40">
          <div className="shrink-0 border-b border-[var(--border-subtle)] p-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
              <input
                type="search"
                value={listQuery}
                onChange={(e) => setListQuery(e.target.value)}
                placeholder={`Filter ${items.length} items…`}
                className="h-7.5 w-full rounded-md border border-[var(--border)] bg-[var(--canvas)] pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <div className="p-4 text-xs text-[var(--text-secondary)]">Loading…</div>
            ) : filteredItems.length === 0 ? (
              <div className="flex flex-col items-center p-8 text-center text-xs text-[var(--text-secondary)]">
                <FileText className="mb-2 h-7 w-7 text-[var(--text-muted)]" />
                No screenshots match this filter.
              </div>
            ) : (
              filteredItems.map((item) => {
                const excerpt = (item.correctedText || item.rawText).replace(/\s+/g, " ").trim();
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
                    className={`flex w-full items-start gap-2.5 border-b border-[var(--border-subtle)] border-l-2 p-2.5 text-left transition ${
                      isSelected
                        ? "border-l-[var(--primary)] bg-[var(--selected-bg)]"
                        : "border-l-transparent hover:bg-[var(--surface-hover)]"
                    }`}
                  >
                    <div className="h-11 w-16 shrink-0 overflow-hidden rounded border border-[var(--border-subtle)] bg-[var(--surface)]">
                      <ScreenshotImage id={item.screenshotId} alt={item.displayName} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDot}`} />
                        <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                          {item.displayName}
                        </span>
                      </div>
                      <div className="mt-0.5 line-clamp-1 text-[11px] text-[var(--text-secondary)]">
                        {excerpt ||
                          (item.status === "no_text" ? "No readable text" : "Pending OCR")}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right full-height reading workspace */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden p-5">
          {!active ? (
            <div className="flex h-full items-center justify-center text-sm text-[var(--text-secondary)]">
              Select a screenshot to inspect or correct its text.
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col gap-4">
              {/* Item header bar */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)]/60 px-4 py-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <h2 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {active.displayName}
                    </h2>
                    <StatusBadge status={active.status} />
                  </div>
                  <p className="tabular mt-0.5 text-[11px] text-[var(--text-muted)]">
                    {formatDateTime(active.importedAt)}
                    {wordCount > 0 ? ` · ${wordCount} words` : ""}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={runningSingle}
                    onClick={() => void handleRetryOcr()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${runningSingle ? "animate-spin" : ""}`} />
                    {runningSingle ? "Running…" : "Run OCR"}
                  </button>
                  {(active.correctedText || active.rawText) && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleCopy(active.correctedText || active.rawText)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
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
                <div className="shrink-0 overflow-hidden rounded-lg border border-[var(--primary)]/30 bg-[var(--selected-bg)] px-4 py-2.5 text-xs">
                  <div className="mb-1.5 flex items-center gap-2 font-medium text-[var(--primary)]">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    Extracting text from {active.displayName}…
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--canvas)]">
                    <div className="h-full w-2/3 animate-pulse rounded-full bg-[var(--primary)]" />
                  </div>
                </div>
              )}

              {/* Full-height 2-column content area */}
              <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 xl:grid-cols-[1.25fr_1fr]">
                {/* Left: tall screenshot preview */}
                <div className="flex min-h-[280px] flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                  <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--canvas)]/80 px-3.5 py-2">
                    <span className="text-xs font-semibold text-[var(--text-secondary)]">
                      Screenshot preview
                    </span>
                    {onOpenPreview && (
                      <button
                        type="button"
                        onClick={() => onOpenPreview(active.screenshotId)}
                        className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-[var(--primary)] hover:bg-[var(--selected-bg)]"
                      >
                        <Maximize2 className="h-3 w-3" /> Full screen
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenPreview?.(active.screenshotId)}
                    title="Click to open full screen preview"
                    className="flex min-h-0 flex-1 cursor-zoom-in items-center justify-center overflow-hidden p-4 transition hover:bg-[var(--surface-hover)]/40"
                  >
                    <ScreenshotImage
                      id={active.screenshotId}
                      alt={active.displayName}
                      variant="original"
                      className="max-h-full max-w-full rounded shadow-[var(--shadow-sm)] object-contain"
                    />
                  </button>
                </div>

                {/* Right: stacked Raw OCR + Correction filling full height */}
                <div className="flex min-h-0 flex-col gap-4">
                  <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--canvas)]">
                    <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface)]/60 px-3.5 py-2">
                    <span className="text-xs font-semibold text-[var(--text-secondary)]">
                        Detected text
                      </span>
                      <div className="flex items-center gap-2">
                        {active.rawText && (
                          <span className="tabular text-[11px] text-[var(--text-muted)]">
                            {active.rawText.length} chars
                          </span>
                        )}
                        {active.rawText && (
                          <button
                            type="button"
                            onClick={() => setRawFullscreen(true)}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--primary)] hover:bg-[var(--selected-bg)]"
                          >
                            <Maximize2 className="h-3 w-3" /> Full screen
                          </button>
                        )}
                      </div>
                    </div>
                    <pre className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap p-3.5 font-sans text-[13px] leading-relaxed text-[var(--text-primary)]">
                      {active.rawText ||
                        (active.status === "no_text"
                          ? "OCR completed — no readable text detected in this screenshot."
                          : "No raw OCR text available yet. Click Run OCR or Run OCR for all.")}
                    </pre>
                  </div>

                  <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--canvas)]">
                    <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface)]/60 px-3.5 py-2">
                      <label
                        htmlFor="text-page-correction"
                        className="text-xs font-semibold text-[var(--text-secondary)]"
                      >
                        Your edited text
                      </label>
                      <button
                        type="button"
                        disabled={saving || !hasCorrectionChanges}
                        onClick={() => void handleSave()}
                        className="rounded bg-[var(--primary)] px-2.5 py-1 text-[11px] font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-hover)] disabled:opacity-40"
                      >
                        {saving ? "Saving…" : "Save correction"}
                      </button>
                    </div>
                    <textarea
                      id="text-page-correction"
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      placeholder="Edit or transcribe text here — raw OCR is always preserved…"
                      className="min-h-0 flex-1 resize-none border-0 bg-transparent p-3.5 text-[13px] leading-relaxed text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Fullscreen raw text modal */}
      {rawFullscreen && active && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Raw OCR text full screen"
          className="fixed inset-0 z-50 flex flex-col bg-black/75 p-6 backdrop-blur-[1px]"
          onClick={() => setRawFullscreen(false)}
        >
          <div
            className="mx-auto flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--canvas)] shadow-[var(--shadow-md)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface)] px-5 py-3">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                  {active.displayName} — Raw recognition
                </h2>
                <p className="tabular text-[11px] text-[var(--text-muted)]">
                  {wordCount} words · {active.rawText.length} chars
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy(active.rawText)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                >
                  <Copy className="h-3.5 w-3.5" /> Copy
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--primary)] px-3 text-xs font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-hover)]"
                >
                  <Download className="h-3.5 w-3.5" /> Export TXT
                </button>
                <button
                  type="button"
                  onClick={() => setRawFullscreen(false)}
                  aria-label="Close full screen text"
                  className="rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <pre className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap p-6 font-mono text-sm leading-relaxed text-[var(--text-primary)] select-text">
              {active.rawText}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
