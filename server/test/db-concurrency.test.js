/* Regression tests for the single-connection SQLite transaction queue. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { connect } = require("../lib/db");

test("SQLite queues unrelated statements behind an open transaction", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mujtama-db-tx-"));
  const db = await connect("sqlite:" + path.join(dir, "test.sqlite"));
  try {
    await db.exec("CREATE TABLE tx_probe (id TEXT PRIMARY KEY)");
    let enteredResolve, releaseResolve;
    const entered = new Promise(resolve => { enteredResolve = resolve; });
    const release = new Promise(resolve => { releaseResolve = resolve; });
    const tx = db.tx(async () => {
      await db.run("INSERT INTO tx_probe(id) VALUES($1)", ["inside"]);
      enteredResolve();
      await release;
      throw new Error("rollback probe");
    });
    await entered;
    let outsideFinished = false;
    const outside = db.run("INSERT INTO tx_probe(id) VALUES($1)", ["outside"]).then(() => { outsideFinished = true; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(outsideFinished, false, "outside write must wait until transaction releases the connection");
    releaseResolve();
    await assert.rejects(tx, /rollback probe/);
    await outside;
    assert.equal(await db.get("SELECT id FROM tx_probe WHERE id='inside'"), undefined);
    assert.ok(await db.get("SELECT id FROM tx_probe WHERE id='outside'"));
  } finally {
    await db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("SQLite routes closure-based db calls into the active transaction context", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mujtama-db-scope-"));
  const db = await connect("sqlite:" + path.join(dir, "test.sqlite"));
  try {
    await db.exec("CREATE TABLE tx_probe (id TEXT PRIMARY KEY)");
    await assert.rejects(db.tx(async () => {
      await db.run("INSERT INTO tx_probe(id) VALUES($1)", ["scoped"]);
      throw new Error("scoped rollback");
    }), /scoped rollback/);
    assert.equal(await db.get("SELECT id FROM tx_probe WHERE id='scoped'"), undefined);
  } finally {
    await db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test("parallel sibling SQLite savepoints are serialized and roll back independently", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mujtama-db-parallel-sp-"));
  const db = await connect("sqlite:" + path.join(dir, "test.sqlite"));
  try {
    await db.exec("CREATE TABLE tx_probe (id TEXT PRIMARY KEY)");
    await db.tx(async () => {
      const outcomes = await Promise.allSettled([
        db.tx(async () => {
          await db.run("INSERT INTO tx_probe(id) VALUES($1)", ["parallel-rollback"]);
          await Promise.resolve();
          throw new Error("nested rollback");
        }),
        db.tx(async () => {
          await db.run("INSERT INTO tx_probe(id) VALUES($1)", ["parallel-commit"]);
        })
      ]);
      assert.equal(outcomes[0].status, "rejected");
      assert.equal(outcomes[1].status, "fulfilled");
    });
    assert.equal(await db.get("SELECT id FROM tx_probe WHERE id='parallel-rollback'"), undefined);
    assert.ok(await db.get("SELECT id FROM tx_probe WHERE id='parallel-commit'"));
  } finally {
    await db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
