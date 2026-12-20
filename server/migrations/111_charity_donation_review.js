/* 111 — Hold charity donations completed after a campaign/org stops accepting funds.
 * Keep the verified Pi payment reference, but do not credit a campaign whose state changed
 * before the completion handler acquired the shared organisation→campaign locks.
 */
module.exports = {
  id: "111_charity_donation_review",
  async up(db, exec) {
    await exec(`
ALTER TABLE charity_donations ADD COLUMN review_reason TEXT;
ALTER TABLE charity_donations ADD COLUMN reviewed_at {TS};
ALTER TABLE charity_donations ADD COLUMN reviewed_by TEXT;
CREATE INDEX IF NOT EXISTS charity_donations_review ON charity_donations(status, completed_at);
`);
  },
  async down(db, exec) {
    await exec(`
DROP INDEX IF EXISTS charity_donations_review;
ALTER TABLE charity_donations DROP COLUMN reviewed_by;
ALTER TABLE charity_donations DROP COLUMN reviewed_at;
ALTER TABLE charity_donations DROP COLUMN review_reason;
`);
  }
};
