/**
 * First-launch onboarding screen.
 *
 * Pre-fills the OS-default library folder (`Pictures\SnapVault Library`) and offers
 * an opt-in checkbox to watch the default `Pictures\Screenshots` folder immediately.
 */
import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { FolderOpen, ShieldCheck } from "lucide-react";
import { LogoMark } from "@/shared/components/LogoMark";
import { ipcClient, isTauriRuntime } from "@/shared/ipc/client";
import type { AppStateDto } from "@/shared/ipc/types";

interface OnboardingPageProps {
  suggestedPath?: string;
  suggestedScreenshotsFolder?: string | null;
  onInitialized: (state: AppStateDto) => void;
}

export function OnboardingPage({
  suggestedPath = "",
  suggestedScreenshotsFolder = null,
  onInitialized,
}: OnboardingPageProps) {
  const [selectedPath, setSelectedPath] = useState(suggestedPath);
  const [watchDefaultScreenshots, setWatchDefaultScreenshots] = useState(
    Boolean(suggestedScreenshotsFolder),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePickFolder = async () => {
    setError(null);
    if (!isTauriRuntime()) {
      setError("Native folder picker requires the SnapVault desktop window (`pnpm tauri dev`).");
      return;
    }
    try {
      const picked = await open({
        directory: true,
        multiple: false,
        title: "Choose SnapVault Library Folder",
      });
      if (typeof picked === "string" && picked.trim()) {
        setSelectedPath(picked);
      }
    } catch {
      setError("Could not open the folder picker.");
    }
  };

  const handleInitialize = async () => {
    const trimmed = selectedPath.trim();
    if (!trimmed) {
      setError("Choose a folder for your local SnapVault library.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await ipcClient.initializeLibrary(trimmed, true);
      if (watchDefaultScreenshots && suggestedScreenshotsFolder) {
        try {
          const added = (await ipcClient.addWatchFolder(
            suggestedScreenshotsFolder,
            true,
          )) as { id?: string };
          if (added?.id) {
            await ipcClient.rescanWatchFolder(added.id);
          }
        } catch {
          // Non-blocking: user can still manage watch folders in Settings
        }
      }
      onInitialized(next);
    } catch (err) {
      const msg =
        typeof err === "object" && err !== null && "safeMessage" in err
          ? String((err as { safeMessage: string }).safeMessage)
          : "Failed to initialize library folder.";
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-[var(--surface)] p-6">
      <div className="w-full max-w-lg rounded-xl border border-[var(--border)] bg-[var(--surface-raised)] p-8 shadow-[var(--shadow-md)]">
        <div className="mb-6 flex items-center gap-3">
          <LogoMark size={32} />
          <div>
            <h1 className="text-xl font-semibold text-[var(--text-primary)]">SnapVault</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Search the text inside your screenshots — privately on your device.
            </p>
          </div>
        </div>

        <p className="mb-5 text-sm text-[var(--text-secondary)]">
          Choose a folder where SnapVault will store your managed screenshot library and local
          database. Your original source files are never moved or deleted during import.
        </p>

        <div className="mb-4">
          <label
            htmlFor="library-path-input"
            className="mb-1.5 block text-xs font-medium text-[var(--text-primary)]"
          >
            Library location
          </label>
          <div className="flex gap-2">
            <input
              id="library-path-input"
              type="text"
              value={selectedPath}
              onChange={(e) => setSelectedPath(e.target.value)}
              placeholder="C:\Users\You\Pictures\SnapVault Library"
              className="h-9 flex-1 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            <button
              type="button"
              onClick={handlePickFolder}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
            >
              <FolderOpen className="h-4 w-4" />
              Browse
            </button>
          </div>
        </div>

        {suggestedScreenshotsFolder && (
          <label className="mb-4 flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--border)] bg-[var(--canvas)] p-3 text-xs">
            <input
              type="checkbox"
              checked={watchDefaultScreenshots}
              onChange={(e) => setWatchDefaultScreenshots(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--primary)]"
            />
            <span className="min-w-0">
              <span className="block font-medium text-[var(--text-primary)]">
                Watch default screenshots folder
              </span>
              <span className="mt-0.5 block truncate font-mono text-[11px] text-[var(--text-secondary)]">
                {suggestedScreenshotsFolder}
              </span>
              <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">
                New screenshots saved here will be copied into SnapVault automatically. Originals
                remain untouched.
              </span>
            </span>
          </label>
        )}

        <div className="mb-6 flex items-start gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] p-3 text-xs text-[var(--text-secondary)]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
          <span>
            No account, cloud upload, or tracking. Your screenshots stay in this folder on your
            computer.
          </span>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger)]"
          >
            {error}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={handleInitialize}
            className="inline-flex h-9 items-center justify-center rounded-md bg-[var(--primary)] px-4 text-sm font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-hover)] disabled:opacity-60"
          >
            {busy ? "Opening library..." : "Get started"}
          </button>
        </div>
      </div>
    </div>
  );
}
