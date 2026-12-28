export interface AppStateDto {
  initialized: boolean;
  libraryId: string | null;
  libraryPath: string | null;
  suggestedLibraryPath: string;
  suggestedScreenshotsFolder: string | null;
  schemaVersion: number;
  ocrAvailable: boolean;
}

export interface TagBadge {
  id: string;
  name: string;
}

export interface CollectionBadge {
  id: string;
  name: string;
}

export interface QrCodeDto {
  id: string;
  payloadText: string;
  payloadType: "url" | "text" | "unknown";
  symbology: string;
  decodedAt: number;
}

export interface ScreenshotSummary {
  id: string;
  displayName: string;
  blobHash: string;
  format: string;
  width: number;
  height: number;
  sizeBytes: number;
  importedAt: number;
  capturedAt: number | null;
  favorite: boolean;
  note: string;
  categoryId: string | null;
  categoryName: string | null;
  tags: TagBadge[];
  ocrStatus: string;
  qrCount: number;
  deletedAt: number | null;
  revision: number;
}

export interface ScreenshotDetail {
  summary: ScreenshotSummary;
  sourcePath: string | null;
  rawOcrText: string | null;
  correctedText: string | null;
  qrCodes: QrCodeDto[];
  collections: CollectionBadge[];
  assignmentType: string | null;
  reasonCode: string | null;
}

export interface ListFilter {
  query?: string;
  favoritesOnly?: boolean;
  categoryId?: string;
  tagId?: string;
  collectionId?: string;
  format?: string;
  includeTrashed?: boolean;
  onlyTrashed?: boolean;
  hasQr?: boolean;
  hasOcr?: boolean;
  fromTimestamp?: number;
  toTimestamp?: number;
  sortBy?: "imported" | "captured" | "name" | "size" | "resolution" | "deleted";
  sortDir?: "asc" | "desc";
  limit?: number;
  offset?: number;
}

export interface ListScreenshotsResponse {
  items: ScreenshotSummary[];
  total: number;
}

export interface LibraryCounts {
  all: number;
  recent: number;
  favorites: number;
  duplicates: number;
  extractedText: number;
  qrCodes: number;
  trash: number;
  totalBytes: number;
}

export interface ImportItemOutcome {
  sourcePath: string;
  outcome: "accepted" | "duplicate" | "skipped" | "failed";
  screenshotId: string | null;
  errorMessage: string | null;
}

export interface ImportBatchResult {
  batchId: string;
  discovered: number;
  accepted: number;
  duplicates: number;
  skipped: number;
  failed: number;
  outcomes: ImportItemOutcome[];
}

export interface CategoryDto {
  id: string;
  name: string;
  systemKey: string | null;
  count: number;
}

export interface TagDto {
  id: string;
  name: string;
  count: number;
}

export interface CollectionDto {
  id: string;
  name: string;
  description: string;
  count: number;
  createdAt: number;
}

export interface DuplicateGroupDto {
  blobHash: string;
  sizeBytes: number;
  itemCount: number;
  logicalDuplicateBytes: number;
  items: ScreenshotSummary[];
}

export interface AppErrorDto {
  code: string;
  safeMessage: string;
  retryable: boolean;
  correlationId: string;
}
