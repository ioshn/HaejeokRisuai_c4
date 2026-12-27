// @vitest-environment node

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { PluginMetadata } from "@risuai/protocol/domain/pluginTypes.ts";
import { createNodeSqliteExecutor } from "../../drivers/sqlite/adapters/nodeAdapter.ts";
import { SqliteStorage } from "../../drivers/sqlite/storage.ts";

const tempDirs: string[] = [];

/**
 * Builds a plugin metadata fixture for storage contract tests.
 * 저장소 계약 테스트용 플러그인 메타데이터 픽스처를 생성한다.
 *
 * @param id - Plugin identifier. 플러그인 식별자.
 * @param position - Sort position. 정렬 위치.
 * @param enabled - Whether the plugin is enabled. 플러그인 활성화 여부.
 * @returns Plugin metadata record. 플러그인 메타데이터 레코드.
 */
function makePlugin(
  id: string,
  position: number,
  enabled: boolean,
): PluginMetadata {
  return {
    id,
    position,
    name: `Plugin-${id}`,
    displayName: `Display ${id}`,
    version: "3.0",
    enabled,
    arguments: {},
    realArg: {},
    argMeta: {},
    customLink: [],
    versionOfPlugin: "1.0.0",
    updateURL: "",
    allowedIPC: [],
  };
}

describe("ISqlStorage plugin.loadAllWithScripts", () => {
  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("returns ordered plugin metadata and scripts atomically and honors enabledOnly", async () => {
    const dir = mkdtempSync(join(tmpdir(), "plugin-load-all-with-scripts-"));
    tempDirs.push(dir);
    const storage = new SqliteStorage(
      createNodeSqliteExecutor(join(dir, "test.sqlite")),
      "node-sqlite",
    );
    await storage.init();
    try {
      await storage.plugin.upsert(makePlugin("p1", 0, true));
      await storage.plugin.script.upsert({ pluginId: "p1", script: "console.log('p1');" });
      await storage.plugin.upsert(makePlugin("p2", 1, false));
      await storage.plugin.upsert(makePlugin("p3", 2, true));
      await storage.plugin.script.upsert({ pluginId: "p3", script: "console.log('p3');" });

      const all = await storage.plugin.loadAllWithScripts();
      expect(all.map((entry) => [entry.metadata.id, entry.script])).toEqual([
        ["p1", "console.log('p1');"],
        ["p2", ""],
        ["p3", "console.log('p3');"],
      ]);

      const enabledOnly = await storage.plugin.loadAllWithScripts({ enabledOnly: true });
      expect(enabledOnly.map((entry) => [entry.metadata.id, entry.script])).toEqual([
        ["p1", "console.log('p1');"],
        ["p3", "console.log('p3');"],
      ]);
    } finally {
      await storage.close();
    }
  });
});
