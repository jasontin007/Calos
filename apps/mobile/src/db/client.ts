import { openDatabaseAsync } from 'expo-sqlite';

export type SqlBindValue = string | number | null;

export interface DbRunResult {
  lastInsertRowId: number;
  changes: number;
}

export interface DbClient {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: readonly SqlBindValue[]): Promise<DbRunResult>;
  getFirstAsync<T = Record<string, unknown>>(
    sql: string,
    params?: readonly SqlBindValue[]
  ): Promise<T | null>;
  getAllAsync<T = Record<string, unknown>>(
    sql: string,
    params?: readonly SqlBindValue[]
  ): Promise<T[]>;
  withTransactionAsync<T>(fn: () => Promise<T>): Promise<T>;
}

export function generateUuidV4(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }

  const bytes = new Uint8Array(16);
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function openExpoDb(dbName = 'calos.db'): Promise<DbClient> {
  const nativeDb = await openDatabaseAsync(dbName);
  await nativeDb.execAsync('PRAGMA foreign_keys = ON;');

  return {
    async execAsync(sql: string): Promise<void> {
      await nativeDb.execAsync(sql);
    },
    async runAsync(
      sql: string,
      params: readonly SqlBindValue[] = []
    ): Promise<DbRunResult> {
      const result = await nativeDb.runAsync(sql, [...params]);
      return {
        lastInsertRowId: Number(result.lastInsertRowId ?? 0),
        changes: Number(result.changes ?? 0),
      };
    },
    async getFirstAsync<T = Record<string, unknown>>(
      sql: string,
      params: readonly SqlBindValue[] = []
    ): Promise<T | null> {
      const row = await nativeDb.getFirstAsync<T>(sql, [...params]);
      return row ?? null;
    },
    async getAllAsync<T = Record<string, unknown>>(
      sql: string,
      params: readonly SqlBindValue[] = []
    ): Promise<T[]> {
      return await nativeDb.getAllAsync<T>(sql, [...params]);
    },
    async withTransactionAsync<T>(fn: () => Promise<T>): Promise<T> {
      let result!: T;
      await nativeDb.withTransactionAsync(async () => {
        result = await fn();
      });
      return result;
    },
  };
}

export const openCalosDatabase = openExpoDb;
