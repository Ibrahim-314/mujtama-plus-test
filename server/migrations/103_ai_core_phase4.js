/* 103 — v2.191 «Mujtama+ AI Core» phase 4: image and file INPUT in AI Center chats. PURELY ADDITIVE: one new table, nothing else
 * touched (no existing column, row or index changes; old conversations read exactly as before).
 *   ai_attachments  one row per file a member attached in the AI Center. Owner-only (every query carries user_id = the member).
 *     kind          image | document          type   jpeg | png | webp | pdf | docx | xlsx | txt | md | csv | json | code
 *     storage_key   the bytes in the app's existing storage (lib/storage.js, prefix aif/ — never served by /media/), ONLY for
 *                   images and PDFs (sent as files to connectors that read them). DOCX / XLSX / text keep only their extracted text.
 *     extracted     the extracted text (capped), extract_status ok | empty | na, chars = its full length, pages (PDF)
 *     message_id    NULL until the member presses send; then the user message it went with (send_mode image | native | text)
 *   Unsent rows are swept after 24 h. A conversation's deletion removes its attachments and their bytes.
 * down() drops exactly this table. */
module.exports = {
  id: "103_ai_core_phase4",
  async up(db, exec) {
    const blob = "TEXT";
    await exec(`
CREATE TABLE IF NOT EXISTS ai_attachments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  conversation_id TEXT,
  message_id TEXT,
  kind TEXT NOT NULL,
  type TEXT NOT NULL,
  mime TEXT NOT NULL,
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT,
  storage_key TEXT,
  width INTEGER,
  height INTEGER,
  pages INTEGER,
  chars INTEGER,
  extract_status TEXT,
  extracted ${blob},
  send_mode TEXT,
  position INTEGER,
  created_at TEXT NOT NULL,
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS ai_att_user_msg ON ai_attachments(user_id, message_id);
CREATE INDEX IF NOT EXISTS ai_att_user_created ON ai_attachments(user_id, created_at);
CREATE INDEX IF NOT EXISTS ai_att_conv ON ai_attachments(conversation_id)`);
  },
  async down(db, exec) {
    await exec("DROP INDEX IF EXISTS ai_att_conv");
    await exec("DROP INDEX IF EXISTS ai_att_user_created");
    await exec("DROP INDEX IF EXISTS ai_att_user_msg");
    await exec("DROP TABLE IF EXISTS ai_attachments");
  }
};
