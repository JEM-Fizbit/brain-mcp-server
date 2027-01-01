// Both the image and Monitor must validate Node before installing dependencies.
import pkg from "../../package.json" with { type: "json" };

export function assertNodeRuntime(version = process.versions.node, engines = pkg.engines) {
  const range = /^>=(\d+)\.(\d+)\.(\d+) <(\d+)$/.exec(engines?.node ?? "");
  if (!range || Number(range[4]) !== Number(range[1]) + 1) {
    throw new Error("engines.node must name one major with a minimum patch (>=N.M.P <N+1)");
  }
  const [, major, minor, patch] = range.map(Number);
  const actual = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version)?.map(Number);
  if (!actual || actual[1] !== major || actual[2] < minor ||
      (actual[2] === minor && actual[3] < patch)) {
    throw new Error(`Unsupported Node ${version}. Use Node ${engines.node}.`);
  }
  return major;
}

if (import.meta.main) assertNodeRuntime();
