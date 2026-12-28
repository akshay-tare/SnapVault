/**
 * Root desktop application shell for SnapVault.
 *
 * Coordinates the 56 px top bar (global `Ctrl+K` search, screen Capture, Import),
 * 224 px sidebar navigation, active feature route, optional right inspector, bottom
 * live sync / OCR progress bar, drag-and-drop and `Ctrl+V` import handlers, fullscreen
 * preview modal (`←`/`→`, Fit/100%), and Trash Undo toasts.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  FileText,
  FolderKanban,
  Grid,
  HardDrive,
  Images,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  bumpRefresh,
  setActiveCategoryId,
  setActiveCollectionId,
  setActiveTagId,
  setInspectorOpen,
  setSearchQuery,
  useAppDispatch,
  useAppSelector,
} from "@/app/store/store";
import { DuplicatesPage } from "@/features/duplicates/DuplicatesPage";
import {
  ExtractedTextPage,
  type OcrProgressState,
} from "@/features/extracted-text/ExtractedTextPage";
import { LibraryPage } from "@/features/library/LibraryPage";
import { OnboardingPage } from "@/features/onboarding/OnboardingPage";
import {
  CategoriesPage,
  CollectionsPage,
  TagsPage,
} from "@/features/organization/OrganizationPages";
import { QrCodesPage } from "@/features/qr-codes/QrCodesPage";
import { ScreenshotInspector } from "@/features/screenshot-detail/ScreenshotInspector";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { LogoMark } from "@/shared/components/LogoMark";
import { ScreenshotImage } from "@/shared/components/ScreenshotImage";
import { ipcClient, isTauriRuntime } from "@/shared/ipc/client";
import type {
  AppStateDto,
  CategoryDto,
  CollectionDto,
  LibraryCounts,
  ScreenshotSummary,
  TagDto,
} from "@/shared/ipc/types";
import { formatFileSize } from "@/shared/lib/format";

type RouteId =
  | "all"
  | "recent"
  | "favorites"
  | "categories"
  | "tags"
  | "collections"
  | "duplicates"
  | "text"
  | "qr"
  | "trash"
  | "settings";

const EMPTY_COUNTS: LibraryCounts = {
  all: 0,
  recent: 0,
  favorites: 0,
  duplicates: 0,
  extractedText: 0,
  qrCodes: 0,
  trash: 0,
  totalBytes: 0,
};

export function App() {
  const dispatch = useAppDispatch();
  const {
    theme,
    searchQuery,
    sortBy,
    sortDir,
    selectedId,
    inspectorOpen,
    activeCategoryId,
    activeTagId,
    activeCollectionId,
    activeFormat,
    refreshToken,
  } = useAppSelector((s) => s.ui);

  const [appState, setAppState] = useState<AppStateDto | null>(null);
  const [booting, setBooting] = useState(true);
  const [route, setRoute] = useState<RouteId>("all");
  const [counts, setCounts] = useState<LibraryCounts>(EMPTY_COUNTS);
  const [items, setItems] = useState<ScreenshotSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 100;
  const [loadingList, setLoadingList] = useState(false);
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [tags, setTags] = useState<TagDto[]>([]);
  const [collections, setCollections] = useState<CollectionDto[]>([]);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previewZoom100, setPreviewZoom100] = useState(false);
  const [toast, setToast] = useState<{ message: string; undoIds?: string[] } | null>(null);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [syncState, setSyncState] = useState<{
    active: boolean;
    processed: number;
    total: number;
    currentFile: string;
  }>({ active: false, processed: 0, total: 0, currentFile: "" });
  const [ocrProgress, setOcrProgress] = useState<OcrProgressState>({
    active: false,
    processed: 0,
    total: 0,
    succeeded: 0,
    failed: 0,
    currentFile: "",
    cancelled: false,
  });
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Sync theme to document root
  useEffect(() => {
    const resolved =
      theme === "system"
        ? window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : theme;
    document.documentElement.setAttribute("data-theme", resolved);
  }, [theme]);

  // Global keyboard shortcuts (Ctrl+K / Escape / ArrowLeft / ArrowRight in preview)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "Escape") {
        if (previewId) {
          setPreviewId(null);
          setPreviewZoom100(false);
        }
      } else if (previewId && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        const idx = items.findIndex((i) => i.id === previewId);
        if (idx !== -1) {
          const nextIdx = e.key === "ArrowRight" ? idx + 1 : idx - 1;
          if (nextIdx >= 0 && nextIdx < items.length) {
            setPreviewId(items[nextIdx].id);
            setPreviewZoom100(false);
          }
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [previewId, items]);

  // Initial app state check
  useEffect(() => {
    if (!isTauriRuntime()) {
      setAppState({
        initialized: false,
        libraryId: null,
        libraryPath: null,
        suggestedLibraryPath: "",
        suggestedScreenshotsFolder: null,
        schemaVersion: 5,
        ocrAvailable: false,
      });
      setBooting(false);
      return;
    }

    ipcClient
      .getAppState()
      .then((s) => setAppState(s))
      .catch(() =>
        setAppState({
          initialized: false,
          libraryId: null,
          libraryPath: null,
          suggestedLibraryPath: "",
          suggestedScreenshotsFolder: null,
          schemaVersion: 5,
          ocrAvailable: false,
        }),
      )
      .finally(() => setBooting(false));
  }, []);

  // Explicit Ctrl+V clipboard image import (never polls clipboard automatically)
  useEffect(() => {
    if (!isTauriRuntime() || !appState?.initialized) return;
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (!file) continue;
          e.preventDefault();
          const reader = new FileReader();
          reader.onload = async () => {
            const result = typeof reader.result === "string" ? reader.result : "";
            const base64 = result.includes(",") ? result.split(",")[1] : result;
            if (!base64) return;
            const ext = file.type.split("/")[1] || "png";
            const ts = new Date().toISOString().replace(/[:.]/g, "-");
            try {
              const res = await ipcClient.importImageBytes(`clipboard-${ts}.${ext}`, base64);
              showToast(
                res.duplicates > 0
                  ? "Clipboard image already in library (duplicate)"
                  : "Pasted screenshot imported",
              );
              dispatch(bumpRefresh());
            } catch {
              showToast("Failed to import clipboard image.");
            }
          };
          reader.readAsDataURL(file);
          break;
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [appState?.initialized, dispatch]);

  // Listen to native library change, sync progress, and batch OCR progress events
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlistenLib: (() => void) | undefined;
    let unlistenSync: (() => void) | undefined;
    let unlistenOcr: (() => void) | undefined;
    listen("library:changed", () => {
      dispatch(bumpRefresh());
    })
      .then((fn) => {
        unlistenLib = fn;
      })
      .catch(() => undefined);
    listen<{
      active: boolean;
      processed: number;
      total: number;
      currentFile: string;
    }>("sync:progress", (event) => {
      setSyncState(event.payload);
    })
      .then((fn) => {
        unlistenSync = fn;
      })
      .catch(() => undefined);
    listen<OcrProgressState>("ocr:progress", (event) => {
      setOcrProgress(event.payload);
    })
      .then((fn) => {
        unlistenOcr = fn;
      })
      .catch(() => undefined);
    return () => {
      if (unlistenLib) unlistenLib();
      if (unlistenSync) unlistenSync();
      if (unlistenOcr) unlistenOcr();
    };
  }, [dispatch]);

  // Native drag-and-drop import
  useEffect(() => {
    if (!isTauriRuntime() || !appState?.initialized) return;
    let unlisten: (() => void) | undefined;
    getCurrentWebviewWindow()
      .onDragDropEvent(async (event) => {
        if (event.payload.type === "over" || event.payload.type === "enter") {
          setDraggingFiles(true);
        } else if (event.payload.type === "leave") {
          setDraggingFiles(false);
        } else if (event.payload.type === "drop") {
          setDraggingFiles(false);
          const paths = event.payload.paths;
          if (paths && paths.length > 0) {
            try {
              const res = await ipcClient.startImport(paths, "drop");
              const parts = [`${res.accepted} imported`];
              if (res.duplicates > 0) parts.push(`${res.duplicates} duplicate`);
              if (res.skipped > 0) parts.push(`${res.skipped} skipped`);
              if (res.failed > 0) parts.push(`${res.failed} failed`);
              showToast(parts.join(", "));
              dispatch(bumpRefresh());
            } catch {
              showToast("Drop import failed.");
            }
          }
        }
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      if (unlisten) unlisten();
    };
  }, [appState?.initialized, dispatch]);

  // Load counts & org metadata
  const loadMeta = useCallback(async () => {
    if (!appState?.initialized || !isTauriRuntime()) return;
    try {
      const [c, cats, t, cols] = await Promise.all([
        ipcClient.getLibraryCounts(),
        ipcClient.listCategories(),
        ipcClient.listTags(),
        ipcClient.listCollections(),
      ]);
      setCounts(c);
      setCategories(cats);
      setTags(t);
      setCollections(cols);
    } catch {
      // keep previous state on transient error
    }
  }, [appState?.initialized]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta, refreshToken]);

  // Load list of screenshots for current route
  const isGalleryRoute = route === "all" || route === "recent" || route === "favorites" || route === "trash";

  useEffect(() => {
    if (!appState?.initialized || !isGalleryRoute || !isTauriRuntime()) return;

    let cancelled = false;
    setLoadingList(true);

    // Reset to page 1 when route/search/filters/sort change
    // (page itself is in deps below; page changes do not reset)
    const timer = window.setTimeout(() => {
      ipcClient
        .listScreenshots({
          query: searchQuery || undefined,
          favoritesOnly: route === "favorites" || undefined,
          onlyTrashed: route === "trash" || undefined,
          categoryId: activeCategoryId || undefined,
          tagId: activeTagId || undefined,
          collectionId: activeCollectionId || undefined,
          format: activeFormat || undefined,
          sortBy,
          sortDir,
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        })
        .then((res) => {
          if (!cancelled) {
            setItems(res.items);
            setTotal(res.total);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setItems([]);
            setTotal(0);
          }
        })
        .finally(() => {
          if (!cancelled) setLoadingList(false);
        });
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    appState?.initialized,
    isGalleryRoute,
    route,
    searchQuery,
    activeCategoryId,
    activeTagId,
    activeCollectionId,
    activeFormat,
    sortBy,
    sortDir,
    page,
    refreshToken,
  ]);

  useEffect(() => {
    setPage(1);
  }, [route, searchQuery, activeCategoryId, activeTagId, activeCollectionId, activeFormat, sortBy, sortDir]);

  const showToast = (msg: string, undoIds?: string[]) => {
    setToast({ message: msg, undoIds });
    window.setTimeout(() => setToast(null), undoIds ? 6000 : 3500);
  };

  const handleImport = async () => {
    if (!isTauriRuntime()) return;
    try {
      const selected = await open({
        multiple: true,
        title: "Import Screenshots",
        filters: [
          {
            name: "Images",
            extensions: ["png", "jpg", "jpeg", "webp", "bmp"],
          },
        ],
      });
      if (!selected) return;
      const paths = Array.isArray(selected) ? selected : [selected];
      if (paths.length === 0) return;

      const res = await ipcClient.startImport(paths, "manual");
      const parts = [`${res.accepted} imported`];
      if (res.duplicates > 0) parts.push(`${res.duplicates} duplicate`);
      if (res.skipped > 0) parts.push(`${res.skipped} skipped`);
      if (res.failed > 0) parts.push(`${res.failed} failed`);
      showToast(parts.join(", "));
      dispatch(bumpRefresh());
    } catch {
      showToast("Import failed.");
    }
  };

  const handleCapture = async () => {
    if (!isTauriRuntime()) return;
    try {
      const res = await ipcClient.captureScreen();
      showToast(res.accepted > 0 ? "Screen captured into library" : "Capture completed");
      dispatch(bumpRefresh());
    } catch {
      showToast("Screen capture failed.");
    }
  };

  if (booting) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[var(--canvas)] text-sm text-[var(--text-secondary)]">
        Loading SnapVault…
      </div>
    );
  }

  if (!appState?.initialized) {
    return (
      <OnboardingPage
        suggestedPath={appState?.suggestedLibraryPath ?? ""}
        suggestedScreenshotsFolder={appState?.suggestedScreenshotsFolder ?? null}
        onInitialized={(next) => setAppState(next)}
      />
    );
  }

  const navItem = (id: RouteId, label: string, Icon: typeof Images, count?: number) => {
    const active = route === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => {
          setRoute(id);
          if (id === "all") {
            dispatch(setActiveCollectionId(null));
          }
        }}
        className={`flex h-9 w-full items-center justify-between rounded-md px-2.5 text-[13px] font-medium transition ${
          active
            ? "bg-[var(--selected-bg)] text-[var(--primary)]"
            : "text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
        }`}
      >
        <span className="flex items-center gap-2.5">
          <Icon className="h-4 w-4 shrink-0" />
          <span>{label}</span>
        </span>
        {typeof count === "number" && (
          <span className="tabular text-xs font-normal text-[var(--text-muted)]">{count}</span>
        )}
      </button>
    );
  };

  const renderMain = () => {
    if (route === "duplicates") {
      return (
        <DuplicatesPage
          refreshToken={refreshToken}
          collections={collections}
          onChanged={() => dispatch(bumpRefresh())}
          onNotify={showToast}
        />
      );
    }
    if (route === "text") {
      return (
        <ExtractedTextPage
          refreshToken={refreshToken}
          ocrProgress={ocrProgress}
          onChanged={() => dispatch(bumpRefresh())}
          onNotify={showToast}
          onOpenPreview={(id) => setPreviewId(id)}
        />
      );
    }
    if (route === "qr") {
      return <QrCodesPage refreshToken={refreshToken} onNotify={showToast} />;
    }
    if (route === "categories") {
      return (
        <CategoriesPage
          categories={categories}
          onSelectCategory={(id) => {
            dispatch(setActiveCategoryId(id));
            setRoute("all");
          }}
          onChanged={() => dispatch(bumpRefresh())}
          onNotify={showToast}
        />
      );
    }
    if (route === "tags") {
      return (
        <TagsPage
          tags={tags}
          onSelectTag={(id) => {
            dispatch(setActiveTagId(id));
            setRoute("all");
          }}
          onChanged={() => dispatch(bumpRefresh())}
          onNotify={showToast}
        />
      );
    }
    if (route === "collections") {
      return (
        <CollectionsPage
          collections={collections}
          onSelectCollection={(id) => {
            dispatch(setActiveCollectionId(id));
            setRoute("all");
          }}
          onApplySmartFilter={(filterJson) => {
            try {
              const parsed = JSON.parse(filterJson) as { query?: string };
              dispatch(setSearchQuery(parsed.query ?? ""));
            } catch {
              dispatch(setSearchQuery(""));
            }
            setRoute("all");
          }}
          onChanged={() => dispatch(bumpRefresh())}
        />
      );
    }
    if (route === "settings") {
      return <SettingsPage appState={appState} />;
    }

    const metaByRoute: Record<
      "all" | "recent" | "favorites" | "trash",
      { title: string; emptyTitle: string; emptyDesc: string }
    > = {
      all: {
        title: "All screenshots",
        emptyTitle: "No screenshots yet",
        emptyDesc: "Import PNG, JPEG, WebP, or BMP files to build your local screenshot library.",
      },
      recent: {
        title: "Recent",
        emptyTitle: "No recent screenshots",
        emptyDesc: "Recently imported screenshots will appear here.",
      },
      favorites: {
        title: "Favorites",
        emptyTitle: "No favorites yet",
        emptyDesc: "Star screenshots to find them here quickly.",
      },
      trash: {
        title: "Trash",
        emptyTitle: "Trash is empty",
        emptyDesc: "Moved screenshots stay here with their tags and collections until restored.",
      },
    };

    const meta = metaByRoute[route];
    return (
      <LibraryPage
        title={meta.title}
        items={items}
        total={total}
        loading={loadingList}
        page={page}
        pageSize={PAGE_SIZE}
        onPageChange={(nextPage) => setPage(nextPage)}
        isTrash={route === "trash"}
        emptyTitle={meta.emptyTitle}
        emptyDescription={meta.emptyDesc}
        categories={categories}
        tags={tags}
        onImport={() => void handleImport()}
        onChanged={() => dispatch(bumpRefresh())}
        onOpenPreview={(id) => setPreviewId(id)}
      />
    );
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--canvas)]">
      {/* Top bar (56px) */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--canvas)] px-4">
        <div className="flex w-[208px] shrink-0 items-center gap-2.5">
          <LogoMark size={24} />
          <span className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
            SnapVault
          </span>
        </div>

        <div className="relative flex max-w-[720px] flex-1 items-center">
          <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--text-muted)]" />
          <input
            ref={searchInputRef}
            type="search"
            value={searchQuery}
            onChange={(e) => {
              dispatch(setSearchQuery(e.target.value));
              if (!isGalleryRoute) setRoute("all");
            }}
            placeholder="Search screenshots & text inside them ( Ctrl + K )"
            aria-label="Search screenshots"
            className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] pl-9 pr-8 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:bg-[var(--canvas)]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => dispatch(setSearchQuery(""))}
              aria-label="Clear search"
              className="absolute right-2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCapture()}
            title="Capture primary screen (Ctrl+Shift+S)"
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-3 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          >
            <Camera className="h-4 w-4" />
            Capture
          </button>
          <button
            type="button"
            onClick={() => void handleImport()}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[var(--primary)] px-3.5 text-sm font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-hover)]"
          >
            <Upload className="h-4 w-4" />
            Import
          </button>
        </div>
      </header>

      {/* Main workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left sidebar (224px) */}
        <nav
          aria-label="Primary navigation"
          className="flex h-full w-[224px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface)] px-3 py-3"
        >
          <div className="flex-1 space-y-5 overflow-y-auto">
            <div>
              <div className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Library
              </div>
              <div className="space-y-0.5">
                {navItem("all", "All screenshots", Images, counts.all)}
                {navItem("recent", "Recent", Clock, counts.recent)}
                {navItem("favorites", "Favorites", Star, counts.favorites)}
              </div>
            </div>

            <div>
              <div className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Organize
              </div>
              <div className="space-y-0.5">
                {navItem("categories", "Categories", Grid)}
                {navItem("tags", "Tags", Tag)}
                {navItem("collections", "Collections", FolderKanban)}
              </div>
            </div>

            <div>
              <div className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Tools
              </div>
              <div className="space-y-0.5">
                {navItem("duplicates", "Duplicates", Copy, counts.duplicates)}
                {navItem("text", "Extracted text", FileText, counts.extractedText)}
                {navItem("qr", "QR codes", QrCode, counts.qrCodes)}
                {navItem("trash", "Trash", Trash2, counts.trash)}
              </div>
            </div>
          </div>

          <div className="mt-3 space-y-3 border-t border-[var(--border-subtle)] pt-3">
            {navItem("settings", "Settings", Settings)}
            <div className="rounded-lg bg-[var(--canvas)] p-2.5 text-xs">
              <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                <HardDrive className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                Local storage
              </div>
              <div className="tabular mt-1 text-[11px] text-[var(--text-secondary)]">
                {formatFileSize(counts.totalBytes)} used
              </div>
            </div>
          </div>
        </nav>

        {/* Content body */}
        <main className="min-w-0 flex-1 overflow-hidden bg-[var(--canvas)]">{renderMain()}</main>

        {/* Right inspector */}
        {isGalleryRoute && selectedId && inspectorOpen && (
          <ScreenshotInspector
            screenshotId={selectedId}
            categories={categories}
            onClose={() => dispatch(setInspectorOpen(false))}
            onChanged={() => dispatch(bumpRefresh())}
            onOpenPreview={(id) => setPreviewId(id)}
            onNotify={showToast}
          />
        )}
      </div>

      {/* Bottom sync / OCR status bar */}
      <footer className="flex h-7 shrink-0 items-center justify-between border-t border-[var(--border)] bg-[var(--surface)] px-4 text-[11px] text-[var(--text-secondary)]">
        {ocrProgress.active ? (
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <RefreshCw className="h-3 w-3 shrink-0 animate-spin text-[var(--primary)]" />
            <span className="tabular font-medium text-[var(--text-primary)]">
              Scanning text {ocrProgress.processed} / {ocrProgress.total}
            </span>
            <div className="h-1.5 w-36 overflow-hidden rounded-full bg-[var(--border-subtle)]">
              <div
                className="h-full rounded-full bg-[var(--primary)] transition-all duration-200"
                style={{
                  width: `${
                    ocrProgress.total > 0
                      ? Math.min(100, Math.round((ocrProgress.processed / ocrProgress.total) * 100))
                      : 0
                  }%`,
                }}
              />
            </div>
            {ocrProgress.currentFile && (
              <span className="truncate text-[var(--text-muted)]">{ocrProgress.currentFile}</span>
            )}
          </div>
        ) : syncState.active ? (
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <RefreshCw className="h-3 w-3 shrink-0 animate-spin text-[var(--primary)]" />
            <span className="tabular font-medium text-[var(--text-primary)]">
              Syncing {syncState.processed} / {syncState.total}
            </span>
            <div className="h-1.5 w-36 overflow-hidden rounded-full bg-[var(--border-subtle)]">
              <div
                className="h-full rounded-full bg-[var(--primary)] transition-all duration-200"
                style={{
                  width: `${
                    syncState.total > 0
                      ? Math.min(100, Math.round((syncState.processed / syncState.total) * 100))
                      : 0
                  }%`,
                }}
              />
            </div>
            {syncState.currentFile && (
              <span className="truncate text-[var(--text-muted)]">{syncState.currentFile}</span>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="h-3 w-3 text-[var(--success)]" />
            <span>Up to date</span>
          </div>
        )}
        <div className="tabular shrink-0 text-[var(--text-muted)]">
          {counts.all} screenshots · {formatFileSize(counts.totalBytes)}
        </div>
      </footer>

      {/* Drag & drop import overlay */}
      {draggingFiles && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[var(--primary)]/15 backdrop-blur-[1px]">
          <div className="rounded-xl border-2 border-dashed border-[var(--primary)] bg-[var(--canvas)] px-8 py-6 text-center shadow-[var(--shadow-md)]">
            <Upload className="mx-auto mb-2 h-8 w-8 text-[var(--primary)]" />
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              Drop images to import
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Original files remain untouched in their source folders.
            </p>
          </div>
        </div>
      )}

      {/* Fullscreen preview modal */}
      {previewId && (() => {
        const idx = items.findIndex((i) => i.id === previewId);
        const hasPrev = idx > 0;
        const hasNext = idx !== -1 && idx < items.length - 1;
        const activeName = idx !== -1 ? items[idx].displayName : "Screenshot preview";
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Screenshot preview"
            className="fixed inset-0 z-50 flex flex-col bg-black/90 p-4 text-white"
            onClick={() => {
              setPreviewId(null);
              setPreviewZoom100(false);
            }}
          >
            <div
              className="mb-3 flex shrink-0 items-center justify-between gap-4"
              onClick={(e) => e.stopPropagation()}
            >
              <span className="truncate text-sm font-medium">{activeName}</span>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={!hasPrev}
                  onClick={() => {
                    if (hasPrev) {
                      setPreviewId(items[idx - 1].id);
                      setPreviewZoom100(false);
                    }
                  }}
                  aria-label="Previous screenshot"
                  className="inline-flex h-9 items-center gap-1 rounded-md bg-white/15 px-3 text-xs font-medium hover:bg-white/25 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" /> Prev
                </button>
                <button
                  type="button"
                  disabled={!hasNext}
                  onClick={() => {
                    if (hasNext) {
                      setPreviewId(items[idx + 1].id);
                      setPreviewZoom100(false);
                    }
                  }}
                  aria-label="Next screenshot"
                  className="inline-flex h-9 items-center gap-1 rounded-md bg-white/15 px-3 text-xs font-medium hover:bg-white/25 disabled:opacity-40"
                >
                  Next <ChevronRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewZoom100((z) => !z)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-white/15 px-3 text-xs font-medium hover:bg-white/25"
                >
                  {previewZoom100 ? (
                    <>
                      <ZoomOut className="h-4 w-4" /> Fit
                    </>
                  ) : (
                    <>
                      <ZoomIn className="h-4 w-4" /> 100%
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewId(null);
                    setPreviewZoom100(false);
                  }}
                  aria-label="Close preview"
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-white/15 px-3 text-xs font-medium hover:bg-white/25"
                >
                  <X className="h-4 w-4" />
                  Close
                </button>
              </div>
            </div>
            <div
              className={`flex min-h-0 flex-1 ${
                previewZoom100
                  ? "items-start justify-start overflow-auto"
                  : "items-center justify-center overflow-hidden"
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              <ScreenshotImage
                id={previewId}
                alt={activeName}
                variant="original"
                className={
                  previewZoom100
                    ? "max-w-none rounded"
                    : "max-h-full max-w-full rounded object-contain"
                }
              />
            </div>
          </div>
        );
      })()}

      {/* Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-9 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-lg bg-[var(--text-primary)] px-4 py-2 text-xs font-medium text-[var(--canvas)] shadow-[var(--shadow-md)]"
        >
          <span>{toast.message}</span>
          {toast.undoIds && toast.undoIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const ids = toast.undoIds!;
                setToast(null);
                void ipcClient.restoreFromTrash(ids).then(() => dispatch(bumpRefresh()));
              }}
              className="rounded bg-white/20 px-2 py-0.5 text-[11px] font-semibold hover:bg-white/30"
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
