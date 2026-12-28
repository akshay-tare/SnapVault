import { useEffect, useState } from "react";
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
  const [src, setSrc] = useState<string | null>(() => imageCache.get(key) ?? null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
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
  }, [id, key, variant]);

  if (failed) {
    return (
      <div className="flex h-full w-full items-center justify-center text-[var(--text-muted)]">
        <ImageOff className="h-6 w-6" aria-label="Image unavailable" />
      </div>
    );
  }

  if (!src) {
    return <div className="h-full w-full animate-pulse bg-[var(--surface-hover)]" />;
  }

  return <img src={src} alt={alt} className={className} draggable={false} />;
}
