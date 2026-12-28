/**
 * Settings screen managing theme (Light/Dark/System), watched folders, storage usage,
 * Trash retention, thumbnail cache & search index rebuild, verified backups/restores,
 * background job inspection, and privacy status disclosures.
 */
import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  Coffee,
  FolderPlus,
  HardDrive,
  Monitor,
  Moon,
  RefreshCw,
  ShieldAlert,
  Sun,
  Trash2,
} from "lucide-react";
import { setTheme, useAppDispatch, useAppSelector, type ThemeMode } from "@/app/store/store";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { ipcClient, isTauriRuntime } from "@/shared/ipc/client";
import type { AppStateDto } from "@/shared/ipc/types";
import { formatFileSize } from "@/shared/lib/format";

interface WatchFolder {
  id: string;
  rootPath: string;
  recursive: boolean;
  lastScanAt: number | null;
}

interface StorageUsage {
  managedBlobBytes: number;
  thumbnailBytes: number;
  databaseBytes: number;
  trashCount: number;
  totalScreenshots: number;
}

interface JobItem {
  id: string;
  kind: string;
  state: string;
  attempt: number;
  maxAttempts: number;
  safeErrorCode: string | null;
}

export function SettingsPage({ appState }: { appState: AppStateDto }) {
  const dispatch = useAppDispatch();
  const theme = useAppSelector((s) => s.ui.theme);
  const [folders, setFolders] = useState<WatchFolder[]>([]);
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [trashRetention, setTrashRetention] = useState<number>(30);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [scanningId, setScanningId] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<{
    backupDir: string;
    screenshotCount: number;
    totalBytes: number;
  } | null>(null);

  const load = async () => {
    if (!isTauriRuntime()) return;
    try {
      const [wf, st, jb, ret] = await Promise.all([
        ipcClient.listWatchFolders(),
        ipcClient.getStorageUsage(),
        ipcClient.listJobs(20),
        ipcClient.getTrashRetentionDays(),
      ]);
      setFolders(wf);
      setUsage(st);
      setJobs(jb);
      setTrashRetention(ret);
    } catch {
      // ignore transient errors
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const flash = (msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => setStatusMsg(null), 3500);
  };

  const handleAddFolder = async () => {
    if (!isTauriRuntime()) return;
    const picked = await open({
      directory: true,
      multiple: false,
      title: "Add Watched Folder",
    });
    if (typeof picked !== "string" || !picked.trim()) return;
    try {
      await ipcClient.addWatchFolder(picked, true);
      await load();
      flash("Folder added");
    } catch {
      flash("Could not add folder (must be outside the SnapVault library).");
    }
  };

  const handleAddDefaultScreenshotsFolder = async () => {
    const target = appState.suggestedScreenshotsFolder;
    if (!target) return;
    try {
      const added = (await ipcClient.addWatchFolder(target, true)) as { id?: string };
      if (added?.id) {
        const res = await ipcClient.rescanWatchFolder(added.id);
        flash(`Watching Screenshots folder (${res.accepted} imported, ${res.duplicates} duplicate)`);
      } else {
        flash("Watching default Screenshots folder");
      }
      await load();
    } catch {
      flash("Could not add default Screenshots folder.");
    }
  };

  const defaultAlreadyWatched =
    Boolean(appState.suggestedScreenshotsFolder) &&
    folders.some((f) => f.rootPath === appState.suggestedScreenshotsFolder);

  const handleRescan = async (id: string) => {
    setScanningId(id);
    flash("Scanning folder for new screenshots…");
    try {
      const res = await ipcClient.rescanWatchFolder(id);
      flash(
        `Scan complete: ${res.accepted} imported, ${res.duplicates} duplicate, ${res.skipped} skipped`,
      );
      await load();
    } catch {
      flash("Folder scan failed.");
    } finally {
      setScanningId(null);
    }
  };

  const handleRemove = async (id: string) => {
    await ipcClient.removeWatchFolder(id);
    await load();
    flash("Watch folder removed (source files untouched)");
  };

  const handleClearThumbs = async () => {
    const freed = await ipcClient.clearThumbnailCache();
    flash(`Cleared thumbnail cache (${formatFileSize(freed)} freed)`);
    await load();
  };

  const handleRebuildIndex = async () => {
    const count = await ipcClient.rebuildSearchIndex();
    flash(`Rebuilt search index for ${count} screenshot(s)`);
  };

  const handleCreateBackup = async () => {
    if (!isTauriRuntime()) return;
    const picked = await open({
      directory: true,
      multiple: false,
      title: "Choose Backup Destination Folder",
    });
    if (typeof picked !== "string" || !picked.trim()) return;
    try {
      const res = await ipcClient.createBackup(picked);
      flash(
        `Backup verified: ${res.screenshotCount} screenshot(s), ${formatFileSize(res.totalBytes)}`,
      );
    } catch {
      flash("Backup failed (destination must be outside your active library).");
    }
  };

  const handleRestoreBackup = async () => {
    if (!isTauriRuntime()) return;
    const backupDir = await open({
      directory: true,
      multiple: false,
      title: "Select SnapVault Backup Folder",
    });
    if (typeof backupDir !== "string" || !backupDir.trim()) return;
    try {
      const info = await ipcClient.validateBackup(backupDir);
      setPendingRestore({
        backupDir,
        screenshotCount: info.screenshotCount,
        totalBytes: info.totalBytes,
      });
    } catch {
      flash("Backup validation failed. Current library is unchanged.");
    }
  };

  const confirmRestoreBackup = async () => {
    if (!pendingRestore) return;
    const { backupDir } = pendingRestore;
    setPendingRestore(null);
    try {
      const targetDir = await open({
        directory: true,
        multiple: false,
        title: "Choose Empty Folder for Restored Library",
      });
      if (typeof targetDir !== "string" || !targetDir.trim()) return;
      await ipcClient.restoreBackup(backupDir, targetDir);
      flash("Backup restored and switched to the restored library.");
      await load();
    } catch {
      flash("Restore failed. Current library is unchanged.");
    }
  };

  const themes: { id: ThemeMode; label: string; icon: typeof Sun }[] = [
    { id: "light", label: "Light", icon: Sun },
    { id: "dark", label: "Dark", icon: Moon },
    { id: "system", label: "System", icon: Monitor },
  ];

  return (
    <div className="flex h-full flex-col overflow-y-auto p-6">
      <h1 className="mb-1 text-xl font-semibold text-[var(--text-primary)]">Settings</h1>
      <p className="mb-5 text-xs text-[var(--text-secondary)]">
        Local library configuration, watched folders, storage, and privacy status.
      </p>

      {statusMsg && (
        <div
          role="status"
          className="mb-4 max-w-2xl rounded-md border border-[var(--primary)]/30 bg-[var(--selected-bg)] px-3 py-2 text-xs text-[var(--primary)]"
        >
          {statusMsg}
        </div>
      )}

      <div className="max-w-2xl space-y-5">
        <section className="rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] p-4">
          <h2 className="mb-2 text-sm font-semibold text-[var(--text-primary)]">Appearance</h2>
          <div className="flex gap-2">
            {themes.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => dispatch(setTheme(id))}
                className={`inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-medium ${
                  theme === id
                    ? "border-[var(--primary)] bg-[var(--selected-bg)] text-[var(--primary)]"
                    : "border-[var(--border)] bg-[var(--canvas)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Watched folders</h2>
            <div className="flex items-center gap-2">
              {appState.suggestedScreenshotsFolder && !defaultAlreadyWatched && (
                <button
                  type="button"
                  onClick={() => void handleAddDefaultScreenshotsFolder()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--selected-bg)] px-2.5 text-xs font-medium text-[var(--primary)] hover:opacity-90"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  Watch Screenshots
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleAddFolder()}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                Add folder
              </button>
            </div>
          </div>
          {folders.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">
              No watched folders configured. Source files are always copied, never moved or deleted.
            </p>
          ) : (
            <div className="space-y-2">
              {folders.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--canvas)] px-3 py-2 text-xs"
                >
                  <span className="truncate font-mono text-[var(--text-primary)]">{f.rootPath}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={scanningId === f.id}
                      onClick={() => void handleRescan(f.id)}
                      aria-label="Rescan folder"
                      className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${scanningId === f.id ? "animate-spin" : ""}`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRemove(f.id)}
                      aria-label="Remove folder"
                      className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] p-4">
          <div className="mb-3 flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-[var(--text-secondary)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Storage & index</h2>
          </div>
          {usage && (
            <dl className="mb-3 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <dt className="text-[var(--text-secondary)]">Saved screenshots</dt>
                <dd className="tabular font-medium text-[var(--text-primary)]">
                  {formatFileSize(usage.managedBlobBytes)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--text-secondary)]">Thumbnail cache</dt>
                <dd className="tabular text-[var(--text-primary)]">
                  {formatFileSize(usage.thumbnailBytes)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--text-secondary)]">Database & index</dt>
                <dd className="tabular text-[var(--text-primary)]">
                  {formatFileSize(usage.databaseBytes)}
                </dd>
              </div>
              <div className="flex items-center justify-between pt-1">
                <label htmlFor="trash-retention" className="text-[var(--text-secondary)]">
                  Keep deleted items in Trash
                </label>
                <select
                  id="trash-retention"
                  value={trashRetention}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setTrashRetention(next);
                    void ipcClient
                      .setTrashRetentionDays(next)
                      .then(() =>
                        flash(
                          next === 0
                            ? "Items stay in Trash until you delete them"
                            : `Trash retention set to ${next} days`,
                        ),
                      );
                  }}
                  className="h-7 rounded border border-[var(--border)] bg-[var(--canvas)] px-2 text-xs text-[var(--text-primary)]"
                >
                  <option value={0}>Keep forever</option>
                  <option value={7}>7 days</option>
                  <option value={14}>14 days</option>
                  <option value={30}>30 days</option>
                  <option value={90}>90 days</option>
                </select>
              </div>
            </dl>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleClearThumbs()}
              className="h-8 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
            >
              Clear thumbnail cache
            </button>
            <button
              type="button"
              onClick={() => void handleRebuildIndex()}
              className="h-8 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
            >
              Rebuild search index
            </button>
          </div>
        </section>

        <section className="rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] p-4">
          <h2 className="mb-1 text-sm font-semibold text-[var(--text-primary)]">
            Backup & restore
          </h2>
          <p className="mb-3 text-xs text-[var(--text-secondary)]">
            Save a verified backup copy outside your library, or restore into a new folder while
            keeping your current library safe.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleCreateBackup()}
              className="h-8 rounded-md bg-[var(--primary)] px-3 text-xs font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-hover)]"
            >
              Create backup
            </button>
            <button
              type="button"
              onClick={() => void handleRestoreBackup()}
              className="h-8 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
            >
              Restore from backup
            </button>
          </div>
        </section>

        <section className="rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Background jobs ({jobs.length})
            </h2>
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex h-7 items-center gap-1 rounded border border-[var(--border)] bg-[var(--canvas)] px-2 text-xs text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
            >
              <RefreshCw className="h-3 w-3" /> Refresh
            </button>
          </div>
          {jobs.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">No background jobs recorded yet.</p>
          ) : (
            <div className="max-h-48 space-y-1.5 overflow-y-auto">
              {jobs.map((job) => (
                <div
                  key={job.id}
                  className="flex items-center justify-between gap-2 rounded border border-[var(--border-subtle)] bg-[var(--canvas)] px-2.5 py-1.5 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-[var(--text-primary)]">{job.kind}</span>
                    <span className="ml-2 text-[11px] text-[var(--text-muted)]">{job.state}</span>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    {(job.state === "failed" || job.state === "cancelled") && (
                      <button
                        type="button"
                        onClick={() => void ipcClient.retryJob(job.id).then(load)}
                        className="rounded px-2 py-0.5 text-[11px] font-medium text-[var(--primary)] hover:bg-[var(--selected-bg)]"
                      >
                        Retry
                      </button>
                    )}
                    {job.state === "queued" && (
                      <button
                        type="button"
                        onClick={() => void ipcClient.cancelJob(job.id).then(load)}
                        className="rounded px-2 py-0.5 text-[11px] font-medium text-[var(--danger)] hover:bg-[var(--danger-bg)]"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] p-4">
          <h2 className="mb-2 text-sm font-semibold text-[var(--text-primary)]">Library</h2>
          <dl className="space-y-2 text-xs">
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--text-secondary)]">Location</dt>
              <dd className="truncate font-mono text-[var(--text-primary)]">
                {appState.libraryPath ?? "Not initialized"}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--text-secondary)]">Library format</dt>
              <dd className="tabular text-[var(--text-primary)]">v{appState.schemaVersion}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--text-secondary)]">Text recognition</dt>
              <dd className="text-[var(--text-primary)]">
                {appState.ocrAvailable ? "Ready (offline)" : "Not installed on this computer"}
              </dd>
            </div>
          </dl>
        </section>

        <section className="flex items-start gap-3 rounded-lg border border-[var(--warning)]/30 bg-[var(--warning-bg)] p-4 text-xs text-[var(--warning)]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Privacy & protection</p>
            <p className="mt-1">
              Everything stays offline on your computer with no account, cloud upload, or tracking.
              SnapVault does not password-protect this folder yet — use your computer's built-in
              drive encryption (such as BitLocker) for extra protection.
            </p>
          </div>
        </section>

        <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] p-4 text-xs">
          <div>
            <p className="font-semibold text-[var(--text-primary)]">Support SnapVault</p>
            <p className="mt-0.5 text-[var(--text-secondary)]">
              SnapVault is free and open-source. Voluntary support helps keep it maintained.
            </p>
          </div>
          <a
            href="https://buymeacoffee.com/akshaytare"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-[#FFDD00] px-3 font-semibold text-black hover:opacity-90"
          >
            <Coffee className="h-3.5 w-3.5" />
            Buy me a coffee
          </a>
        </section>
      </div>

      <ConfirmDialog
        open={pendingRestore !== null}
        title="Restore validated backup?"
        description={
          pendingRestore
            ? `Valid backup found (${pendingRestore.screenshotCount} screenshots, ${formatFileSize(pendingRestore.totalBytes)}). Choose an empty folder to restore into. Your current library will be retained.`
            : ""
        }
        confirmLabel="Choose folder & restore"
        onConfirm={() => void confirmRestoreBackup()}
        onCancel={() => setPendingRestore(null)}
      />
    </div>
  );
}
