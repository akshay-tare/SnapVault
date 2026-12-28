import { useEffect, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { Copy, Download, FileText, RefreshCw } from "lucide-react";
import { ScreenshotImage } from "@/shared/components/ScreenshotImage";
import { ipcClient, isTauriRuntime } from "@/shared/ipc/client";
import { formatDateTime } from "@/shared/lib/format";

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
  onChanged,
  onNotify,
}: {
  refreshToken: number;
  onChanged: () => void;
  onNotify: (msg: string) => void;
}) {
  const [filter, setFilter] = useState<"all" | "extracted" | "failed">("all");
  const [items, setItems] = useState<ExtractedTextItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await ipcClient.listExtractedTextItems(filter === "all" ? undefined : filter);
      setItems(data);
      if (data.length > 0 && !data.some((d) => d.screenshotId === selectedId)) {
        setSelectedId(data[0].screenshotId);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [filter, refreshToken]);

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
      await load();
    } finally {
      setSaving(false);
    }
  };

  const handleRetryOcr = async () => {
    if (!active) return;
    try {
      await ipcClient.retryOcr(active.screenshotId);
      onNotify("OCR completed");
      onChanged();
      await load();
    } catch {
      onNotify("Tesseract OCR is not installed on this system");
    }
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

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-6 py-3.5">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">Extracted text</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Two-pane local OCR reading workspace. User corrections never overwrite raw OCR.
          </p>
        </div>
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
                    <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {item.displayName}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">
                      {excerpt || `Status: ${item.status}`}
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
            <div className="max-w-3xl space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    {active.displayName}
                  </h2>
                  <p className="tabular text-xs text-[var(--text-muted)]">
                    {formatDateTime(active.importedAt)} · Status: {active.status}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRetryOcr()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Run OCR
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

              <div>
                <h3 className="mb-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                  Raw recognition
                </h3>
                <pre className="min-h-[96px] whitespace-pre-wrap rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 font-sans text-sm text-[var(--text-primary)]">
                  {active.rawText || "No raw OCR text available yet."}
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
          )}
        </div>
      </div>
    </div>
  );
}
