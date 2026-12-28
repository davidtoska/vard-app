-- AUTO-GENERATED srv/1 PostgreSQL 18 DDL for TaskHub (acme.taskhub v1.0.0)

CREATE TABLE IF NOT EXISTS "_srv_options" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "set_key" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "color" TEXT,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  UNIQUE ("set_key", "key")
);

CREATE TABLE IF NOT EXISTS "_srv_idempotency" (
  "actor_id" TEXT NOT NULL,
  "command" TEXT NOT NULL,
  "idem_key" TEXT NOT NULL,
  "request_hash" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "response_status" INTEGER,
  "response_body" TEXT,
  "invalidates_json" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY ("actor_id", "command", "idem_key")
);

CREATE TABLE IF NOT EXISTS "_srv_outbox" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "event_name" TEXT NOT NULL,
  "payload_json" JSONB NOT NULL,
  "actor_id" TEXT,
  "command" TEXT NOT NULL,
  "idempotency_key" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "processed_at" TIMESTAMPTZ(3)
);

CREATE INDEX IF NOT EXISTS "idx_srv_idempotency_expires_at" ON "_srv_idempotency" ("expires_at");
CREATE INDEX IF NOT EXISTS "idx_srv_outbox_processed_at" ON "_srv_outbox" ("processed_at");

CREATE TABLE IF NOT EXISTS "user" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "email" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'member',
  CHECK ("role" IN ('viewer', 'member', 'admin'))
);

CREATE TABLE IF NOT EXISTS "project" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "slug" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "is_private" BOOLEAN NOT NULL DEFAULT FALSE,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id")
);

CREATE INDEX IF NOT EXISTS "idx_project_created_by_id" ON "project" ("created_by_id");

CREATE TABLE IF NOT EXISTS "task" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "assignee_id" UUID,
  "category_id" UUID,
  "title" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'todo',
  "internal_cost_cents" BIGINT,
  CHECK ("status" IN ('todo', 'in_progress', 'done', 'archived')),
  CONSTRAINT "chk_task_non_negative_cost" CHECK ((("internal_cost_cents" IS NULL) OR ("internal_cost_cents" >= 0))),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("project_id") REFERENCES "project"("id"),
  FOREIGN KEY ("assignee_id") REFERENCES "user"("id"),
  FOREIGN KEY ("category_id") REFERENCES "_srv_options"("id")
);

CREATE INDEX IF NOT EXISTS "idx_task_created_by_id" ON "task" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_task_project_id" ON "task" ("project_id");
CREATE INDEX IF NOT EXISTS "idx_task_assignee_id" ON "task" ("assignee_id");
CREATE INDEX IF NOT EXISTS "idx_task_category_id" ON "task" ("category_id");
