export const version = "002";
export const name = "schema_v2_citations_and_versioning";

export async function up(db) {
  await db.collection("querycaches").updateMany(
    { schemaVersion: { $exists: false } },
    { $set: { schemaVersion: 2 } }
  );
  await db.collection("sessions").updateMany(
    { schemaVersion: { $exists: false } },
    { $set: { schemaVersion: 2 } }
  );
}

export async function down(db) {
  await db.collection("querycaches").updateMany(
    { schemaVersion: 2 },
    { $unset: { schemaVersion: "" } }
  );
  await db.collection("sessions").updateMany(
    { schemaVersion: 2 },
    { $unset: { schemaVersion: "" } }
  );
}
