import { WeightLogSchema, type WeightLog } from '@calos/shared';
import { generateUuidV4, type DbClient } from '../client';

interface WeightLogRow {
  id: string;
  date_key: string;
  weight_kg: number;
  note: string | null;
  recorded_at: string;
}

function mapWeightRow(row: WeightLogRow): WeightLog {
  return WeightLogSchema.parse({
    id: row.id,
    dateKey: row.date_key,
    weightKg: Number(row.weight_kg),
    note: row.note,
    recordedAt: row.recorded_at,
  });
}

export interface UpsertWeightLogInput {
  id?: string;
  dateKey: string;
  weightKg: number;
  note?: string | null;
  recordedAt?: string;
}

export async function upsertWeightLog(
  db: DbClient,
  input: UpsertWeightLogInput
): Promise<WeightLog> {
  const id = input.id ?? generateUuidV4();
  const recordedAt = input.recordedAt ?? new Date().toISOString();
  const note = input.note ?? null;

  const validated = WeightLogSchema.parse({
    id,
    dateKey: input.dateKey,
    weightKg: input.weightKg,
    note,
    recordedAt,
  });

  await db.runAsync(
    `INSERT INTO weight_logs (id, date_key, weight_kg, note, recorded_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(date_key) DO UPDATE SET
       weight_kg = excluded.weight_kg,
       note = excluded.note,
       recorded_at = excluded.recorded_at;`,
    [
      validated.id,
      validated.dateKey,
      validated.weightKg,
      validated.note,
      validated.recordedAt,
    ]
  );

  const row = await db.getFirstAsync<WeightLogRow>(
    'SELECT * FROM weight_logs WHERE date_key = ?;',
    [validated.dateKey]
  );
  if (!row) {
    throw new Error('Failed to read upserted weight log');
  }
  return mapWeightRow(row);
}

export async function getWeightLogs(
  db: DbClient,
  limit?: number
): Promise<WeightLog[]> {
  const rows =
    limit !== undefined
      ? await db.getAllAsync<WeightLogRow>(
          'SELECT * FROM weight_logs ORDER BY date_key DESC LIMIT ?;',
          [limit]
        )
      : await db.getAllAsync<WeightLogRow>(
          'SELECT * FROM weight_logs ORDER BY date_key DESC;'
        );
  return rows.map(mapWeightRow);
}

export async function getWeightLogsInRange(
  db: DbClient,
  startDateKey: string,
  endDateKey: string
): Promise<WeightLog[]> {
  const rows = await db.getAllAsync<WeightLogRow>(
    'SELECT * FROM weight_logs WHERE date_key >= ? AND date_key <= ? ORDER BY date_key ASC;',
    [startDateKey, endDateKey]
  );
  return rows.map(mapWeightRow);
}

export async function deleteWeightLog(
  db: DbClient,
  id: string
): Promise<boolean> {
  const result = await db.runAsync('DELETE FROM weight_logs WHERE id = ?;', [
    id,
  ]);
  return result.changes > 0;
}
