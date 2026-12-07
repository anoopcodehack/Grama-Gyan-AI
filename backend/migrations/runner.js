import crypto from "crypto";
import path from "path";
import { pathToFileURL } from "url";

export function computeMigrationChecksum(migration) {
  const source = `${migration.version}:${migration.name}:${migration.up.toString()}:${migration.down.toString()}`;
  return crypto.createHash("sha256").update(source).digest("hex");
}

export function planMigrations({ migrations, appliedRecords }) {
  const sorted = [...migrations].sort((a, b) => a.version.localeCompare(b.version));
  const seenVersions = new Set();
  for (const m of sorted) {
    if (!m.version || typeof m.up !== "function" || typeof m.down !== "function") {
      throw new Error(`Invalid migration definition for version '${m?.version || "unknown"}'.`);
    }
    if (seenVersions.has(m.version)) {
      throw new Error(`Duplicate migration version detected: ${m.version}`);
    }
    seenVersions.add(m.version);
  }

  const appliedByVersion = new Map(appliedRecords.map((r) => [r.version, r]));
  const pending = [];

  for (const migration of sorted) {
    const checksum = computeMigrationChecksum(migration);
    const existing = appliedByVersion.get(migration.version);
    if (existing) {
      if (existing.checksum !== checksum) {
        throw new Error(
          `Migration checksum mismatch for version ${migration.version} (${migration.name}). Create a new migration instead of modifying an applied one.`
        );
      }
      continue;
    }
    pending.push({ ...migration, checksum });
  }

  return {
    pending,
    applied: [...appliedRecords].sort((a, b) => a.version.localeCompare(b.version)),
  };
}

export async function runMigrations({ migrations, store, logger = console }) {
  const appliedRecords = await store.getApplied();
  const { pending } = planMigrations({ migrations, appliedRecords });

  if (pending.length === 0) {
    logger.info("[Migrations] Database schema is already up to date.");
    return [];
  }

  const executed = [];
  for (const migration of pending) {
    logger.info(`[Migrations] Applying ${migration.version}_${migration.name}...`);
    await migration.up(store.db);
    await store.recordApplied({
      version: migration.version,
      name: migration.name,
      checksum: migration.checksum,
      appliedAt: new Date(),
    });
    executed.push(migration.version);
  }

  logger.info(`[Migrations] Applied ${executed.length} migration(s): ${executed.join(", ")}`);
  return executed;
}

export async function rollbackLastMigration({ migrations, store, logger = console }) {
  const appliedRecords = await store.getApplied();
  if (appliedRecords.length === 0) {
    logger.info("[Migrations] No applied migrations to roll back.");
    return null;
  }

  const sortedApplied = [...appliedRecords].sort((a, b) => a.version.localeCompare(b.version));
  const latest = sortedApplied[sortedApplied.length - 1];
  const migration = migrations.find((m) => m.version === latest.version);

  if (!migration) {
    throw new Error(`Cannot roll back unknown migration version '${latest.version}'.`);
  }

  logger.info(`[Migrations] Rolling back ${migration.version}_${migration.name}...`);
  await migration.down(store.db);
  await store.removeApplied(migration.version);
  return migration.version;
}

async function loadAllMigrations() {
  const files = [
    "./001_initial_indexes.js",
    "./002_schema_v2_citations_and_versioning.js",
  ];
  return Promise.all(files.map((f) => import(f)));
}

async function main() {
  const command = process.argv[2] || "up";
  const dotenv = await import("dotenv");
  const mongoose = (await import("mongoose")).default;
  const { connectDB, disconnectDB } = await import("../config/db.js");
  const SchemaMigration = (await import("../models/SchemaMigration.model.js")).default;
  const logger = (await import("../utils/logger.js")).default;

  dotenv.config({ path: path.resolve(process.cwd(), "..", ".env") });
  dotenv.config();

  if (!process.env.MONGODB_URI) {
    logger.error("[Migrations] MONGODB_URI is required to run database migrations.");
    process.exit(1);
  }

  await connectDB();
  const db = mongoose.connection.db;
  if (!db) {
    logger.error("[Migrations] Unable to acquire MongoDB handle.");
    process.exit(1);
  }

  const store = {
    db,
    getApplied: () => SchemaMigration.find({}).lean(),
    recordApplied: (record) => SchemaMigration.create(record),
    removeApplied: (version) => SchemaMigration.deleteOne({ version }),
  };

  try {
    const migrations = await loadAllMigrations();
    if (command === "status") {
      const plan = planMigrations({ migrations, appliedRecords: await store.getApplied() });
      console.log("Applied:", plan.applied.map((a) => `${a.version}_${a.name}`));
      console.log("Pending:", plan.pending.map((p) => `${p.version}_${p.name}`));
    } else if (command === "down") {
      await rollbackLastMigration({ migrations, store, logger });
    } else {
      await runMigrations({ migrations, store, logger });
    }
  } finally {
    await disconnectDB();
  }
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  main().catch((err) => {
    console.error("[Migrations Fatal]", err);
    process.exit(1);
  });
}
