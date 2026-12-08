import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { assertLiveSyncRoot, SyncRootNotLiveError, FILE_PROVIDER_ATTR } = await import(
  path.join(__dirname, "..", "dist", "sync", "sync-root-guard.js")
);

const home = "/Users/tester";
const live = `${home}/Library/CloudStorage/OneDrive-ERSGenomics-Systems&IT/01_ers-brain/brain`;
const dead = `${home}/Library/CloudStorage/OneDrive-SharedLibraries-ERSGenomics/Systems & IT - Documents/01_ers-brain/brain`;
const attrs = (map) => async (dir, name) => (name === FILE_PROVIDER_ATTR && dir in map ? map[dir] : null);

test("local filesystem profiles and other platforms are not checked", async () => {
  assert.deepEqual(await assertLiveSyncRoot("/tmp/brain", { surface: "local_filesystem", platform: "darwin", home }),
    { root: null, domain: null, verified: false });
  assert.deepEqual(await assertLiveSyncRoot(dead, { surface: "sharepoint", platform: "win32", home }),
    { root: null, domain: null, verified: false });
});

test("a live File Provider root passes", async () => {
  const root = `${home}/Library/CloudStorage/OneDrive-ERSGenomics-Systems&IT`;
  const result = await assertLiveSyncRoot(live, { surface: "sharepoint", platform: "darwin", home,
    readAttr: attrs({ [root]: "com.microsoft.OneDrive-mac.FileProvider/Dbfs_Business1_1" }) });
  assert.equal(result.verified, true);
  assert.equal(result.root, root);
});

test("a disconnected root without a File Provider domain is refused", async () => {
  await assert.rejects(
    assertLiveSyncRoot(dead, { surface: "sharepoint", platform: "darwin", home, readAttr: attrs({}) }),
    (error) => error instanceof SyncRootNotLiveError && error.code === "SYNC_ROOT_NOT_LIVE" &&
      error.message.includes("OneDrive-SharedLibraries-ERSGenomics"));
});

test("a sharepoint profile outside CloudStorage is not judged", async () => {
  assert.deepEqual(
    await assertLiveSyncRoot("/Users/tester/Projects/brain", { surface: "sharepoint", platform: "darwin", home, readAttr: attrs({}) }),
    { root: null, domain: null, verified: false });
});

test("an unreadable attribute skips the check instead of blocking sync", async () => {
  const result = await assertLiveSyncRoot(live, { surface: "sharepoint", platform: "darwin", home,
    readAttr: async () => "unreadable" });
  assert.equal(result.verified, false);
});

test("a sync root that no longer exists is refused", async () => {
  await assert.rejects(
    assertLiveSyncRoot(dead, { surface: "sharepoint", platform: "darwin", home, readAttr: async () => "missing" }),
    (error) => error instanceof SyncRootNotLiveError && error.message.includes("no longer exists"));
});
