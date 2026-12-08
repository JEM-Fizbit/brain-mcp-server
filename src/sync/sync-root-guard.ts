import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";

/**
 * A SharePoint-surface Brain must sit inside a folder that OneDrive is actually syncing.
 *
 * On macOS, OneDrive's live sync roots are File Provider domains under ~/Library/CloudStorage and
 * carry the `com.apple.file-provider-domain-id` attribute on the root. When OneDrive changes its
 * sync layout it can disconnect a root without deleting it; the folder stays writable, so a sync
 * agent pointed at it keeps reporting success while nothing reaches SharePoint (KI-010, Dec 2026).
 * This guard refuses to sync in that state instead.
 */
export const FILE_PROVIDER_ATTR = "com.apple.file-provider-domain-id";

export class SyncRootNotLiveError extends Error {
  readonly code = "SYNC_ROOT_NOT_LIVE";
  constructor(message: string) {
    super(message);
    this.name = "SyncRootNotLiveError";
  }
}

/** Resolves the attribute value, null when absent, "missing" when the folder does not exist, or "unreadable". */
export type XattrReader = (dir: string, name: string) => Promise<string | null | "missing" | "unreadable">;

export const readXattr: XattrReader = (dir, name) =>
  new Promise((resolve) => {
    execFile("/usr/bin/xattr", ["-p", name, dir], { timeout: 10_000 }, (error, stdout, stderr) => {
      if (!error) return resolve(String(stdout).trim() || null);
      const text = String(stderr).toLowerCase();
      if (text.includes("no such xattr")) return resolve(null);
      if (text.includes("no such file")) return resolve("missing");
      resolve("unreadable");
    });
  });

export interface SyncRootCheck {
  /** Sync root the Brain folder sits in, when the check applies. */
  root: string | null;
  domain: string | null;
  /** True when the root was confirmed live; false when the check did not apply or could not read the attribute. */
  verified: boolean;
}

export async function assertLiveSyncRoot(
  brainDir: string,
  options: { surface: string; platform?: NodeJS.Platform; home?: string; readAttr?: XattrReader }
): Promise<SyncRootCheck> {
  const platform = options.platform ?? process.platform;
  if (options.surface !== "sharepoint" || platform !== "darwin") {
    return { root: null, domain: null, verified: false };
  }
  const cloud = path.join(options.home ?? os.homedir(), "Library", "CloudStorage");
  const relative = path.relative(cloud, path.resolve(brainDir));
  // Only OneDrive's macOS sync roots under ~/Library/CloudStorage carry the File Provider attribute.
  // A folder elsewhere (a test fixture, or a non-File-Provider setup) is outside what this guard can judge.
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    return { root: null, domain: null, verified: false };
  }
  const rootName = relative.split(path.sep)[0];
  const root = path.join(cloud, rootName);
  const domain = await (options.readAttr ?? readXattr)(root, FILE_PROVIDER_ATTR);
  if (domain === "unreadable") return { root, domain: null, verified: false };
  if (domain === "missing") {
    throw new SyncRootNotLiveError(
      `The Brain folder is in ${rootName}, which no longer exists, so OneDrive is not syncing it. ` +
        "Refusing to sync; point the profile's brainDir at the live library folder."
    );
  }
  if (!domain) {
    throw new SyncRootNotLiveError(
      `The Brain folder is in ${rootName}, which macOS does not report as a live OneDrive sync folder ` +
        "(no File Provider domain on its root). OneDrive may have disconnected it, so changes written there " +
        "would never reach SharePoint. Refusing to sync; point the profile's brainDir at the live library folder."
    );
  }
  return { root, domain, verified: true };
}
