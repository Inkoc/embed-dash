import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { openDatabase } from "./db.js";

test("the history migration folds existing Unicode text and indexes creation time", () => {
  const dir = mkdtempSync(join(tmpdir(), "history-migration-"));
  let db = openDatabase(dir);
  try {
    db.prepare(
      "INSERT INTO sends (id, payload_json, search_text, status, created_at, updated_at) VALUES ('old', '{}', 'ÉTÉ Αθήνα', 'done', 1, 1)",
    ).run();
    // Replay the generated migration against a database at the preceding version.
    db.exec(
      "DROP INDEX sends_created_at_idx; DROP INDEX sends_due_idx; DROP TABLE channel_groups",
    );
    const journal = JSON.parse(
      readFileSync(
        new URL("../drizzle/meta/_journal.json", import.meta.url),
        "utf8",
      ),
    ) as { entries: { tag: string; when: number }[] };
    const historyVersion = journal.entries.find((entry) =>
      entry.tag.startsWith("0008_"),
    )!.when;
    db.exec(
      `DELETE FROM __drizzle_migrations WHERE created_at >= ${historyVersion}`,
    );
    db.exec(
      "ALTER TABLE send_targets DROP COLUMN guild_search; ALTER TABLE send_targets DROP COLUMN channel_search; ALTER TABLE send_targets DROP COLUMN channel_kind; ALTER TABLE send_targets DROP COLUMN publish_status; ALTER TABLE send_targets DROP COLUMN publish_error; ALTER TABLE sends DROP COLUMN imported",
    );
    db.close();
    db = openDatabase(dir);
    expect(db.prepare("SELECT search_text FROM sends").get()).toEqual({
      search_text: "été αθήνα",
    });
    expect(
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'sends_created_at_idx'",
        )
        .get(),
    ).toBeTruthy();
  } finally {
    db.close();
    rmSync(dir, { recursive: true });
  }
});

test("destination search migration backfills Unicode names", () => {
  const dir = mkdtempSync(join(tmpdir(), "destination-migration-"));
  let db = openDatabase(dir);
  try {
    db.exec(
      "INSERT INTO sends (id, payload_json, search_text, status, created_at, updated_at) VALUES ('old', '{}', '', 'done', 1, 1)",
    );
    db.prepare(
      "INSERT INTO send_targets (id, send_id, guild_id, guild_name, channel_id, channel_name, status, position) VALUES ('copy', 'old', 'guild', ?, 'channel', ?, 'sent', 0)",
    ).run("ÉTÉ Αθήνα", "ÜBER");
    db.exec(
      "ALTER TABLE send_targets DROP COLUMN guild_search; ALTER TABLE send_targets DROP COLUMN channel_search; ALTER TABLE sends DROP COLUMN imported",
    );
    const journal = JSON.parse(
      readFileSync(
        new URL("../drizzle/meta/_journal.json", import.meta.url),
        "utf8",
      ),
    ) as { entries: { tag: string; when: number }[] };
    const searchVersion = journal.entries.find((entry) =>
      entry.tag.startsWith("0012_"),
    )!.when;
    db.exec(
      `DELETE FROM __drizzle_migrations WHERE created_at >= ${searchVersion}`,
    );
    db.close();
    db = openDatabase(dir);
    expect(
      db.prepare("SELECT guild_search, channel_search FROM send_targets").get(),
    ).toEqual({ guild_search: "été αθήνα", channel_search: "über" });
  } finally {
    db.close();
    rmSync(dir, { recursive: true });
  }
});
