/**
 * Two-pane QR code library view.
 *
 * Lists locally decoded QR payloads alongside source thumbnails. Provides explicit
 * Copy actions and requires a confirmation dialog showing the full URL before opening
 * validated `http://` or `https://` destinations. Non-web payloads remain inert text.
 */
import { useEffect, useState } from "react";
import { Copy, ExternalLink, QrCode, ShieldAlert } from "lucide-react";
import { ScreenshotImage } from "@/shared/components/ScreenshotImage";
import { ipcClient } from "@/shared/ipc/client";
import { formatDateTime } from "@/shared/lib/format";

interface QrLibraryItem {
  id: string;
  screenshotId: string;
  displayName: string;
  payloadText: string;
  payloadType: "url" | "text" | "unknown";
  symbology: string;
  decodedAt: number;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function QrCodesPage({
  refreshToken,
  onNotify,
}: {
  refreshToken: number;
  onNotify: (msg: string) => void;
}) {
  const [items, setItems] = useState<QrLibraryItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirmUrl, setConfirmUrl] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    ipcClient
      .listQrLibraryItems()
      .then((data) => {
        setItems(data);
        if (data.length > 0 && !data.some((d) => d.id === selectedId)) {
          setSelectedId(data[0].id);
        }
      })
      .finally(() => setLoading(false));
  }, [refreshToken]);

  const active = items.find((i) => i.id === selectedId) ?? null;

  const handleCopy = async (payload: string) => {
    await navigator.clipboard.writeText(payload);
    onNotify("QR payload copied");
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="shrink-0 border-b border-[var(--border-subtle)] px-6 py-3.5">
        <h1 className="text-xl font-semibold text-[var(--text-primary)]">QR codes</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Locally decoded QR payloads. Links, Wi-Fi, and payment codes are never executed
          automatically.
        </p>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="w-80 shrink-0 overflow-y-auto border-r border-[var(--border-subtle)] bg-[var(--surface)]/50">
          {loading ? (
            <div className="p-4 text-xs text-[var(--text-secondary)]">Loading…</div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center p-8 text-center text-xs text-[var(--text-secondary)]">
              <QrCode className="mb-2 h-7 w-7 text-[var(--text-muted)]" />
              No QR codes decoded yet.
            </div>
          ) : (
            items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId(item.id)}
                className={`flex w-full items-start gap-2.5 border-b border-[var(--border-subtle)] p-3 text-left transition ${
                  item.id === selectedId ? "bg-[var(--selected-bg)]" : "hover:bg-[var(--surface-hover)]"
                }`}
              >
                <div className="h-10 w-14 shrink-0 overflow-hidden rounded bg-[var(--surface)]">
                  <ScreenshotImage id={item.screenshotId} alt={item.displayName} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {item.displayName}
                    </span>
                    <span className="rounded bg-[var(--canvas)] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--text-secondary)]">
                      {item.payloadType}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-secondary)]">
                    {item.payloadText}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {!active ? (
            <div className="flex h-full items-center justify-center text-sm text-[var(--text-secondary)]">
              Select a decoded QR item to inspect its payload.
            </div>
          ) : (
            <div className="max-w-2xl space-y-5">
              <div className="h-56 w-full overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)]">
                <ScreenshotImage id={active.screenshotId} alt={active.displayName} />
              </div>

              <div>
                <div className="mb-1 flex items-center gap-2">
                  <span className="rounded bg-[var(--surface)] px-2 py-0.5 text-xs font-semibold uppercase text-[var(--text-primary)]">
                    {active.payloadType}
                  </span>
                  <span className="tabular text-xs text-[var(--text-muted)]">
                    Decoded {formatDateTime(active.decodedAt)}
                  </span>
                </div>
                <pre className="mt-2 break-all whitespace-pre-wrap rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 font-mono text-sm text-[var(--text-primary)]">
                  {active.payloadText}
                </pre>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy(active.payloadText)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[var(--primary)] px-3.5 text-sm font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-hover)]"
                >
                  <Copy className="h-4 w-4" /> Copy payload
                </button>
                {active.payloadType === "url" && isSafeHttpUrl(active.payloadText) && (
                  <button
                    type="button"
                    onClick={() => setConfirmUrl(active.payloadText)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--border)] px-3.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                  >
                    <ExternalLink className="h-4 w-4" /> Open website
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {confirmUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-[var(--border)] bg-[var(--surface-raised)] p-5 shadow-[var(--shadow-md)]">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <ShieldAlert className="h-4 w-4 text-[var(--warning)]" />
              Open this website in your browser?
            </div>
            <p className="mb-3 text-xs text-[var(--text-secondary)]">
              External destinations from QR codes may be unsafe. Verify the URL before continuing:
            </p>
            <div className="mb-4 break-all rounded bg-[var(--surface)] p-2.5 font-mono text-xs text-[var(--text-primary)]">
              {confirmUrl}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmUrl(null)}
                className="h-8 rounded-md border border-[var(--border)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
              >
                Cancel
              </button>
              <a
                href={confirmUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setConfirmUrl(null)}
                className="inline-flex h-8 items-center rounded-md bg-[var(--primary)] px-3 text-xs font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-hover)]"
              >
                Open website
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
