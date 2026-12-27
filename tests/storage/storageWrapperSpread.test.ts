// @vitest-environment node

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { createNodeSqliteExecutor } from "../../drivers/sqlite/adapters/nodeAdapter.ts";
import { SqliteStorage } from "../../drivers/sqlite/storage.ts";
import {
  getSqlStorage,
  setSqlStorageForTesting,
} from "src/ts/storage/sql/sqlStorageFactory";

const tempDirs: string[] = [];

/**
 * Verifies domain read and query methods remain callable after wrapping storage with event and read-cache facades.
 * 이벤트 및 읽기 캐시 파사드로 저장소를 감싼 뒤에도 도메인 읽기/조회 메서드가 정상 호출되는지 검증함.
 */
async function verifyWrappedDomainMethodsCallable(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "risuai-wrapped-domain-methods-"));
  tempDirs.push(dir);
  const storage = new SqliteStorage(
    createNodeSqliteExecutor(join(dir, "test.sqlite")),
    "node-sqlite",
  );
  await storage.init();
  setSqlStorageForTesting(storage);
  try {
    const wrapped = await getSqlStorage();
    const char = await wrapped.character.create("Alice");
    const chat = await wrapped.chat.create(char.id, "Chat A", 0);

    const listedChars = await wrapped.character.list({ offset: 0, limit: 10 });
    expect(listedChars.map((item) => item.chaId)).toContain(char.id);
    expect(await wrapped.character.count()).toBeGreaterThanOrEqual(1);

    const chatFields = await wrapped.chat.read(chat.id, "id", "name", "position");
    expect(chatFields.name).toBe("Chat A");
    const readManyChats = await wrapped.chat.readMany([chat.id], ["id", "name"]);
    expect(readManyChats).toHaveLength(1);
    expect(await wrapped.chat.list(char.id)).toHaveLength(1);

    expect(await wrapped.message.list(chat.id, { mode: "full" })).toEqual([]);
    expect(await wrapped.branch.list(chat.id)).toBeInstanceOf(Array);
    expect(await wrapped.setting.keys()).toBeInstanceOf(Array);
    expect(await wrapped.preset.count()).toBeGreaterThanOrEqual(0);
    expect(await wrapped.persona.count()).toBeGreaterThanOrEqual(0);
    expect(await wrapped.module.count()).toBeGreaterThanOrEqual(0);
    expect(await wrapped.lorebook.count()).toBeGreaterThanOrEqual(0);
    expect(await wrapped.script.count()).toBeGreaterThanOrEqual(0);
    expect(await wrapped.authorNote.count()).toBeGreaterThanOrEqual(0);
    expect(await wrapped.pluginCustomStorage.count()).toBeGreaterThanOrEqual(0);
    expect(await wrapped.plugin.loadAll()).toBeInstanceOf(Array);
    expect(await wrapped.prompt.read()).toBeDefined();
  } finally {
    setSqlStorageForTesting(null);
    await storage.close();
  }
}

describe("sqlStorageFactory wrapped domain methods", () => {
  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("preserves domain methods when wrapped with storage events and read caches", () =>
    verifyWrappedDomainMethodsCallable());
});
