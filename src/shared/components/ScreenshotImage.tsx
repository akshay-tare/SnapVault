/**
 * Lazy-loading screenshot renderer backed by Tauri's async, lock-free image worker.
 *
 * Uses an in-memory cache keyed by `${id}:${variant}` and an `IntersectionObserver`
 * (`rootMargin: 240px`) so switching pages only decodes visible thumbnails instead
 * of mounting all 100 images at once.
 */
import { useEffect, useRef, useState } from "react";
import { ImageOff } from "lucide-react";
import { ipcClient, isTauriRuntime } from "@/shared/ipc/client";

const imageCache = new Map<string, string>();

interface ScreenshotImageProps {
  id: string;
  alt: string;
  variant?: "thumbnail" | "original";
  className?: string;
}

export function ScreenshotImage({
  id,
  alt,
  variant = "thumbnail",
  className = "h-full w-full object-contain",
}: ScreenshotImageProps) {
  const key = `${id}:${variant}`;
  const containerRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(variant === "original" || imageCache.has(key));
  const [src, setSrc] = useState<string | null>(() => imageCache.get(key) ?? null);
  const [failed, setFailed] = useState(false);

  // Lazy-load thumbnails only when near the visible viewport
  useEffect(() => {
    if (visible) return;
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "240px" },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    if (!isTauriRuntime()) {
      setFailed(true);
      return;
    }

    const cached = imageCache.get(key);
    if (cached) {
      setSrc(cached);
      setFailed(false);
      return;
    }

    let cancelled = false;
    setSrc(null);
    setFailed(false);

    ipcClient
      .getImageDataUrl(id, variant)
      .then((url) => {
        if (!cancelled) {
          imageCache.set(key, url);
          setSrc(url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [id, key, variant, visible]);

  if (failed) {
    return (
      <div
        ref={containerRef}
        className="flex h-full w-full items-center justify-center text-[var(--text-muted)]"
      >
        <ImageOff className="h-6 w-6" aria-label="Image unavailable" />
      </div>
    );
  }

  if (!src) {
    return (
      <div
        ref={containerRef}
        className="h-full w-full animate-pulse bg-[var(--surface-hover)]"
      />
    );
  }

  return <img src={src} alt={alt} className={className} draggable={false} />;
}
