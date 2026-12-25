/**
 * Retrieves the database backups.
 * 데이터베이스 백업(최근 SQL 리비전 ID 목록)을 조회함.
 *
 * @returns Promise resolving to an array of recent revision IDs. / 최근 리비전 ID 배열을 반환하는 프로미스.
 */
export async function getDbBackups() {
  // SQL-only: return revision IDs from the SQL backend.
  // Legacy database.bin backups are no longer created or managed.
  try {
    const { getSqlStorage } = await import(
      "../../../storage/sql/sqlStorageFactory"
    );
    const storage = await getSqlStorage();
    if (!storage.isEnabled()) return [];

    const revisions = await storage.revision.list(20);
    return revisions.map((r) => r.id);
  } catch {
    return [];
  }
}

export async function loadInternalBackup() {
  const { openInternalBackupList } = await import("../../stores.svelte");
  openInternalBackupList.set(true);
}
