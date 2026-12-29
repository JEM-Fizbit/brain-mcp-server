import { LOADER_FILE, NOW_FILE, type SourceCategory, type LogOpType } from "../constants.js";
import type {
  ConflictRecord,
  ConflictResolutionResult,
  RevisionActor,
} from "../sync/types.js";
import { contentHash } from "../sync/hash.js";
import type { BrainWriteContext } from "./write-policy.js";
import * as brain from "./brain.js";
import * as git from "./git.js";
import * as log from "./log.js";
import type { BrainRole } from "./registry.js";
import type { SearchResult } from "../search-ranking.js";

export type ReadScope = "brain" | "sources";
export type SearchScope = "brain" | "sources" | "all";
export type WriteMode = "replace" | "append" | "patch";

export interface FileMetadata {
  name: string;
  lines: number;
  bytes: number;
  lastModified: Date;
  staleDays: number | null;
}

export type { SearchResult } from "../search-ranking.js";

export interface BrainSearchOptions {
  /** Omitted-scope discovery only. Exclude companion files and restrict archive candidates. */
  discoveryExclusions?: string[];
  scope?: SearchScope;
  maxResults?: number;
  includeOperational?: boolean;
  /** Future per-file ACL seam; filtering occurs before deterministic ranking. */
  visibleFiles?: ReadonlySet<string>;
}

export interface CommitResult {
  message: string;
}

export interface SyncStatus {
  provider: "filesystem" | "revision";
  hostedFiles: number;
  openConflicts: number;
  latestCursor: string | null;
}

/**
 * Structural files the server hard-depends on (brain_load_context throws without
 * them). They may never be deleted or renamed away via the tools/stores.
 */
const PROTECTED_FILES = new Set<string>([LOADER_FILE, NOW_FILE]);

export function isProtectedStructuralFile(filename: string): boolean {
  return PROTECTED_FILES.has(filename);
}

export function assertStructuralWriteAllowed(
  filename: string,
  role: unknown
): void {
  if (!isProtectedStructuralFile(filename)) return;
  if (role === "owner" || role === "admin") return;
  throw new Error(
    `Structural write access denied for ${filename}: owner or admin role required.`
  );
}

export function assertNotProtected(filename: string, action: string): void {
  if (isProtectedStructuralFile(filename)) {
    throw new Error(
      `Cannot ${action} the protected structural file ${filename} — the server requires ${LOADER_FILE} and ${NOW_FILE}.`
    );
  }
}

export interface FileSnapshot { content: string; revisionId: string; contentHash: string }

export interface BrainStore {
  readonly capabilities: { revisions: boolean };
  readFileSnapshot(brainId: string, filename: string): Promise<FileSnapshot>;
  brainExists(brainId: string): Promise<boolean>;
  readFile(brainId: string, filename: string, scope?: ReadScope): Promise<string>;
  listFiles(brainId: string, scope?: "brain" | "sources"): Promise<FileMetadata[] | string[]>;
  listSources(brainId: string, category?: SourceCategory): Promise<string[]>;
  searchFiles(
    brainId: string,
    query: string,
    options?: BrainSearchOptions
  ): Promise<SearchResult[]>;
  writeFile(
    brainId: string,
    filename: string,
    content: string,
    mode: WriteMode,
    oldContent?: string,
    actor?: RevisionActor,
    role?: BrainRole,
    expectedRevisionId?: string | null,
    writeContext?: BrainWriteContext
  ): Promise<string>;
  deleteFile(
    brainId: string,
    filename: string,
    actor?: RevisionActor
  ): Promise<string>;
  renameFile(
    brainId: string,
    from: string,
    to: string,
    actor?: RevisionActor,
    role?: BrainRole
  ): Promise<string>;
  restoreFile(
    brainId: string,
    filename: string,
    actor?: RevisionActor,
    role?: BrainRole
  ): Promise<string>;
  appendLog(
    brainId: string,
    opType: LogOpType,
    filesTouched: string[],
    summary: string,
    actor?: RevisionActor
  ): Promise<string>;
  readLog(brainId: string, limit?: number, offset?: number): Promise<string>;
  readChange(brainId:string,revisionId:string):Promise<string>;
  commit(
    brainId: string,
    message: string,
    authorIdentity?: string,
    push?: boolean
  ): Promise<CommitResult>;
  syncStatus(brainId: string): Promise<SyncStatus>;
  listConflicts(
    brainId: string,
    status?: "open" | "resolved" | "superseded"
  ): Promise<ConflictRecord[]>;
  resolveConflict(
    brainId: string,
    conflictId: string,
    content: string,
    actor?: RevisionActor,
    role?: BrainRole,
    expectedRevisionId?: string
  ): Promise<ConflictResolutionResult>;
}

export class FilesystemBrainStore implements BrainStore {
  readonly capabilities = { revisions: false };
  async readChange(brainId:string,revisionId:string):Promise<string> {
    return (await import("./filesystem-write-audit.js")).readFilesystemChange(brainId,revisionId);
  }
  async readFileSnapshot(brainId: string, filename: string): Promise<FileSnapshot> {
    const content = await this.readFile(brainId, filename);
    return { content, revisionId: contentHash(content), contentHash: contentHash(content) };
  }
  async brainExists(brainId: string): Promise<boolean> {
    try {
      await brain.listFileNames(brainId);
      return true;
    } catch {
      return false;
    }
  }

  readFile(brainId: string, filename: string, scope: ReadScope = "brain"): Promise<string> {
    return brain.readFile(filename, scope, brainId);
  }

  async listFiles(
    brainId: string,
    scope: "brain" | "sources" = "brain"
  ): Promise<FileMetadata[] | string[]> {
    if (scope === "sources") return brain.listSources(undefined, brainId);
    return brain.listFiles(brainId);
  }

  listSources(brainId: string, category?: SourceCategory): Promise<string[]> {
    return brain.listSources(category, brainId);
  }

  searchFiles(
    brainId: string,
    query: string,
    options: BrainSearchOptions = {}
  ): Promise<SearchResult[]> {
    return brain.searchStructured(query, options, brainId);
  }

  writeFile(
    brainId: string,
    filename: string,
    content: string,
    mode: WriteMode,
    oldContent?: string,
    _actor?: RevisionActor,
    _role?: BrainRole,
    expectedRevisionId?: string | null,
    writeContext?: BrainWriteContext
  ): Promise<string> {
    return brain.updateFile(filename, content, mode, oldContent, brainId, expectedRevisionId,writeContext,_actor);
  }

  deleteFile(
    brainId: string,
    filename: string,
    _actor?: RevisionActor
  ): Promise<string> {
    assertNotProtected(filename, "delete");
    return brain.deleteFile(filename, brainId);
  }

  renameFile(
    brainId: string,
    from: string,
    to: string,
    _actor?: RevisionActor,
    _role?: BrainRole
  ): Promise<string> {
    assertNotProtected(from, "rename");
    return brain.renameFile(from, to, brainId);
  }

  async restoreFile(
    _brainId: string,
    _filename: string,
    _actor?: RevisionActor,
    _role?: BrainRole
  ): Promise<string> {
    throw new Error(
      "Restore is only available on the hosted revision Brain store (the filesystem Brain keeps no deletion history)."
    );
  }

  appendLog(
    brainId: string,
    opType: LogOpType,
    filesTouched: string[],
    summary: string,
    _actor?: RevisionActor
  ): Promise<string> {
    return log.appendLog(opType, filesTouched, summary, brainId);
  }

  readLog(brainId: string, limit?: number, offset?: number): Promise<string> {
    return log.readLog(limit, brainId, offset);
  }

  async commit(
    brainId: string,
    message: string,
    authorIdentity?: string,
    push = false
  ): Promise<CommitResult> {
    return {
      message: await git.commit(message, push, brainId, authorIdentity),
    };
  }

  async syncStatus(_brainId: string): Promise<SyncStatus> {
    return {
      provider: "filesystem",
      hostedFiles: 0,
      openConflicts: 0,
      latestCursor: null,
    };
  }

  async listConflicts(): Promise<ConflictRecord[]> {
    return [];
  }

  async resolveConflict(
    _brainId: string,
    _conflictId: string,
    _content: string,
    _actor?: RevisionActor,
    _role?: BrainRole
  ): Promise<ConflictResolutionResult> {
    throw new Error("Filesystem Brain store has no hosted sync conflicts to resolve.");
  }
}

export const filesystemBrainStore = new FilesystemBrainStore();
