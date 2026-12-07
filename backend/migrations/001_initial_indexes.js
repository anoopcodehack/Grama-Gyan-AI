export const version = "001";
export const name = "initial_indexes";

export async function up(db) {
  await db.collection("textbookchunks").createIndex({ board: 1, class: 1, language: 1 }, { name: "idx_chunk_curriculum" });
  await db.collection("analogylibraries").createIndex({ keywords: 1 }, { name: "idx_analogy_keywords" });
  await db.collection("querycaches").createIndex({ query_hash: 1 }, { unique: true, name: "idx_querycache_hash" });
  await db.collection("querycaches").createIndex({ createdAt: 1 }, { expireAfterSeconds: 2592000, name: "idx_querycache_ttl" });
  await db.collection("sessions").createIndex({ studentId: 1, createdAt: -1 }, { name: "idx_session_student_recent" });
  await db.collection("studentprofiles").createIndex({ board: 1, class: 1, village: 1 }, { name: "idx_student_cohort" });
}

export async function down(db) {
  const drops = [
    ["textbookchunks", "idx_chunk_curriculum"],
    ["analogylibraries", "idx_analogy_keywords"],
    ["sessions", "idx_session_student_recent"],
    ["studentprofiles", "idx_student_cohort"],
  ];
  for (const [collection, indexName] of drops) {
    try {
      await db.collection(collection).dropIndex(indexName);
    } catch (err) {
      if (err?.codeName !== "IndexNotFound") throw err;
    }
  }
}
