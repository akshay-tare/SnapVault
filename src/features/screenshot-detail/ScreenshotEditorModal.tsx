/**
 * Non-destructive HTML5 Canvas screenshot editor and redaction modal.
 *
 * Supports opaque black redaction (permanently replaces underlying pixels on export),
 * highlight rectangles, outline boxes, 90° rotation, and undo. Saves flattened output
 * either as a new library copy or a downloaded PNG — never modifying the original file.
 */
import { useEffect, useRef, useState } from "react";
import { Download, Highlighter, RotateCw, Save, Square, Undo2, X } from "lucide-react";
import { ipcClient } from "@/shared/ipc/client";

type Tool = "highlight" | "redact" | "box";

interface Annotation {
  tool: Tool;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ScreenshotEditorModalProps {
  screenshotId: string;
  filename: string;
  onClose: () => void;
  onSaved: () => void;
  onNotify: (msg: string) => void;
}

export function ScreenshotEditorModal({
  screenshotId,
  filename,
  onClose,
  onSaved,
  onNotify,
}: ScreenshotEditorModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [rotation, setRotation] = useState(0); // 0, 90, 180, 270
  const [tool, setTool] = useState<Tool>("redact");
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    ipcClient
      .getImageDataUrl(screenshotId, "original")
      .then((url) => {
        if (cancelled) return;
        const img = new Image();
        img.onload = () => {
          if (!cancelled) setImgEl(img);
        };
        img.src = url;
      })
      .catch(() => onNotify("Failed to load original image for editing."));
    return () => {
      cancelled = true;
    };
  }, [screenshotId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !imgEl) return;
    const swapped = rotation === 90 || rotation === 270;
    canvas.width = swapped ? imgEl.naturalHeight : imgEl.naturalWidth;
    canvas.height = swapped ? imgEl.naturalWidth : imgEl.naturalHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.drawImage(imgEl, -imgEl.naturalWidth / 2, -imgEl.naturalHeight / 2);
    ctx.restore();

    const list = draft ? [...annotations, draft] : annotations;
    for (const a of list) {
      if (a.tool === "redact") {
        // True opaque pixel replacement (strips underlying pixels on export)
        ctx.fillStyle = "#000000";
        ctx.fillRect(a.x, a.y, a.w, a.h);
      } else if (a.tool === "highlight") {
        ctx.fillStyle = "rgba(250, 204, 21, 0.38)";
        ctx.fillRect(a.x, a.y, a.w, a.h);
      } else {
        ctx.strokeStyle = "#ef4444";
        ctx.lineWidth = Math.max(3, Math.round(canvas.width / 350));
        ctx.strokeRect(a.x, a.y, a.w, a.h);
      }
    }
  }, [imgEl, rotation, annotations, draft]);

  const toCanvasCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = toCanvasCoords(e);
    setDraft({ tool, x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!draft) return;
    const pt = toCanvasCoords(e);
    setDraft({ ...draft, w: pt.x - draft.x, h: pt.y - draft.y });
  };

  const handleMouseUp = () => {
    if (!draft) return;
    if (Math.abs(draft.w) > 4 && Math.abs(draft.h) > 4) {
      setAnnotations((prev) => [...prev, draft]);
    }
    setDraft(null);
  };

  const handleSaveCopy = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setSaving(true);
    try {
      const dataUrl = canvas.toDataURL("image/png");
      const base64 = dataUrl.split(",")[1];
      await ipcClient.importImageBytes(`edited-${filename}.png`, base64);
      onNotify("Saved flattened edited copy (original untouched)");
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = `edited-${filename}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
    onNotify("Exported flattened PNG");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Non-destructive screenshot editor"
      className="fixed inset-0 z-50 flex flex-col bg-black/90 text-white"
    >
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/10 px-4">
        <div className="flex items-center gap-2">
          <span className="mr-2 text-sm font-semibold">Edit copy</span>
          {(
            [
              ["redact", "Opaque redact", Square],
              ["highlight", "Highlight", Highlighter],
              ["box", "Outline", Square],
            ] as [Tool, string, typeof Square][]
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTool(id)}
              className={`inline-flex h-8 items-center gap-1.5 rounded px-2.5 text-xs font-medium ${
                tool === id ? "bg-[#345CF4] text-white" : "bg-white/10 hover:bg-white/20"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="inline-flex h-8 items-center gap-1.5 rounded bg-white/10 px-2.5 text-xs font-medium hover:bg-white/20"
          >
            <RotateCw className="h-3.5 w-3.5" />
            Rotate 90°
          </button>
          <button
            type="button"
            disabled={annotations.length === 0}
            onClick={() => setAnnotations((p) => p.slice(0, -1))}
            className="inline-flex h-8 items-center gap-1.5 rounded bg-white/10 px-2.5 text-xs font-medium hover:bg-white/20 disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Undo
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex h-8 items-center gap-1.5 rounded bg-white/10 px-3 text-xs font-medium hover:bg-white/20"
          >
            <Download className="h-3.5 w-3.5" />
            Export PNG
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveCopy()}
            className="inline-flex h-8 items-center gap-1.5 rounded bg-[#345CF4] px-3 text-xs font-medium hover:opacity-90 disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? "Saving…" : "Save as copy"}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close editor"
            className="rounded p-1.5 hover:bg-white/15"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-6">
        {!imgEl ? (
          <div className="text-sm text-white/70">Loading original image…</div>
        ) : (
          <canvas
            ref={canvasRef}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            className="max-h-full max-w-full cursor-crosshair rounded shadow-2xl"
          />
        )}
      </div>
    </div>
  );
}
