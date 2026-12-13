import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { releasesDir } from "./release-shared.mjs";

export async function inventory(directory = releasesDir()) {
  const entries = await readdir(directory).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const records = [];
  for (const file of entries) {
    const match = /^(?:(staging|production)-)?([a-f0-9]{40})\.json$/u.exec(file);
    if (!match) continue;
    const record = JSON.parse(await readFile(join(directory, file), "utf8"));
    if (
      !["staging", "production"].includes(record.environment) ||
      (match[1] && match[1] !== record.environment) ||
      record.commitSha !== match[2] ||
      !Number.isFinite(Date.parse(record.qualifiedAt))
    ) {
      throw new Error("Cannot classify a local release receipt: " + file);
    }
    records.push(record);
  }
  return records.sort((a, b) => Date.parse(b.qualifiedAt) - Date.parse(a.qualifiedAt));
}

export function retentionPlan(artifacts, records, authenticatedSha, now = Date.now()) {
  const staging = records.filter((record) => record.environment === "staging");
  const protectedShas = new Set([
    authenticatedSha,
    ...staging.slice(0, 10).map((record) => record.commitSha),
  ]);
  const retainedVersions = new Set();
  for (const record of records) {
    if (
      record.environment === "production" ||
      now - Date.parse(record.qualifiedAt) < 30 * 86400000 ||
      protectedShas.has(record.commitSha)
    ) {
      protectedShas.add(record.commitSha);
    }
  }
  for (const record of records) {
    if (protectedShas.has(record.commitSha) && record.previousWorkerVersionId) {
      retainedVersions.add(record.previousWorkerVersionId);
    }
  }
  const candidates = new Set(
    staging
      .filter(
        (record) =>
          record.schemaVersion === 2 &&
          record.qualification === "pass" &&
          record.workerVersionId &&
          !protectedShas.has(record.commitSha) &&
          !retainedVersions.has(record.workerVersionId),
      )
      .map((record) => record.commitSha),
  );
  return artifacts.filter((sha) => candidates.has(sha));
}

export async function cleanupPreview(directory = releasesDir()) {
  const artifacts = await readdir(join(directory, "artifacts"), { withFileTypes: true }).catch(
    (error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  const authenticated = await readFile(join(directory, "authenticated-staging.json"), "utf8")
    .then(JSON.parse)
    .catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
  const candidates = retentionPlan(
    artifacts.filter((entry) => entry.isDirectory()).map((entry) => entry.name),
    await inventory(directory),
    authenticated?.commitSha,
  );
  console.log(
    "Dry run only. " +
      artifacts.length +
      " entries, " +
      candidates.length +
      " potential cleanup candidates. No files will be removed.",
  );
  for (const sha of candidates) console.log(sha);
  console.log("Confirm live and rollback versions before considering any removal.");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  if (process.argv.slice(2).some((arg) => arg !== "--dry-run"))
    throw new Error("Only --dry-run is supported.");
  await cleanupPreview();
}
