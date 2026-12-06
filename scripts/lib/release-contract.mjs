const OVERLAY_CONFIG_PATH = /^config\/[a-z0-9][a-z0-9._-]*\.json$/;
const OVERLAY_PUBLIC_CA_PATH = /^config\/[a-z0-9][a-z0-9._-]*\.crt$/;
const OVERLAY_DOC_PATH = /^docs\/.+\.md$/;
const OVERLAY_REVIEW_ARTIFACT_PATH = /^docs\/reviews\/(?:[^/.][^/]*\/)*[^/.][^/]*\.(?:png|pdf|docx)$/;

function assertOverlayChanges(changes) {
  if (!Array.isArray(changes) || changes.length === 0) {
    throw new Error("Guarded deploy refused: overlay has no committed changes.");
  }

  for (const change of changes) {
    if (!change || !["A", "M"].includes(change.status)) {
      throw new Error(
        `Guarded deploy refused: overlay change status ${change?.status || "<missing>"} is not allowed.`
      );
    }
    const allowed =
      change.path === "BACKLOG.md" ||
      change.path === "docs/reviews/production-acceptance-evidence.json" ||
      change.path === "fly.toml" ||
      change.path === "test/deploy-expectations.json" ||
      OVERLAY_CONFIG_PATH.test(change.path) ||
      OVERLAY_PUBLIC_CA_PATH.test(change.path) ||
      OVERLAY_DOC_PATH.test(change.path) ||
      OVERLAY_REVIEW_ARTIFACT_PATH.test(change.path);
    if (!allowed) {
      throw new Error(`Guarded deploy refused: overlay path is not allowed: ${change.path}`);
    }
  }

  const paths = new Set(changes.map((change) => change.path));
  if (!paths.has("fly.toml")) {
    throw new Error("Guarded deploy refused: overlay must include fly.toml.");
  }
  if (!paths.has("test/deploy-expectations.json")) {
    throw new Error(
      "Guarded deploy refused: overlay must include test/deploy-expectations.json."
    );
  }
  if (![...paths].some((filePath) => OVERLAY_CONFIG_PATH.test(filePath))) {
    throw new Error("Guarded deploy refused: overlay must include a config/*.json registry.");
  }
  if (![...paths].some((filePath) => OVERLAY_DOC_PATH.test(filePath))) {
    throw new Error("Guarded deploy refused: overlay must include a docs/*.md runbook.");
  }
}

export function assertReleaseState({
  porcelain,
  exactTag,
  tagType,
  packageVersion,
  overlay,
}) {
  if (porcelain.trim()) {
    throw new Error("Guarded deploy refused: working tree is not clean.");
  }
  if (overlay) {
    if (overlay.upstreamTagType !== "tag") {
      throw new Error("Guarded deploy refused: the upstream release ref is not an annotated tag.");
    }
    if (overlay.upstreamTag !== `v${packageVersion}`) {
      throw new Error(
        `Guarded deploy refused: upstream tag ${overlay.upstreamTag} does not match package version ${packageVersion}.`
      );
    }
    if (!overlay.upstreamIsAncestor) {
      throw new Error("Guarded deploy refused: upstream tag is not an ancestor of overlay HEAD.");
    }
    assertOverlayChanges(overlay.changes);
    return overlay.upstreamTag;
  }
  if (!exactTag) {
    throw new Error("Guarded deploy refused: HEAD is not at an exact tag.");
  }
  if (tagType !== "tag") {
    throw new Error("Guarded deploy refused: the exact release ref is not an annotated tag.");
  }
  if (exactTag !== `v${packageVersion}`) {
    throw new Error(
      `Guarded deploy refused: exact tag ${exactTag} does not match package version ${packageVersion}.`
    );
  }
  return exactTag;
}

/**
 * builder: unset or "depot" uses Fly's default (Depot) remote builder; "fly"
 * uses Fly's own builder, the fallback when Depot is failing.
 */
export function buildFlyDeployArgs({ app, sha, version, builder }) {
  if (!app?.trim()) throw new Error("BRAIN_FLY_APP is required for guarded deploy.");
  const choice = builder?.trim() || "depot";
  if (!["depot", "fly"].includes(choice)) {
    throw new Error(`BRAIN_FLY_BUILDER must be "depot" or "fly", not "${choice}".`);
  }
  return [
    "deploy",
    "--app",
    app.trim(),
    "--build-arg",
    `GIT_SHA=${sha}`,
    "--build-arg",
    `APP_VERSION=${version}`,
    ...(choice === "fly" ? ["--depot=false"] : []),
  ];
}

const TEST_ENV_PREFIXES = [
  "BRAIN_",
  "MCP_",
  "GITHUB_ALLOWED_",
  "GITHUB_OAUTH_",
  "SUPABASE_",
  "FLY_",
];

// The release gate must run on the Node major the image ships, or a passing
// suite proves nothing about the deployed runtime.
export function assertReleaseRuntime({ engines, nodeVersion = process.versions.node }) {
  const match = /^>=(\d+) <(\d+)$/.exec(engines?.node ?? "");
  if (!match || Number(match[2]) !== Number(match[1]) + 1) {
    throw new Error(`Guarded deploy refused: package.json engines.node must name one major (">=N <N+1"), got ${JSON.stringify(engines?.node)}.`);
  }
  const major = Number(String(nodeVersion).split(".")[0]);
  if (major !== Number(match[1])) {
    throw new Error(`Guarded deploy refused: the release gate is running on Node ${nodeVersion}, but the supported baseline is Node ${match[1]}. Put the Node ${match[1]} distribution first on PATH.`);
  }
  return major;
}

export function buildReleaseTestEnv(env = process.env) {
  return Object.fromEntries(
    Object.entries(env).filter(
      ([name]) => !TEST_ENV_PREFIXES.some((prefix) => name.startsWith(prefix))
    )
  );
}

export function buildProvenanceRecord({
  app,
  tag,
  sha,
  upstreamSha,
  overlaySha,
  credentialAccount,
  deployedAt = new Date(),
}) {
  const record = {
    app,
    tag,
    sha,
  };
  if (upstreamSha) record.upstream_sha = upstreamSha;
  if (overlaySha) record.overlay_sha = overlaySha;
  if (credentialAccount) record.credential_account = credentialAccount;
  record.deployed_at = deployedAt.toISOString();
  return record;
}

export function assertFlyAppBinding(configText, app) {
  const matches = [...configText.matchAll(/^app\s*=\s*["']([^"']+)["']\s*(?:#.*)?$/gm)];
  if(matches.length !== 1 || matches[0][1] !== app) throw new Error("Guarded deploy refused: target app must match this checkout's fly.toml");
}
