import type { DbAdapter } from "./adapter.js";
import { ParamCollector } from "./dialect.js";

export interface OutboxEvent {
  id: string;
  event_name: string;
  payload: unknown;
  actor_id: string | null;
  command: string;
}

/**
 * Delivers unprocessed outbox events in order and marks each one after `deliver` resolves. Returns the
 * number delivered. When `deliver` rejects, the event stays queued and the error is rethrown.
 *
 * Delivery is at least once: a crash between delivery and marking, or two processes relaying at the
 * same time, repeats an event. Run one relay, and let receivers deduplicate on `event.id`.
 */
export async function relayOutbox(
  db: DbAdapter,
  deliver: (event: OutboxEvent) => Promise<void>,
  limit = 100,
): Promise<number> {
  const rows = await db.query<Record<string, unknown>>(
    `SELECT * FROM "_srv_outbox" WHERE "processed_at" IS NULL ORDER BY "id" LIMIT ${Math.max(1, Math.trunc(limit))}`,
  );
  for (const row of rows) {
    const raw = row.payload_json; // TEXT on SQLite, JSONB on PostgreSQL
    const payload = typeof raw === "string" ? JSON.parse(raw) : raw;
    await deliver({
      id: String(row.id),
      event_name: String(row.event_name),
      payload,
      actor_id: (row.actor_id as string | null) ?? null,
      command: String(row.command),
    });
    const p = new ParamCollector(db.dialect);
    await db.execute(
      `UPDATE "_srv_outbox" SET "processed_at" = ${p.add(new Date().toISOString())} WHERE "id" = ${p.add(row.id)}`,
      p.values,
    );
  }
  return rows.length;
}
