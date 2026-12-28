/**
 * Sole raw Tauri `invoke` boundary for the entire frontend.
 *
 * Every UI component and feature module must communicate with the Rust native
 * core through these typed adapters — never importing `@tauri-apps/api/core` directly.
 */
import { invoke } from "@tauri-apps/api/core";
import type {
  AppStateDto,
  CategoryDto,
  CollectionDto,
  DuplicateGroupDto,
  ImportBatchResult,
  LibraryCounts,
  ListFilter,
  ListScreenshotsResponse,
  ScreenshotDetail,
  TagDto,
} from "./types";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * Only module allowed to call raw Tauri `invoke`.
 * All feature modules use these typed adapters.
 */
export const ipcClient = {
  getAppState: () => invoke<AppStateDto>("get_app_state"),

  initializeLibrary: (libraryPath: string, createIfMissing: boolean) =>
    invoke<AppStateDto>("initialize_library", { libraryPath, createIfMissing }),

  listScreenshots: (filter: ListFilter) =>
    invoke<ListScreenshotsResponse>("list_screenshots", { filter }),

  getScreenshot: (id: string) => invoke<ScreenshotDetail>("get_screenshot", { id }),

  getLibraryCounts: () => invoke<LibraryCounts>("get_library_counts"),

  getImageDataUrl: (id: string, variant: "thumbnail" | "original") =>
    invoke<string>("get_image_data_url", { id, variant }),

  startImport: (paths: string[], sourceKind?: "manual" | "drop") =>
    invoke<ImportBatchResult>("start_import", { paths, sourceKind }),

  setFavorite: (id: string, favorite: boolean) =>
    invoke<number>("set_favorite", { id, favorite }),

  updateNote: (id: string, note: string) => invoke<number>("update_note", { id, note }),

  moveToTrash: (ids: string[]) => invoke<number>("move_to_trash", { ids }),

  restoreFromTrash: (ids: string[]) => invoke<number>("restore_from_trash", { ids }),

  listCategories: () => invoke<CategoryDto[]>("list_categories"),

  setCategory: (screenshotId: string, categoryId: string) =>
    invoke<void>("set_category", { screenshotId, categoryId }),

  listTags: () => invoke<TagDto[]>("list_tags"),

  addTag: (screenshotId: string, tagName: string) =>
    invoke<TagDto>("add_tag", { screenshotId, tagName }),

  removeTag: (screenshotId: string, tagId: string) =>
    invoke<void>("remove_tag", { screenshotId, tagId }),

  listCollections: () => invoke<CollectionDto[]>("list_collections"),

  createCollection: (name: string, description?: string) =>
    invoke<CollectionDto>("create_collection", { name, description }),

  deleteCollection: (collectionId: string) =>
    invoke<void>("delete_collection", { collectionId }),

  addToCollection: (collectionId: string, screenshotIds: string[]) =>
    invoke<number>("add_to_collection", { collectionId, screenshotIds }),

  listDuplicateGroups: () => invoke<DuplicateGroupDto[]>("list_duplicate_groups"),

  purgeItems: (ids: string[]) =>
    invoke<{ deletedCount: number; reclaimedBytes: number }>("purge_items", { ids }),

  retryOcr: (screenshotId: string) => invoke<string>("retry_ocr", { screenshotId }),

  saveTextCorrection: (screenshotId: string, correctedText: string) =>
    invoke<void>("save_text_correction", { screenshotId, correctedText }),

  rescanQr: (screenshotId: string) => invoke<import("./types").QrCodeDto[]>("rescan_qr", { screenshotId }),

  exportScreenshot: (screenshotId: string, destPath: string) =>
    invoke<void>("export_screenshot", { screenshotId, destPath }),

  exportExtractedText: (destPath: string, content: string) =>
    invoke<void>("export_extracted_text", { destPath, content }),

  rebuildSearchIndex: () => invoke<number>("rebuild_search_index"),

  listWatchFolders: () =>
    invoke<
      {
        id: string;
        rootPath: string;
        enabled: boolean;
        recursive: boolean;
        createdAt: number;
        lastScanAt: number | null;
        status: string;
      }[]
    >("list_watch_folders"),

  addWatchFolder: (rootPath: string, recursive: boolean) =>
    invoke("add_watch_folder", { rootPath, recursive }),

  removeWatchFolder: (id: string) => invoke<void>("remove_watch_folder", { id }),

  rescanWatchFolder: (id: string) => invoke<ImportBatchResult>("rescan_watch_folder", { id }),

  getStorageUsage: () =>
    invoke<{
      managedBlobBytes: number;
      thumbnailBytes: number;
      databaseBytes: number;
      trashCount: number;
      totalScreenshots: number;
    }>("get_storage_usage"),

  clearThumbnailCache: () => invoke<number>("clear_thumbnail_cache"),

  listExtractedTextItems: (statusFilter?: "extracted" | "failed") =>
    invoke<
      {
        screenshotId: string;
        displayName: string;
        importedAt: number;
        status: string;
        rawText: string;
        correctedText: string | null;
      }[]
    >("list_extracted_text_items", { statusFilter }),

  listQrLibraryItems: () =>
    invoke<
      {
        id: string;
        screenshotId: string;
        displayName: string;
        payloadText: string;
        payloadType: "url" | "text" | "unknown";
        symbology: string;
        decodedAt: number;
      }[]
    >("list_qr_library_items"),

  listJobs: (limit?: number) =>
    invoke<
      {
        id: string;
        screenshotId: string | null;
        kind: string;
        state: string;
        attempt: number;
        maxAttempts: number;
        safeErrorCode: string | null;
        createdAt: number;
        updatedAt: number;
      }[]
    >("list_jobs", { limit }),

  retryJob: (jobId: string) => invoke<void>("retry_job", { jobId }),

  cancelJob: (jobId: string) => invoke<void>("cancel_job", { jobId }),

  createBackup: (destDir: string) =>
    invoke<{
      backupPath: string;
      screenshotCount: number;
      blobCount: number;
      totalBytes: number;
    }>("create_backup", { destDir }),

  validateBackup: (backupDir: string) =>
    invoke<{
      valid: boolean;
      backupPath: string;
      libraryId: string;
      schemaVersion: number;
      createdAt: number;
      screenshotCount: number;
      blobCount: number;
      totalBytes: number;
    }>("validate_backup", { backupDir }),

  restoreBackup: (backupDir: string, targetDir: string) =>
    invoke<AppStateDto>("restore_backup", { backupDir, targetDir }),

  importImageBytes: (filename: string, dataBase64: string) =>
    invoke<ImportBatchResult>("import_image_bytes", { filename, dataBase64 }),

  listSimilarGroups: (maxDistance?: number) =>
    invoke<
      {
        anchorHash: string;
        maxDistance: number;
        itemCount: number;
        items: import("./types").ScreenshotSummary[];
      }[]
    >("list_similar_groups", { maxDistance }),

  listSmartCollections: () =>
    invoke<{ id: string; name: string; filterJson: string; createdAt: number }[]>(
      "list_smart_collections",
    ),

  createSmartCollection: (name: string, filterJson: string) =>
    invoke<{ id: string; name: string; filterJson: string; createdAt: number }>(
      "create_smart_collection",
      { name, filterJson },
    ),

  deleteSmartCollection: (id: string) => invoke<void>("delete_smart_collection", { id }),

  captureScreen: () => invoke<ImportBatchResult>("capture_screen"),

  startBatchOcr: () => invoke<number>("start_batch_ocr"),

  cancelBatchOcr: () => invoke<void>("cancel_batch_ocr"),

  autoCategorizeAll: () => invoke<number>("auto_categorize_all"),

  renameTag: (tagId: string, newName: string) =>
    invoke<void>("rename_tag", { tagId, newName }),

  deleteTag: (tagId: string) => invoke<void>("delete_tag", { tagId }),

  getTrashRetentionDays: () => invoke<number>("get_trash_retention_days"),

  setTrashRetentionDays: (days: number) => invoke<number>("set_trash_retention_days", { days }),
};
