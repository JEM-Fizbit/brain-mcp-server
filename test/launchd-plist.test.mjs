import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { installPortableNodeRuntime } from "../scripts/lib/monitor-package.mjs";

const exec = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const scriptPath = path.join(__dirname, "..", "scripts", "write-sync-launchd-plist.mjs");
const cockpitScriptPath = path.join(
  __dirname,
  "..",
  "scripts",
  "write-cockpit-launchd-plist.mjs"
);
const launcherScriptPath = path.join(
  __dirname,
  "..",
  "scripts",
  "install-cockpit-launcher.mjs"
);
const syncHelperScriptPath = path.join(
  __dirname,
  "..",
  "scripts",
  "install-sync-helper-app.mjs"
);
const syncHelperLaunchdScriptPath = path.join(
  __dirname,
  "..",
  "scripts",
  "write-sync-helper-launchd-plist.mjs"
);
const menuBarScriptPath = path.join(
  __dirname,
  "..",
  "scripts",
  "install-brain-menubar-app.mjs"
);
const menuBarLaunchdScriptPath = path.join(
  __dirname,
  "..",
  "scripts",
  "write-brain-menubar-launchd-plist.mjs"
);
const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "brain-launchd-test-"));

// Native fixture with only system-library dependencies; never download a runtime
// or depend on the developer's Homebrew installation in installer tests.
async function portableNodeFixture(root, version = "v26.15.1") {
  const node = path.join(root, "bin", "node");
  await fs.mkdir(path.dirname(node), { recursive: true });
  const source = path.join(root, "node.c");
  await fs.writeFile(source, `#include <stdio.h>
#include <string.h>
int main(int argc, char **argv) {
  if (argc > 1 && strcmp(argv[1], "--version") == 0) puts("${version}");
  else if (argc > 2 && strcmp(argv[2], "process.arch") == 0) puts("${process.arch}");
  else puts("{\\\"version\\\":\\\"${version}\\\",\\\"arch\\\":\\\"${process.arch}\\\"}");
  return 0;
}\n`);
  await exec("/usr/bin/cc", [source, "-o", node]);
  await fs.writeFile(path.join(root, "LICENSE"), "Node fixture license\n");
  return node;
}
const portableNodeSource = await portableNodeFixture(path.join(tmpRoot, "portable-node"));

after(async () => {
  await fs.rm(tmpRoot, { recursive: true, force: true });
});

test("launchd plist runs the sync CLI with an absolute Node path", async () => {
  const outputPath = path.join(tmpRoot, "com.example.brain-sync.plist");
  const brainRoot = path.join(tmpRoot, "ai-brain");
  const nodePath = "/opt/example/bin/node";
  const syncCliPath = path.join(tmpRoot, "repo", "dist", "sync", "cli.js");

  const { stdout } = await exec(process.execPath, [scriptPath], {
    env: {
      ...process.env,
      BRAIN_REPO_ROOT: brainRoot,
      BRAIN_SYNC_LAUNCHD_LABEL: "com.example.brain-sync",
      BRAIN_SYNC_LAUNCHD_NODE: nodePath,
      BRAIN_SYNC_LAUNCHD_SYNC_CLI: syncCliPath,
      BRAIN_SYNC_LAUNCHD_PLIST: outputPath,
    },
  });

  const result = JSON.parse(stdout);
  const plist = await fs.readFile(outputPath, "utf-8");

  assert.equal(result.outputPath, outputPath);
  assert.equal(result.nodePath, nodePath);
  assert.equal(result.syncCliPath, syncCliPath);
  assert.match(plist, /<key>BRAIN_SYNC_INTERVAL_MS<\/key>\s*<string>10000<\/string>/);
  assert.match(plist, new RegExp(`<string>${nodePath}</string>`));
  assert.match(plist, new RegExp(`<string>${syncCliPath}</string>`));
  assert.doesNotMatch(plist, /<string>\/usr\/bin\/env<\/string>/);
  assert.doesNotMatch(plist, /<string>npm<\/string>/);
  assert.doesNotMatch(plist, /<string>run<\/string>/);
  assert.match(plist, new RegExp(`<string>${path.join(brainRoot, "brain")}</string>`));
});

test("sync launchd plist pins the explicit brain_id for multi-Brain safety", async () => {
  const outputPath = path.join(tmpRoot, "com.example.ers-brain-sync.plist");
  const brainRoot = path.join(tmpRoot, "ers-brain");

  const { stdout } = await exec(process.execPath, [scriptPath], {
    env: {
      ...process.env,
      BRAIN_ID: "ers-brain",
      BRAIN_REPO_ROOT: brainRoot,
      BRAIN_SYNC_LAUNCHD_LABEL: "com.example.ers-brain-sync",
      BRAIN_SYNC_LAUNCHD_PLIST: outputPath,
    },
  });

  const result = JSON.parse(stdout);
  const plist = await fs.readFile(outputPath, "utf-8");

  assert.equal(result.brainId, "ers-brain");
  assert.match(plist, /<key>BRAIN_ID<\/key>\s*<string>ers-brain<\/string>/);
  assert.match(
    plist,
    new RegExp(`<key>BRAIN_DIR</key>\\s*<string>${path.join(brainRoot, "brain")}</string>`)
  );
});

test("sync launchd plist supports external state and log paths", async () => {
  const outputPath = path.join(tmpRoot, "com.example.cloud-brain-sync.plist");
  const brainRoot = path.join(tmpRoot, "cloud-brain");
  const stateFile = path.join(tmpRoot, "state", "cloud-brain", "state.json");
  const logDir = path.join(tmpRoot, "logs", "cloud-brain");

  const { stdout } = await exec(process.execPath, [scriptPath], {
    env: {
      ...process.env,
      BRAIN_ID: "ers-brain",
      BRAIN_REPO_ROOT: brainRoot,
      BRAIN_SYNC_STATE_FILE: stateFile,
      BRAIN_SYNC_LAUNCHD_LOG_DIR: logDir,
      BRAIN_SYNC_LAUNCHD_LABEL: "com.example.cloud-brain-sync",
      BRAIN_SYNC_LAUNCHD_PLIST: outputPath,
    },
  });

  const result = JSON.parse(stdout);
  const plist = await fs.readFile(outputPath, "utf-8");

  assert.equal(result.stateFile, stateFile);
  assert.equal(result.logDir, logDir);
  assert.match(plist, new RegExp(`<key>BRAIN_SYNC_STATE_FILE</key>\\s*<string>${stateFile}</string>`));
  assert.match(plist, new RegExp(`<string>${path.join(logDir, "launchd.out.log")}</string>`));
  assert.match(plist, new RegExp(`<string>${path.join(logDir, "launchd.err.log")}</string>`));
});

test("cockpit launchd plist runs local cockpit with a stable loopback URL", async () => {
  const outputPath = path.join(tmpRoot, "com.example.brain-cockpit.plist");
  const brainRoot = path.join(tmpRoot, "ai-brain");
  const nodePath = "/opt/example/bin/node";
  const hostedCockpitPath = path.join(tmpRoot, "repo", "scripts", "hosted-cockpit.mjs");

  const { stdout } = await exec(process.execPath, [cockpitScriptPath], {
    env: {
      ...process.env,
      BRAIN_REPO_ROOT: brainRoot,
      BRAIN_COCKPIT_LAUNCHD_LABEL: "com.example.brain-cockpit",
      BRAIN_COCKPIT_LAUNCHD_NODE: nodePath,
      BRAIN_COCKPIT_LAUNCHD_SCRIPT: hostedCockpitPath,
      BRAIN_COCKPIT_LAUNCHD_PLIST: outputPath,
      BRAIN_COCKPIT_PORT: "8799",
    },
  });

  const result = JSON.parse(stdout);
  const plist = await fs.readFile(outputPath, "utf-8");

  assert.equal(result.outputPath, outputPath);
  assert.equal(result.url, "http://127.0.0.1:8799/");
  assert.equal(result.nodePath, nodePath);
  assert.equal(result.cockpitScriptPath, hostedCockpitPath);
  assert.match(result.path, /\/opt\/homebrew\/bin/);
  assert.match(plist, new RegExp(`<string>${nodePath}</string>`));
  assert.match(plist, new RegExp(`<string>${hostedCockpitPath}</string>`));
  assert.match(plist, /<key>BRAIN_COCKPIT_HOST<\/key>\s*<string>127\.0\.0\.1<\/string>/);
  assert.match(plist, /<key>BRAIN_COCKPIT_PORT<\/key>\s*<string>8799<\/string>/);
  assert.match(plist, /<key>BRAIN_COCKPIT_PORT_FALLBACK<\/key>\s*<string>0<\/string>/);
  assert.match(plist, /<key>PATH<\/key>\s*<string>\/opt\/homebrew\/bin:/);
  assert.match(plist, /cockpit\.out\.log/);
  assert.match(plist, /cockpit\.err\.log/);
  assert.doesNotMatch(plist, /<string>\/usr\/bin\/env<\/string>/);
  assert.doesNotMatch(plist, /<string>npm<\/string>/);
  assert.doesNotMatch(plist, /<string>run<\/string>/);
});

test("cockpit launchd plist pins the explicit brain_id for per-Brain doctor views", async () => {
  const outputPath = path.join(tmpRoot, "com.example.ers-brain-cockpit.plist");
  const brainRoot = path.join(tmpRoot, "ers-brain");

  const { stdout } = await exec(process.execPath, [cockpitScriptPath], {
    env: {
      ...process.env,
      BRAIN_ID: "ers-brain",
      BRAIN_REPO_ROOT: brainRoot,
      BRAIN_COCKPIT_LAUNCHD_LABEL: "com.example.ers-brain-cockpit",
      BRAIN_COCKPIT_LAUNCHD_PLIST: outputPath,
      BRAIN_COCKPIT_PORT: "8798",
    },
  });

  const result = JSON.parse(stdout);
  const plist = await fs.readFile(outputPath, "utf-8");

  assert.equal(result.brainId, "ers-brain");
  assert.match(plist, /<key>BRAIN_ID<\/key>\s*<string>ers-brain<\/string>/);
});

test("cockpit launchd plist passes per-Brain sync state through to doctor", async () => {
  const outputPath = path.join(tmpRoot, "com.example.cloud-brain-cockpit.plist");
  const brainRoot = path.join(tmpRoot, "cloud-brain");
  const stateFile = path.join(tmpRoot, "state", "cloud-brain", "state.json");
  const syncLabel = "com.example.cloud-brain-sync";

  const { stdout } = await exec(process.execPath, [cockpitScriptPath], {
    env: {
      ...process.env,
      BRAIN_ID: "ers-brain",
      BRAIN_REPO_ROOT: brainRoot,
      BRAIN_SYNC_STATE_FILE: stateFile,
      BRAIN_SYNC_LAUNCHD_LABEL: syncLabel,
      BRAIN_COCKPIT_LAUNCHD_LABEL: "com.example.cloud-brain-cockpit",
      BRAIN_COCKPIT_LAUNCHD_PLIST: outputPath,
      BRAIN_COCKPIT_PORT: "8798",
    },
  });

  const result = JSON.parse(stdout);
  const plist = await fs.readFile(outputPath, "utf-8");

  assert.equal(result.syncStateFile, stateFile);
  assert.equal(result.syncLaunchdLabel, syncLabel);
  assert.match(plist, new RegExp(`<key>BRAIN_SYNC_STATE_FILE</key>\\s*<string>${stateFile}</string>`));
  assert.match(plist, new RegExp(`<key>BRAIN_SYNC_LAUNCHD_LABEL</key>\\s*<string>${syncLabel}</string>`));
});

test("desktop launcher app opens cockpit and kickstarts launchd service", async () => {
  const appPath = path.join(tmpRoot, "Brain Cockpit.app");

  const { stdout } = await exec(process.execPath, [launcherScriptPath], {
    env: {
      ...process.env,
      BRAIN_COCKPIT_LAUNCHER_APP: appPath,
      BRAIN_COCKPIT_LAUNCHD_LABEL: "com.example.brain-cockpit",
      BRAIN_COCKPIT_URL: "http://127.0.0.1:8799/",
    },
  });

  const result = JSON.parse(stdout);
  const infoPlist = await fs.readFile(path.join(appPath, "Contents", "Info.plist"), "utf-8");
  const executablePath = path.join(appPath, "Contents", "MacOS", "Brain Cockpit");
  const executable = await fs.readFile(executablePath, "utf-8");
  const stat = await fs.stat(executablePath);

  assert.equal(result.appPath, appPath);
  assert.equal(result.url, "http://127.0.0.1:8799/");
  assert.match(infoPlist, /<key>CFBundlePackageType<\/key>\s*<string>APPL<\/string>/);
  assert.match(infoPlist, /<key>LSUIElement<\/key>\s*<true\/>/);
  assert.match(executable, /launchctl print/);
  assert.match(executable, /launchctl bootstrap/);
  assert.match(executable, /launchctl kickstart -k/);
  assert.match(executable, /\/usr\/bin\/open "\$\{URL\}"/);
  assert.match(executable, /com\.example\.brain-cockpit/);
  assert.match(executable, /http:\/\/127\.0\.0\.1:8799\//);
  assert.notEqual(stat.mode & 0o111, 0);
});

test("sync helper app runs the sync CLI with pinned Brain and state paths", async () => {
  const appPath = path.join(tmpRoot, "ERS Brain Sync.app");
  const brainRoot = path.join(tmpRoot, "ers-brain");
  const stateFile = path.join(tmpRoot, "state", "ers-brain", "state.json");
  const logDir = path.join(tmpRoot, "logs", "ers-brain");
  const nodePath = "/opt/example/bin/node";
  const syncCliPath = path.join(tmpRoot, "repo", "dist", "sync", "cli.js");

  const { stdout } = await exec(process.execPath, [syncHelperScriptPath], {
    env: {
      ...process.env,
      BRAIN_SYNC_HELPER_APP: appPath,
      BRAIN_SYNC_HELPER_BUNDLE_ID: "com.example.ers-brain-sync",
      BRAIN_ID: "ers-brain",
      BRAIN_REPO_ROOT: brainRoot,
      BRAIN_SYNC_STATE_FILE: stateFile,
      BRAIN_SYNC_LAUNCHD_LOG_DIR: logDir,
      BRAIN_SYNC_LAUNCHD_NODE: nodePath,
      BRAIN_SYNC_LAUNCHD_SYNC_CLI: syncCliPath,
      BRAIN_SYNC_INTERVAL_MS: "7000",
    },
  });

  const result = JSON.parse(stdout);
  const infoPlist = await fs.readFile(path.join(appPath, "Contents", "Info.plist"), "utf-8");
  const executablePath = path.join(appPath, "Contents", "MacOS", "ERS Brain Sync");
  const executable = await fs.readFile(executablePath);
  const config = JSON.parse(
    await fs.readFile(
      path.join(appPath, "Contents", "Resources", "sync-helper-config.json"),
      "utf-8"
    )
  );
  const stat = await fs.stat(executablePath);

  assert.equal(result.appPath, appPath);
  assert.equal(result.launcherKind, "native");
  assert.equal(result.brainId, "ers-brain");
  assert.equal(result.brainDir, path.join(brainRoot, "brain"));
  assert.equal(result.stateFile, stateFile);
  assert.equal(result.logDir, logDir);
  assert.match(infoPlist, /<key>CFBundlePackageType<\/key>\s*<string>APPL<\/string>/);
  assert.match(infoPlist, /<key>LSUIElement<\/key>\s*<true\/>/);
  assert.notEqual(executable.subarray(0, 2).toString("utf-8"), "#!");
  assert.equal(config.env.BRAIN_ID, "ers-brain");
  assert.equal(config.env.BRAIN_DIR, path.join(brainRoot, "brain"));
  assert.equal(config.env.BRAIN_SYNC_STATE_FILE, stateFile);
  assert.equal(config.env.BRAIN_SYNC_INTERVAL_MS, "7000");
  assert.equal(config.nodePath, nodePath);
  assert.equal(config.syncCliPath, syncCliPath);
  assert.deepEqual(config.args, ["watch"]);
  assert.equal(config.stdoutPath, path.join(logDir, "sync-helper.out.log"));
  assert.equal(config.stderrPath, path.join(logDir, "sync-helper.err.log"));
  assert.notEqual(stat.mode & 0o111, 0);
});

test("sync helper defaults to the user Applications folder", async () => {
  const { stdout } = await exec(process.execPath, [syncHelperScriptPath], {
    env: {
      ...process.env,
      HOME: tmpRoot,
      BRAIN_SYNC_LAUNCHD_LOG_DIR: path.join(tmpRoot, "logs"),
    },
  });

  const result = JSON.parse(stdout);

  assert.equal(result.appPath, path.join(tmpRoot, "Applications", "Brain Sync.app"));
});

test("sync helper LaunchAgent opens the helper app at login", async () => {
  const outputPath = path.join(tmpRoot, "com.example.ers-brain-sync.helper.plist");
  const appPath = path.join(tmpRoot, "Applications", "ERS Brain Sync.app");
  const logDir = path.join(tmpRoot, "logs", "ers-brain");

  const { stdout } = await exec(process.execPath, [syncHelperLaunchdScriptPath], {
    env: {
      ...process.env,
      BRAIN_SYNC_HELPER_APP: appPath,
      BRAIN_SYNC_HELPER_LAUNCHD_LABEL: "com.example.ers-brain-sync.helper",
      BRAIN_SYNC_HELPER_LAUNCHD_PLIST: outputPath,
      BRAIN_SYNC_LAUNCHD_LOG_DIR: logDir,
    },
  });

  const result = JSON.parse(stdout);
  const plist = await fs.readFile(outputPath, "utf-8");

  assert.equal(result.outputPath, outputPath);
  assert.equal(result.appPath, appPath);
  assert.equal(result.label, "com.example.ers-brain-sync.helper");
  assert.match(plist, /<key>ProgramArguments<\/key>\s*<array>\s*<string>\/usr\/bin\/open<\/string>\s*<string>-W<\/string>/);
  assert.match(plist, new RegExp(`<string>${appPath}</string>`));
  assert.match(plist, /<key>RunAtLoad<\/key>\s*<true\/>/);
  assert.match(plist, /<key>KeepAlive<\/key>\s*<true\/>/);
  assert.match(plist, /<key>LimitLoadToSessionType<\/key>\s*<string>Aqua<\/string>/);
  assert.match(plist, new RegExp(`<string>${path.join(logDir, "sync-helper-launchd.out.log")}</string>`));
  assert.match(plist, new RegExp(`<string>${path.join(logDir, "sync-helper-launchd.err.log")}</string>`));
});

test("menu-bar app surfaces sync health and operator controls", async () => {
  const appPath = path.join(tmpRoot, "Applications", "ERS Brain Monitor.app");
  const brainRoot = path.join(tmpRoot, "ers-brain");
  const stateFile = path.join(tmpRoot, "state", "ers-brain", "state.json");
  const healthFile = path.join(tmpRoot, "state", "ers-brain", "state.health.json");
  const logDir = path.join(tmpRoot, "logs", "ers-brain");
  const nodePath = path.join(appPath, "Contents", "Resources", "runtime", "node");
  const doctorScriptPath = path.join(tmpRoot, "repo", "scripts", "hosted-doctor.mjs");
  const syncCliPath = path.join(tmpRoot, "repo", "dist", "sync", "cli.js");
  const cockpitScriptPath = path.join(tmpRoot, "repo", "scripts", "hosted-cockpit.mjs");

  const { stdout } = await exec(process.execPath, [menuBarScriptPath], {
    env: {
      ...process.env,
      BRAIN_MENUBAR_APP: appPath,
      BRAIN_MENUBAR_BUNDLE_ID: "com.example.ers-brain-monitor",
      BRAIN_ID: "ers-brain",
      BRAIN_REPO_ROOT: brainRoot,
      BRAIN_SYNC_STATE_FILE: stateFile,
      BRAIN_SYNC_HEALTH_FILE: healthFile,
      BRAIN_SYNC_LAUNCHD_LABEL: "com.example.ers-brain-sync.helper",
      BRAIN_COCKPIT_LAUNCHD_LABEL: "com.example.ers-brain-cockpit",
      BRAIN_COCKPIT_URL: "http://127.0.0.1:8798/",
      BRAIN_SYNC_LAUNCHD_LOG_DIR: logDir,
      BRAIN_MENUBAR_NODE: portableNodeSource,
      BRAIN_MENUBAR_DOCTOR_SCRIPT: doctorScriptPath,
      BRAIN_MENUBAR_SYNC_CLI: syncCliPath,
      BRAIN_MENUBAR_COCKPIT_SCRIPT: cockpitScriptPath,
    },
  });

  const result = JSON.parse(stdout);
  const infoPlist = await fs.readFile(path.join(appPath, "Contents", "Info.plist"), "utf-8");
  const executablePath = path.join(appPath, "Contents", "MacOS", "ERS Brain Monitor");
  const executable = await fs.readFile(executablePath);
  const source = await fs.readFile(
    path.join(appPath, "Contents", "Resources", "brain-menubar-app.m"),
    "utf-8"
  );
  const config = JSON.parse(
    await fs.readFile(
      path.join(appPath, "Contents", "Resources", "brain-menubar-config.json"),
      "utf-8"
    )
  );
  const stat = await fs.stat(executablePath);

  assert.equal(result.appPath, appPath);
  assert.equal(result.launcherKind, "native_menubar");
  assert.equal(result.signed, true);
  assert.equal(result.brainId, "ers-brain");
  assert.equal(result.brainDir, path.join(brainRoot, "brain"));
  assert.equal(result.stateFile, stateFile);
  assert.equal(result.healthFile, healthFile);
  assert.equal(result.logDir, logDir);
  assert.equal(result.cockpitUrl, "http://127.0.0.1:8798/");
  assert.match(infoPlist, /<key>CFBundlePackageType<\/key>\s*<string>APPL<\/string>/);
  assert.match(infoPlist, /<key>LSUIElement<\/key>\s*<true\/>/);
  assert.notEqual(executable.subarray(0, 2).toString("utf-8"), "#!");
  assert.equal(config.brainId, "ers-brain");
  assert.equal(config.brainDir, path.join(brainRoot, "brain"));
  assert.equal(config.stateFile, stateFile);
  assert.equal(config.healthFile, healthFile);
  assert.equal(config.syncLaunchdLabel, "com.example.ers-brain-sync.helper");
  assert.equal(config.cockpitLaunchdLabel, "com.example.ers-brain-cockpit");
  assert.equal(config.cockpitUrl, "http://127.0.0.1:8798/");
  assert.equal(config.nodePath, nodePath);
  assert.equal(config.doctorScriptPath, doctorScriptPath);
  assert.equal(config.doctorOutputPath, path.join(logDir, "hosted-doctor.out.json"));
  assert.equal(config.doctorErrorPath, path.join(logDir, "hosted-doctor.err.log"));
  assert.equal(config.doctorIntervalMs, 60000);
  assert.equal(config.doctorInitialDelayMs, 10000);
  assert.equal(config.doctorTimeoutMs, 45000);
  assert.equal(config.stackStatusFile, path.join(logDir, "brain-monitor-stack.json"));
  assert.equal(config.env.BRAIN_SYNC_SUPERVISOR, "menubar");
  assert.equal(config.syncProcess.env.BRAIN_SYNC_INTERVAL_MS, "10000");
  assert.equal(config.env.BRAIN_PROFILE_NAME, "ers-brain");
  assert.equal(config.env.BRAIN_COCKPIT_URL, "http://127.0.0.1:8798/");
  assert.equal(config.env.BRAIN_SYNC_LOG_DIR, logDir);
  assert.equal(config.env.BRAIN_MONITOR_STACK_FILE, path.join(logDir, "brain-monitor-stack.json"));
  assert.equal(
    config.env.BRAIN_DOCTOR_OPERATION_CACHE_FILE,
    path.join(logDir, "hosted-doctor-operation-cache.json")
  );
  assert.equal(
    config.env.BRAIN_LINT_REPORT_FILE,
    path.join(logDir, "hosted-lint-report.json")
  );
  assert.deepEqual(JSON.parse(config.env.BRAIN_COCKPIT_PROFILES_JSON), [
    {
      brainId: "ers-brain",
      profileName: "ers-brain",
      stateFile,
      healthFile,
      logDir,
      cockpitUrl: "http://127.0.0.1:8798/",
    },
  ]);
  assert.equal(config.syncProcess.launchPath, nodePath);
  assert.equal(path.basename(config.syncProcess.arguments[0]), "supervisor.js");
  assert.deepEqual(config.syncProcess.arguments.slice(1), [syncCliPath, "watch"]);
  assert.equal(config.syncProcess.stdoutPath, path.join(logDir, "monitor-sync.out.log"));
  assert.equal(config.syncProcess.stderrPath, path.join(logDir, "monitor-sync.err.log"));
  assert.equal(config.syncProcess.env.BRAIN_ID, "ers-brain");
  assert.equal(config.syncProcess.env.BRAIN_DIR, path.join(brainRoot, "brain"));
  assert.equal(config.cockpitProcess.launchPath, nodePath);
  assert.deepEqual(config.cockpitProcess.arguments, [cockpitScriptPath]);
  assert.equal(config.cockpitProcess.stdoutPath, path.join(logDir, "monitor-cockpit.out.log"));
  assert.equal(config.cockpitProcess.stderrPath, path.join(logDir, "monitor-cockpit.err.log"));
  assert.equal(config.cockpitProcess.env.BRAIN_COCKPIT_PORT, "8798");
  assert.equal(
    config.cockpitProcess.env.BRAIN_COCKPIT_DOCTOR_OUTPUT,
    path.join(logDir, "hosted-doctor.out.json")
  );
  assert.match(source, /NSStatusBar/);
  assert.match(source, /startManagedProcesses/);
  assert.match(source, /scheduleManagedProcessRestartNamed/);
  assert.match(source, /afterDelay:30\.0/);
  assert.match(source, /cancelPreviousPerformRequestsWithTarget/);
  assert.match(source, /syncTaskNameForProfile/);
  assert.match(source, /cockpitTaskNameForProfile/);
  assert.match(source, /writeStackStatus/);
  assert.match(source, /scheduleStackHeartbeat/);
  assert.match(source, /scheduleDoctorPolling/);
  assert.match(source, /doctorPollTimer/);
  assert.match(source, /doctorInitialDelayMs/);
  assert.match(source, /performSelector:@selector\(refreshAllDoctors:\)/);
  assert.match(source, /refreshAllDoctors/);
  assert.match(source, /cockpitScriptFingerprints/);
  assert.match(source, /pendingCockpitOpens/);
  assert.match(source, /ensureCockpitRuntimeFreshForProfile:[\s\S]*openAfterRestart:/);
  assert.match(source, /ensureCockpitRuntimesFresh:/);
  assert.match(source, /startCockpitAfterSourceRefresh:/);
  assert.match(source, /heartbeatStackStatus:[\s\S]*ensureCockpitRuntimesFresh:NO/);
  assert.match(source, /openCockpit:[\s\S]*ensureCockpitRuntimeFreshForProfile:profile openAfterRestart:YES/);
  assert.match(source, /connectivityStateForDoctorReport/);
  assert.match(source, /Brain Offline/);
  assert.match(source, /setStatusTitle/);
  assert.match(source, /statusColorForTitle/);
  assert.match(source, /NSForegroundColorAttributeName/);
  assert.match(source, /attributedTitle/);
  assert.match(source, /displayTimestamp:/);
  assert.match(source, /UTC%\@%02ld:%02ld/);
  assert.match(source, /Last monitor action:/);
  assert.match(source, /addLastMonitorActionItems:/);
  assert.match(source, /lastActionTimestampSummary/);
  assert.match(source, /@"  %\@"/);
  assert.match(source, /lastActionAt/);
  assert.match(source, /recordLastAction:/);
  assert.doesNotMatch(source, /Last action: %@/);
  assert.doesNotMatch(source, /Last monitor action: %@/);
  assert.match(source, /addProfileMenuForProfile/);
  assert.match(source, /NSMenu \*profileMenu/);
  assert.match(source, /\[profileItem setSubmenu:profileMenu\]/);
  assert.match(source, /addSubmenu:profileMenu title:@"Status Details"/);
  assert.match(source, /addSubmenu:profileMenu title:@"Tools"/);
  assert.match(source, /addSubmenu:menu title:@"Monitor Details"/);
  assert.match(source, /addLastMonitorActionItems:monitorMenu/);
  assert.doesNotMatch(source, /addLastMonitorActionItems:menu\]/);
  assert.match(source, /NSTimer/);
  assert.match(source, /readDoctorReportForProfile/);
  assert.match(source, /promoteDoctorOutputFromPath/);
  assert.match(source, /NSDataWritingAtomic/);
  assert.match(source, /outputTempPath/);
  assert.match(source, /previous report kept/);
  assert.match(source, /runningDoctorTasks/);
  assert.match(source, /doctorTimeoutMs/);
  assert.match(source, /doctor timed out; previous report kept/);
  assert.match(source, /BRAIN_DOCTOR_FORCE_DEEP/);
  assert.match(source, /actionItemsForDoctorReport/);
  assert.match(source, /profileStatusForProfile/);
  assert.match(source, /Sync status: %@/);
  assert.match(source, /styleProfileItem:profileItem name:shortName status:overallStatus/);
  assert.match(source, /item.title = \[NSString stringWithFormat:@"%@ %@ · %@", indicator, name, label\]/);
  for (const indicator of ["🟢", "🟠", "🔴", "⚪"]) {
    assert.ok(source.includes('indicator = @"' + indicator + '"'));
  }
  assert.match(source, /Last completed sync: %@/);
  assert.match(source, /Deployed version: %@/);
  assert.match(source, /Version observed: %@/);
  assert.match(source, /details\[@"serverVersion"\]/);
  assert.match(source, /Brain Action/);
  assert.match(source, /sawChecking && !sawAction && !sawWarn && !sawKnown/);
  assert.doesNotMatch(source, /sawChecking && !sawAction && !sawWarn\)/);
  assert.match(source, /displayName/);
  assert.match(source, /cockpitUrl/);
  assert.match(source, /title:@"Open Cockpit" action:@selector\(openCockpit:\) profile:\[self topLevelCockpitProfile\]/);
  assert.match(source, /topLevelCockpitProfile/);
  assert.match(source, /Open Cockpit/);
  assert.match(source, /Refresh Doctor/);
  assert.match(source, /Restart Local Stack/);
  assert.match(source, /Open Sync Logs/);
  assert.doesNotMatch(source, /launchctl/);
  assert.match(source, /health\[@"report"\]/);
  assert.match(source, /report\[@"conflicts"\]/);
  assert.notEqual(stat.mode & 0o111, 0);
});

test("menu-bar runtime survives removal of its source and can reinstall without Homebrew", async () => {
  const appPath = path.join(tmpRoot, "Applications", "Portable Node Brain Monitor.app");
  const sourceRoot = path.join(tmpRoot, "removable-node-distribution");
  const sourcePath = await portableNodeFixture(sourceRoot);
  const env = {
    ...process.env,
    BRAIN_MENUBAR_APP: appPath,
    BRAIN_MENUBAR_BUNDLE_ID: "com.example.portable-node-brain-monitor",
    BRAIN_ID: "portable-node-brain",
    BRAIN_REPO_ROOT: path.join(tmpRoot, "portable-node-brain"),
    BRAIN_MENUBAR_NODE: sourcePath,
    BRAIN_COCKPIT_LAUNCHD_NODE: "",
  };
  const result = JSON.parse((await exec(process.execPath, [menuBarScriptPath], {env})).stdout);
  const nodePath = path.join(appPath, "Contents", "Resources", "runtime", "node");
  const configPath = path.join(appPath, "Contents", "Resources", "brain-menubar-config.json");
  const config = JSON.parse(await fs.readFile(configPath, "utf8"));
  assert.equal(result.nodePath, nodePath);
  assert.equal(config.nodePath, nodePath);
  assert.equal(config.syncProcess.launchPath, nodePath);
  assert.equal(config.cockpitProcess.launchPath, nodePath);
  assert.equal(config.nodeRuntime.dependencies, "system_only");
  assert.equal(config.nodeRuntime.version, "v26.15.1");
  assert.match(config.nodeRuntime.sha256, /^[a-f0-9]{64}$/);
  assert.equal((await fs.lstat(nodePath)).isSymbolicLink(), false);
  await fs.rm(sourceRoot, {recursive: true});
  assert.equal((await exec(nodePath, ["--version"], {env: {PATH: "/usr/bin:/bin"}})).stdout.trim(), "v26.15.1");
  // A later reinstall reuses the owned copy and retained licence by default.
  await exec(process.execPath, [menuBarScriptPath], {env: {...env, BRAIN_MENUBAR_NODE: ""}});
  assert.equal(JSON.parse(await fs.readFile(configPath, "utf8")).nodeRuntime.sha256, config.nodeRuntime.sha256);
  await exec("/usr/bin/codesign", ["--verify", "--deep", "--strict", appPath]);
});

test("invalid runtime upgrades preserve the existing installed binary", async () => {
  const nodePath = path.join(tmpRoot, "runtime-validation", "runtime", "node");
  await installPortableNodeRuntime({nodePath, sourcePath: portableNodeSource});
  const original = await fs.readFile(nodePath);
  const stale = await portableNodeFixture(path.join(tmpRoot, "stale-node"), "v26.15.0");
  await assert.rejects(installPortableNodeRuntime({nodePath, sourcePath: stale}), /Unsupported Node/);
  assert.deepEqual(await fs.readFile(nodePath), original);
  await assert.rejects(exec(process.execPath, ["scripts/build-monitor-package.mjs", "--fixture"], {env:{
    PATH: process.env.PATH, HOME: os.homedir(), BRAIN_MONITOR_NODE: stale,
    BRAIN_MONITOR_ORIGIN: "https://brain.example", BRAIN_MONITOR_BRAIN_ID: "test-brain",
    BRAIN_MONITOR_BUNDLE_ID: "com.example.monitor", BRAIN_MONITOR_BUILD: "1",
    BRAIN_MONITOR_OUTPUT: path.join(tmpRoot, "rejected-package")
  }}), /Unsupported Node/);
  const wrongMajor = await portableNodeFixture(path.join(tmpRoot, "wrong-node-major"), "v24.0.0");
  await assert.rejects(installPortableNodeRuntime({nodePath, sourcePath: wrongMajor}), /Unsupported Node v24/);
  assert.deepEqual(await fs.readFile(nodePath), original);
  // A non-portable dylib is refused before execution, even if still present.
  const linkedRoot = path.join(tmpRoot, "linked-node");
  await fs.mkdir(linkedRoot);
  const library = path.join(linkedRoot, "libfixture.dylib");
  const source = path.join(linkedRoot, "library.c");
  await fs.writeFile(source, "void fixture(void) {}\n");
  await exec("/usr/bin/cc", ["-dynamiclib", source, "-o", library]);
  const linkedNode = path.join(linkedRoot, "node");
  await exec("/usr/bin/cc", [path.join(tmpRoot, "portable-node", "node.c"), library, "-o", linkedNode]);
  await assert.rejects(installPortableNodeRuntime({nodePath, sourcePath: linkedNode}), /externally linked/);
  assert.deepEqual(await fs.readFile(nodePath), original);
  const missingLicense = path.join(tmpRoot, "no-license", "bin", "node");
  await fs.mkdir(path.dirname(missingLicense), {recursive: true});
  await fs.copyFile(portableNodeSource, missingLicense);
  await assert.rejects(installPortableNodeRuntime({nodePath, sourcePath: missingLicense}), /LICENSE is required/);
  assert.deepEqual(await fs.readFile(nodePath), original);
  assert.deepEqual(await fs.readdir(path.dirname(nodePath)), ["node"]);
});

test("menu-bar app can supervise multiple Brain local stacks", async () => {
  const appPath = path.join(tmpRoot, "Applications", "Brain Monitor.app");
  const jemRoot = path.join(tmpRoot, "ai-brain-jem");
  const ersRoot = path.join(tmpRoot, "ers-brain");
  const nodePath = path.join(appPath, "Contents", "Resources", "runtime", "node");
  const syncCliPath = path.join(tmpRoot, "repo", "dist", "sync", "cli.js");
  const cockpitScriptPath = path.join(tmpRoot, "repo", "scripts", "hosted-cockpit.mjs");
  const profiles = [
    {
      id: "ai-brain-jem",
      name: "JEM",
      brainRoot: jemRoot,
      stateFile: path.join(tmpRoot, "state", "jem", "state.json"),
      healthFile: path.join(tmpRoot, "state", "jem", "state.health.json"),
      logDir: path.join(tmpRoot, "logs", "jem"),
      cockpitUrl: "http://127.0.0.1:8787/",
      env: {
        BRAIN_REVISION_STORE: "postgres",
        BRAIN_REVISION_DATABASE_URL:
          "postgresql://jem-runtime.jemprojectref12@example.invalid/postgres",
        BRAIN_EXPECTED_SUPABASE_PROJECT_REF: "jemprojectref12",
        BRAIN_LINT_MODE_OVERRIDES: JSON.stringify({ "ai-brain-jem": "graph" }),
      },
    },
    {
      id: "ers-brain",
      name: "ERS",
      brainRoot: ersRoot,
      env: {
        BRAIN_REVISION_STORE: "postgres",
        BRAIN_REVISION_DATABASE_URL:
          "postgresql://ers-runtime.ersprojectref12@example.invalid/postgres",
        BRAIN_EXPECTED_SUPABASE_PROJECT_REF: "ersprojectref12",
        BRAIN_HOSTED_BASE_URL: "https://brain.example.com",
        BRAIN_FLY_APP: "example-brain-mcp",
        BRAIN_SYNC_LOCAL_EDIT_SURFACE: "sharepoint",
        BRAIN_LINT_MODE_OVERRIDES: JSON.stringify({ "ers-brain": "graph" }),
        FLY_CONFIG_DIR: path.join(tmpRoot, "fly-secondary"),
      },
      stateFile: path.join(tmpRoot, "state", "ers", "state.json"),
      healthFile: path.join(tmpRoot, "state", "ers", "state.health.json"),
      logDir: path.join(tmpRoot, "logs", "ers"),
      cockpitUrl: "http://127.0.0.1:8788/",
    },
  ];

  const { stdout } = await exec(process.execPath, [menuBarScriptPath], {
    env: {
      ...process.env,
      BRAIN_MENUBAR_APP: appPath,
      BRAIN_MENUBAR_BUNDLE_ID: "com.example.brain-monitor",
      BRAIN_MENUBAR_PROFILES_JSON: JSON.stringify(profiles),
      BRAIN_MENUBAR_NODE: portableNodeSource,
      BRAIN_MENUBAR_SYNC_CLI: syncCliPath,
      BRAIN_MENUBAR_COCKPIT_SCRIPT: cockpitScriptPath,
    },
  });

  const result = JSON.parse(stdout);
  const source = await fs.readFile(
    path.join(appPath, "Contents", "Resources", "brain-menubar-app.m"),
    "utf-8"
  );
  const config = JSON.parse(
    await fs.readFile(
      path.join(appPath, "Contents", "Resources", "brain-menubar-config.json"),
      "utf-8"
    )
  );

  assert.equal(result.brainCount, 2);
  assert.deepEqual(
    result.brainIds,
    ["ai-brain-jem", "ers-brain"]
  );
  assert.equal(config.brains.length, 2);
  for (const brain of config.brains) assert.equal(brain.syncProcess.env.BRAIN_SYNC_INTERVAL_MS, "10000");
  assert.equal(config.brains[0].brainId, "ai-brain-jem");
  assert.equal(config.brains[0].displayName, "JEM");
  assert.equal(config.brains[0].brainDir, path.join(jemRoot, "brain"));
  assert.equal(config.brains[0].cockpitProcess.env.BRAIN_COCKPIT_PORT, "8787");
  assert.equal(config.brains[0].syncProcess.env.BRAIN_MONITOR_STACK_FILE, path.join(tmpRoot, "logs", "jem", "brain-monitor-stack.json"));
  assert.equal(config.brains[0].env.BRAIN_PROFILE_NAME, "JEM");
  assert.equal(config.brains[0].env.BRAIN_COCKPIT_URL, "http://127.0.0.1:8787/");
  assert.equal(
    config.brains[0].cockpitProcess.env.BRAIN_LINT_MODE_OVERRIDES,
    JSON.stringify({ "ai-brain-jem": "graph" })
  );
  assert.equal(config.brains[1].brainId, "ers-brain");
  assert.equal(config.brains[1].displayName, "ERS");
  assert.equal(config.brains[1].brainDir, path.join(ersRoot, "brain"));
  assert.equal(config.brains[1].cockpitProcess.env.BRAIN_COCKPIT_PORT, "8788");
  assert.equal(config.brains[1].syncProcess.env.BRAIN_MONITOR_STACK_FILE, path.join(tmpRoot, "logs", "ers", "brain-monitor-stack.json"));
  assert.equal(
    config.brains[1].env.BRAIN_REVISION_DATABASE_URL,
    "postgresql://ers-runtime.ersprojectref12@example.invalid/postgres"
  );
  assert.equal(config.brains[0].syncProcess.env.BRAIN_SYNC_LOAD_LOCAL_ENV, "0");
  assert.equal(config.brains[1].syncProcess.env.BRAIN_SYNC_LOAD_LOCAL_ENV, "0");
  assert.equal(config.brains[0].env.BRAIN_LOAD_LOCAL_ENV, "0");
  assert.equal(
    config.brains[1].cockpitProcess.env.BRAIN_LINT_MODE_OVERRIDES,
    JSON.stringify({ "ers-brain": "graph" })
  );
  assert.equal(config.brains[1].syncProcess.env.BRAIN_HOSTED_BASE_URL, "https://brain.example.com");
  assert.equal(config.brains[1].syncProcess.env.BRAIN_SYNC_LOCAL_EDIT_SURFACE, "sharepoint");
  assert.equal(config.brains[1].cockpitProcess.env.BRAIN_FLY_APP, "example-brain-mcp");
  assert.equal(
    config.brains[1].cockpitProcess.env.FLY_CONFIG_DIR,
    path.join(tmpRoot, "fly-secondary")
  );
  const configStat = await fs.stat(
    path.join(appPath, "Contents", "Resources", "brain-menubar-config.json")
  );
  assert.equal(configStat.mode & 0o777, 0o600);
  assert.deepEqual(
    JSON.parse(config.brains[1].env.BRAIN_COCKPIT_PROFILES_JSON).map((profile) => [
      profile.brainId,
      profile.profileName,
      profile.cockpitUrl,
    ]),
    [
      ["ai-brain-jem", "JEM", "http://127.0.0.1:8787/"],
      ["ers-brain", "ERS", "http://127.0.0.1:8788/"],
    ]
  );
  assert.match(source, /for \(NSDictionary \*profile in profiles\)/);
  assert.match(source, /addProfileMenuForProfile:profile toMenu:menu allProfiles:profiles/);
  assert.match(source, /syncTaskNameForProfile/);
  assert.match(source, /cockpitTaskNameForProfile/);
  assert.match(source, /title:@"Open Cockpit" action:@selector\(openCockpit:\) profile:profile/);
  assert.match(source, /Restart All Local Stacks/);
});

test("menu-bar app can run a cockpit-only profile when sync is disabled", async () => {
  const appPath = path.join(tmpRoot, "Applications", "Brain Monitor Cockpit Only.app");
  const jemRoot = path.join(tmpRoot, "ai-brain-jem-cockpit-only");
  const ersRoot = path.join(tmpRoot, "ers-brain-cockpit-only");
  const nodePath = path.join(appPath, "Contents", "Resources", "runtime", "node");
  const syncCliPath = path.join(tmpRoot, "repo", "dist", "sync", "cli.js");
  const cockpitScriptPath = path.join(tmpRoot, "repo", "scripts", "hosted-cockpit.mjs");
  const profiles = [
    {
      id: "ai-brain-jem",
      name: "JEM",
      brainRoot: jemRoot,
      syncEnabled: false,
      stateFile: path.join(tmpRoot, "state", "jem-cockpit-only", "state.json"),
      healthFile: path.join(tmpRoot, "state", "jem-cockpit-only", "state.health.json"),
      logDir: path.join(tmpRoot, "logs", "jem-cockpit-only"),
      cockpitUrl: "http://127.0.0.1:8787/",
    },
    {
      id: "ers-brain",
      name: "ERS",
      brainRoot: ersRoot,
      env: {
        BRAIN_REVISION_STORE: "postgres",
        BRAIN_REVISION_DATABASE_URL:
          "postgresql://ers-runtime.ersprojectref12@example.invalid/postgres",
        BRAIN_EXPECTED_SUPABASE_PROJECT_REF: "ersprojectref12",
      },
      stateFile: path.join(tmpRoot, "state", "ers-cockpit-only", "state.json"),
      healthFile: path.join(tmpRoot, "state", "ers-cockpit-only", "state.health.json"),
      logDir: path.join(tmpRoot, "logs", "ers-cockpit-only"),
      cockpitUrl: "http://127.0.0.1:8788/",
    },
  ];

  await exec(process.execPath, [menuBarScriptPath], {
    env: {
      ...process.env,
      BRAIN_MENUBAR_APP: appPath,
      BRAIN_MENUBAR_BUNDLE_ID: "com.example.brain-monitor-cockpit-only",
      BRAIN_MENUBAR_PROFILES_JSON: JSON.stringify(profiles),
      BRAIN_MENUBAR_NODE: portableNodeSource,
      BRAIN_MENUBAR_SYNC_CLI: syncCliPath,
      BRAIN_MENUBAR_COCKPIT_SCRIPT: cockpitScriptPath,
    },
  });

  const config = JSON.parse(
    await fs.readFile(
      path.join(appPath, "Contents", "Resources", "brain-menubar-config.json"),
      "utf-8"
    )
  );

  assert.equal(config.brains[0].brainId, "ai-brain-jem");
  assert.equal(config.brains[0].syncEnabled, false);
  assert.equal(config.brains[0].syncProcess, undefined);
  assert.equal(config.brains[0].cockpitProcess.env.BRAIN_COCKPIT_PORT, "8787");
  assert.equal(config.brains[1].brainId, "ers-brain");
  assert.equal(config.brains[1].syncEnabled, true);
  assert.equal(config.brains[1].syncProcess.env.BRAIN_ID, "ers-brain");
  assert.equal(config.syncProcess, undefined);
});

test("multi-profile menu-bar install fails closed without explicit database binding", async () => {
  const appPath = path.join(tmpRoot, "Applications", "Unsafe Brain Monitor.app");
  const profiles = [
    {
      id: "ai-brain-jem",
      brainRoot: path.join(tmpRoot, "unsafe-jem"),
    },
    {
      id: "ers-brain",
      brainRoot: path.join(tmpRoot, "unsafe-ers"),
      env: {
        BRAIN_REVISION_STORE: "postgres",
        BRAIN_REVISION_DATABASE_URL:
          "postgresql://ers-runtime.ersprojectref12@example.invalid/postgres",
        BRAIN_EXPECTED_SUPABASE_PROJECT_REF: "ersprojectref12",
      },
    },
  ];

  await assert.rejects(
    exec(process.execPath, [menuBarScriptPath], {
      env: {
        ...process.env,
        BRAIN_MENUBAR_APP: appPath,
        BRAIN_MENUBAR_PROFILES_JSON: JSON.stringify(profiles),
      },
    }),
    /ai-brain-jem must explicitly set BRAIN_REVISION_STORE/
  );
});

test("multi-profile menu-bar install rejects a mismatched Supabase project ref", async () => {
  const appPath = path.join(tmpRoot, "Applications", "Mismatched Brain Monitor.app");
  const profiles = [
    {
      id: "ai-brain-jem",
      brainRoot: path.join(tmpRoot, "mismatch-jem"),
      env: {
        BRAIN_REVISION_STORE: "postgres",
        BRAIN_REVISION_DATABASE_URL:
          "postgresql://jem-runtime.wrongprojectref12@example.invalid/postgres",
        BRAIN_EXPECTED_SUPABASE_PROJECT_REF: "rightprojectref12",
      },
    },
    {
      id: "ers-brain",
      brainRoot: path.join(tmpRoot, "mismatch-ers"),
      syncEnabled: false,
    },
  ];

  await assert.rejects(
    exec(process.execPath, [menuBarScriptPath], {
      env: {
        ...process.env,
        BRAIN_MENUBAR_APP: appPath,
        BRAIN_MENUBAR_PROFILES_JSON: JSON.stringify(profiles),
      },
    }),
    /database URL does not match its expected Supabase project ref/
  );
});

test("multi-profile menu-bar install can read owner-custodied profiles from a file", async () => {
  const appPath = path.join(tmpRoot, "Applications", "File Profiles Brain Monitor.app");
  const profilesPath = path.join(tmpRoot, "private-profiles.json");
  const profiles = [
    {
      id: "ai-brain-jem",
      brainRoot: path.join(tmpRoot, "file-profile-jem"),
      env: {
        BRAIN_REVISION_STORE: "postgres",
        BRAIN_REVISION_DATABASE_URL:
          "postgresql://jem-runtime.jemprojectref12@example.invalid/postgres",
        BRAIN_EXPECTED_SUPABASE_PROJECT_REF: "jemprojectref12",
      },
    },
    {
      id: "ers-brain",
      brainRoot: path.join(tmpRoot, "file-profile-ers"),
      syncEnabled: false,
    },
  ];
  await fs.writeFile(profilesPath, JSON.stringify(profiles), { mode: 0o600 });

  const { stdout } = await exec(process.execPath, [menuBarScriptPath], {
    env: {
      ...process.env,
      BRAIN_MENUBAR_APP: appPath,
      BRAIN_MENUBAR_NODE: portableNodeSource,
      BRAIN_MENUBAR_PROFILES_FILE: profilesPath,
    },
  });
  const result = JSON.parse(stdout);
  assert.deepEqual(result.brainIds, ["ai-brain-jem", "ers-brain"]);
});

test("menu-bar LaunchAgent opens the operator app at login", async () => {
  const outputPath = path.join(tmpRoot, "com.example.ers-brain-monitor.plist");
  const appPath = path.join(tmpRoot, "Applications", "ERS Brain Monitor.app");
  const logDir = path.join(tmpRoot, "logs", "ers-brain");

  const { stdout } = await exec(process.execPath, [menuBarLaunchdScriptPath], {
    env: {
      ...process.env,
      BRAIN_MENUBAR_APP: appPath,
      BRAIN_MENUBAR_LAUNCHD_LABEL: "com.example.ers-brain-monitor",
      BRAIN_MENUBAR_LAUNCHD_PLIST: outputPath,
      BRAIN_MENUBAR_LAUNCHD_LOG_DIR: logDir,
    },
  });

  const result = JSON.parse(stdout);
  const plist = await fs.readFile(outputPath, "utf-8");

  assert.equal(result.outputPath, outputPath);
  assert.equal(result.appPath, appPath);
  assert.equal(result.label, "com.example.ers-brain-monitor");
  assert.match(plist, /<key>ProgramArguments<\/key>\s*<array>\s*<string>\/usr\/bin\/open<\/string>\s*<string>-W<\/string>/);
  assert.match(plist, new RegExp(`<string>${appPath}</string>`));
  assert.match(plist, /<key>RunAtLoad<\/key>\s*<true\/>/);
  assert.match(plist, /<key>KeepAlive<\/key>\s*<true\/>/);
  assert.match(plist, /<key>LimitLoadToSessionType<\/key>\s*<string>Aqua<\/string>/);
  assert.match(plist, /<key>ProcessType<\/key>\s*<string>Interactive<\/string>/);
  assert.match(plist, new RegExp(`<string>${path.join(logDir, "menubar-launchd.out.log")}</string>`));
  assert.match(plist, new RegExp(`<string>${path.join(logDir, "menubar-launchd.err.log")}</string>`));
});

test("launchd and launcher generators avoid user-specific absolute defaults", async () => {
  const syncGenerator = await fs.readFile(scriptPath, "utf-8");
  const cockpitGenerator = await fs.readFile(cockpitScriptPath, "utf-8");
  const launcherGenerator = await fs.readFile(launcherScriptPath, "utf-8");
  const syncHelperGenerator = await fs.readFile(syncHelperScriptPath, "utf-8");
  const syncHelperLaunchdGenerator = await fs.readFile(syncHelperLaunchdScriptPath, "utf-8");
  const menuBarGenerator = await fs.readFile(menuBarScriptPath, "utf-8");
  const menuBarLaunchdGenerator = await fs.readFile(menuBarLaunchdScriptPath, "utf-8");

  for (const generator of [
    syncGenerator,
    cockpitGenerator,
    launcherGenerator,
    syncHelperGenerator,
    syncHelperLaunchdGenerator,
    menuBarGenerator,
    menuBarLaunchdGenerator,
  ]) {
    assert.doesNotMatch(generator, /\/Users\/johnemilad/);
  }

  assert.match(syncGenerator, /os\.homedir\(\)/);
  assert.match(cockpitGenerator, /os\.homedir\(\)/);
  assert.match(launcherGenerator, /os\.homedir\(\)/);
  assert.match(syncHelperGenerator, /os\.homedir\(\)/);
  assert.match(syncHelperLaunchdGenerator, /os\.homedir\(\)/);
  assert.match(menuBarGenerator, /os\.homedir\(\)/);
  assert.match(menuBarLaunchdGenerator, /os\.homedir\(\)/);
});
