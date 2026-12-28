import type { DbExecutor } from "./adapter.js";
import { ParamCollector } from "./dialect.js";

export interface PurgeOptions {
  now?: Date;
  /** Rows per DELETE, to keep each lock short. Default 1000. */
  batchSize?: number;
  /** How long delivered outbox events are kept. Default 7 days. */
  outboxRetentionMs?: number;
}

/**
 * Deletes expired idempotency records and outbox events that were delivered before the retention
 * period. Undelivered events are never deleted. Run it periodically, e.g. once an hour.
 */
export async function purgeSystemTables(
  db: DbExecutor,
  opts: PurgeOptions = {},
): Promise<{ idempotency: number; outbox: number }> {
  const now = opts.now ?? new Date();
  const batch = Math.max(1, Math.trunc(opts.batchSize ?? 1000));
  const retention = opts.outboxRetentionMs ?? 7 * 86_400_000;

  const purge = async (table: string, key: string, column: string, before: Date) => {
    let total = 0;
    for (;;) {
      const c = new ParamCollector(db.dialect);
      const { changes } = await db.execute(
        `DELETE FROM "${table}" WHERE (${key}) IN (SELECT ${key} FROM "${table}" WHERE "${column}" <= ${c.add(before.toISOString())} LIMIT ${batch})`,
        c.values,
      );
      total += changes;
      if (changes < batch) return total;
    }
  };

  return {
    idempotency: await purge(
      "_srv_idempotency",
      '"actor_id", "command", "idem_key"',
      "expires_at",
      now,
    ),
    outbox: await purge("_srv_outbox", '"id"', "processed_at", new Date(now.getTime() - retention)),
  };
}
