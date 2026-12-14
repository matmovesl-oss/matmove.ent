import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const migrationDirectory = fileURLToPath(
  new URL('../supabase/migrations/', import.meta.url)
);
const manifestPath = fileURLToPath(
  new URL('../supabase/migration-manifest.json', import.meta.url)
);
const filenamePattern = /^(\d{14})_([a-z0-9]+(?:_[a-z0-9]+)*)\.sql$/;

function validatePendingMigrationFilename(filename, latestAppliedVersion) {
  const match = filename.match(filenamePattern);
  assert.ok(match, `Malformed pending migration filename: ${filename}`);
  assert.ok(
    match[1] > latestAppliedVersion,
    `Unmanifested migration must be newer than the Production snapshot: ${filename}`
  );
}

async function loadMigrationState() {
  const [manifestText, entries] = await Promise.all([
    readFile(manifestPath, 'utf8'),
    readdir(migrationDirectory, { withFileTypes: true })
  ]);

  const manifest = JSON.parse(manifestText);
  const files = entries
    .filter(entry => entry.isFile() && entry.name.endsWith('.sql'))
    .map(entry => entry.name)
    .sort();

  return { manifest, files };
}

test('Supabase migration manifest has a valid Production snapshot header', async () => {
  const { manifest } = await loadMigrationState();

  assert.equal(manifest.schema_version, 1);
  assert.equal(manifest.project, 'MatMove.Ent');
  assert.equal(manifest.project_ref, 'jjqtpnrnfzlwhnvhbsdy');
  assert.match(manifest.captured_at, /^2026-\d{2}-\d{2}$/);
  assert.equal(manifest.source, 'read-only Supabase Production migration history');
  assert.ok(Array.isArray(manifest.migrations));
  assert.ok(Number.isInteger(manifest.applied_count));
});

test('every SQL migration filename is canonical and versions are unique', async () => {
  const { files } = await loadMigrationState();
  const versions = new Set();

  assert.ok(files.length > 0, 'No SQL migrations were found');

  for (const filename of files) {
    const match = filename.match(filenamePattern);
    assert.ok(match, `Malformed Supabase migration filename: ${filename}`);

    const [, version] = match;
    assert.ok(!versions.has(version), `Duplicate migration version: ${version}`);
    versions.add(version);
  }
});

test('pending migration files must be canonical and newer than the Production snapshot', () => {
  assert.doesNotThrow(() =>
    validatePendingMigrationFilename(
      '20261213174511_matmove_ride_payout_freeze_serialization_v1.sql',
      '20261212205259'
    )
  );

  assert.throws(
    () => validatePendingMigrationFilename(
      '20261212205258_older_unmanifested_change.sql',
      '20261212205259'
    ),
    /must be newer than the Production snapshot/
  );

  assert.throws(
    () => validatePendingMigrationFilename(
      'not-a-migration.sql',
      '20261212205259'
    ),
    /Malformed pending migration filename/
  );
});

test('applied migration files match the manifest and only later pending migrations may be extra', async () => {
  const { manifest, files } = await loadMigrationState();
  const rows = manifest.migrations;
  const versions = new Set();
  const expectedFiles = [];

  for (const row of rows) {
    assert.match(row.version, /^\d{14}$/);
    assert.match(row.name, /^[a-z0-9]+(?:_[a-z0-9]+)*$/);
    assert.ok(!versions.has(row.version), `Duplicate manifest version: ${row.version}`);
    versions.add(row.version);
    expectedFiles.push(`${row.version}_${row.name}.sql`);
  }

  expectedFiles.sort();
  const tracked = new Set(files);
  const missingManifestFiles = expectedFiles.filter(filename => !tracked.has(filename));
  assert.deepEqual(
    missingManifestFiles,
    [],
    'An applied Production migration from the manifest is missing from the repository'
  );

  // The manifest is a fixed read-only snapshot. New, unapplied migrations may
  // be committed after that snapshot, but no older or same-version file may
  // silently appear outside the applied Production history.
  const manifestVersions = rows.map(row => row.version).sort();
  const latestAppliedVersion = manifestVersions.at(-1);
  const expected = new Set(expectedFiles);
  const pendingFiles = files.filter(filename => !expected.has(filename));

  for (const filename of pendingFiles) {
    validatePendingMigrationFilename(filename, latestAppliedVersion);
  }

  const appliedAtCapture = rows.filter(row => row.applied_at_capture !== false).length;
  assert.equal(
    appliedAtCapture,
    manifest.applied_count,
    'The manifest applied_count must equal rows marked applied at capture time'
  );
});
