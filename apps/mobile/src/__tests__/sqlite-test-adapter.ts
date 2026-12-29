import { DatabaseSync } from 'node:sqlite';
import type { DbClient, DbRunResult, SqlBindValue } from '../db/client';

export interface TestDbHandle {
  client: DbClient;
  raw: DatabaseSync;
  close: () => void;
}

export function createInMemoryTestDb(): TestDbHandle {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');

  let txDepth = 0;

  const client: DbClient = {
    async execAsync(sql: string): Promise<void> {
      raw.exec(sql);
    },

    async runAsync(
      sql: string,
      params: readonly SqlBindValue[] = []
    ): Promise<DbRunResult> {
      const stmt = raw.prepare(sql);
      const res = stmt.run(...params);
      return {
        lastInsertRowId: Number(res.lastInsertRowid ?? 0),
        changes: Number(res.changes ?? 0),
      };
    },

    runSync(
      sql: string,
      params: readonly SqlBindValue[] = []
    ): DbRunResult {
      const stmt = raw.prepare(sql);
      const res = stmt.run(...params);
      return {
        lastInsertRowId: Number(res.lastInsertRowid ?? 0),
        changes: Number(res.changes ?? 0),
      };
    },

    async getFirstAsync<T = Record<string, unknown>>(
      sql: string,
      params: readonly SqlBindValue[] = []
    ): Promise<T | null> {
      const stmt = raw.prepare(sql);
      const row = stmt.get(...params) as T | undefined;
      return row ?? null;
    },

    async getAllAsync<T = Record<string, unknown>>(
      sql: string,
      params: readonly SqlBindValue[] = []
    ): Promise<T[]> {
      const stmt = raw.prepare(sql);
      return stmt.all(...params) as T[];
    },

    async withTransactionAsync<T>(fn: () => Promise<T>): Promise<T> {
      const isOuter = txDepth === 0;
      const savepointName = `sp_${txDepth}`;
      txDepth += 1;

      if (isOuter) {
        raw.exec('BEGIN;');
      } else {
        raw.exec(`SAVEPOINT ${savepointName};`);
      }

      try {
        const result = await fn();
        if (isOuter) {
          raw.exec('COMMIT;');
        } else {
          raw.exec(`RELEASE SAVEPOINT ${savepointName};`);
        }
        return result;
      } catch (err) {
        if (isOuter) {
          raw.exec('ROLLBACK;');
        } else {
          raw.exec(`ROLLBACK TO SAVEPOINT ${savepointName};`);
          raw.exec(`RELEASE SAVEPOINT ${savepointName};`);
        }
        throw err;
      } finally {
        txDepth -= 1;
      }
    },

    withTransactionSync<T>(fn: () => T): T {
      const inRawTx = Boolean(
        (raw as { isTransaction?: boolean }).isTransaction
      );
      if (txDepth > 0 || inRawTx) {
        throw new Error(
          'Cannot run an independent synchronous transaction while another SQLite transaction is active'
        );
      }

      txDepth += 1;
      raw.exec('BEGIN;');
      try {
        const result = fn();
        raw.exec('COMMIT;');
        return result;
      } catch (err) {
        try {
          raw.exec('ROLLBACK;');
        } catch {
          // Preserve original error (e.g. SQLITE_READONLY).
        }
        throw err;
      } finally {
        txDepth -= 1;
      }
    },

    isInTransactionSync(): boolean {
      return (
        txDepth > 0 ||
        Boolean((raw as { isTransaction?: boolean }).isTransaction)
      );
    },
  };

  return {
    client,
    raw,
    close: () => raw.close(),
  };
}
