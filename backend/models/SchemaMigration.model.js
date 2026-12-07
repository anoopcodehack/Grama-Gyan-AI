import mongoose from "mongoose";

const SchemaMigrationSchema = new mongoose.Schema({
  version: { type: String, required: true, unique: true, index: true },
  name: { type: String, required: true },
  checksum: { type: String, required: true },
  appliedAt: { type: Date, default: Date.now },
});

export default mongoose.model("SchemaMigration", SchemaMigrationSchema);
