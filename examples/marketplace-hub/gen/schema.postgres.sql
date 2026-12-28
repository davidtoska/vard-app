-- AUTO-GENERATED srv/1 PostgreSQL 18 DDL for Marketplace Hub (marketplace-hub v1.0.0)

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
  "role" TEXT NOT NULL DEFAULT 'buyer',
  CHECK ("role" IN ('buyer', 'seller', 'moderator', 'support', 'admin'))
);

CREATE TABLE IF NOT EXISTS "store" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "owner_id" UUID NOT NULL,
  "slug" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "status" TEXT NOT NULL DEFAULT 'active',
  "internal_rating_note" TEXT,
  CHECK ("status" IN ('active', 'suspended', 'closed')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("owner_id") REFERENCES "user"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_store_created_by_id" ON "store" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_store_owner_id" ON "store" ("owner_id");

CREATE TABLE IF NOT EXISTS "order" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "buyer_id" UUID NOT NULL,
  "store_id" UUID NOT NULL,
  "seller_id" UUID NOT NULL,
  "shipping_tier_id" UUID NOT NULL,
  "order_number" TEXT NOT NULL UNIQUE,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "total_cents" BIGINT NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "shipping_address" TEXT NOT NULL,
  "shipped_at" TIMESTAMPTZ(3),
  "support_note" TEXT,
  CHECK ("status" IN ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled', 'refunded')),
  CONSTRAINT "chk_order_total_non_negative" CHECK (("total_cents" >= 0)),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("buyer_id") REFERENCES "user"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("store_id") REFERENCES "store"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("seller_id") REFERENCES "user"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("shipping_tier_id") REFERENCES "_srv_options"("id")
);

CREATE INDEX IF NOT EXISTS "idx_order_created_by_id" ON "order" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_order_buyer_id" ON "order" ("buyer_id");
CREATE INDEX IF NOT EXISTS "idx_order_store_id" ON "order" ("store_id");
CREATE INDEX IF NOT EXISTS "idx_order_seller_id" ON "order" ("seller_id");
CREATE INDEX IF NOT EXISTS "idx_order_shipping_tier_id" ON "order" ("shipping_tier_id");

CREATE TABLE IF NOT EXISTS "dispute" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "opened_by_id" UUID NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "internal_triage_note" TEXT,
  CHECK ("status" IN ('open', 'triaged', 'resolved', 'closed')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("order_id") REFERENCES "order"("id") ON DELETE CASCADE,
  FOREIGN KEY ("opened_by_id") REFERENCES "user"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_dispute_created_by_id" ON "dispute" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_dispute_order_id" ON "dispute" ("order_id");
CREATE INDEX IF NOT EXISTS "idx_dispute_opened_by_id" ON "dispute" ("opened_by_id");

CREATE TABLE IF NOT EXISTS "product" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "store_id" UUID NOT NULL,
  "seller_id" UUID NOT NULL,
  "category_id" UUID NOT NULL,
  "sku" TEXT NOT NULL UNIQUE,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "price_cents" BIGINT NOT NULL,
  "wholesale_cost_cents" BIGINT,
  "stock_qty" BIGINT NOT NULL DEFAULT 0,
  "featured_rank" BIGINT,
  "moderation_note" TEXT,
  CHECK ("status" IN ('draft', 'active', 'paused', 'flagged', 'archived')),
  CONSTRAINT "chk_product_price_non_negative" CHECK (("price_cents" >= 0)),
  CONSTRAINT "chk_product_stock_non_negative" CHECK (("stock_qty" >= 0)),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("store_id") REFERENCES "store"("id") ON DELETE CASCADE,
  FOREIGN KEY ("seller_id") REFERENCES "user"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("category_id") REFERENCES "_srv_options"("id")
);

CREATE INDEX IF NOT EXISTS "idx_product_created_by_id" ON "product" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_product_store_id" ON "product" ("store_id");
CREATE INDEX IF NOT EXISTS "idx_product_seller_id" ON "product" ("seller_id");
CREATE INDEX IF NOT EXISTS "idx_product_category_id" ON "product" ("category_id");

CREATE TABLE IF NOT EXISTS "moderation_action" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "moderator_id" UUID NOT NULL,
  "action" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "internal_evidence" TEXT,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE CASCADE,
  FOREIGN KEY ("moderator_id") REFERENCES "user"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_moderation_action_created_by_id" ON "moderation_action" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_moderation_action_product_id" ON "moderation_action" ("product_id");
CREATE INDEX IF NOT EXISTS "idx_moderation_action_moderator_id" ON "moderation_action" ("moderator_id");

CREATE TABLE IF NOT EXISTS "order_item" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "quantity" BIGINT NOT NULL,
  "unit_price_cents" BIGINT NOT NULL,
  "line_total_cents" BIGINT NOT NULL,
  CONSTRAINT "chk_order_item_line_total_non_negative" CHECK (("line_total_cents" >= 0)),
  CONSTRAINT "chk_order_item_quantity_positive" CHECK (("quantity" >= 1)),
  CONSTRAINT "chk_order_item_unit_price_non_negative" CHECK (("unit_price_cents" >= 0)),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("order_id") REFERENCES "order"("id") ON DELETE CASCADE,
  FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_order_item_created_by_id" ON "order_item" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_order_item_order_id" ON "order_item" ("order_id");
CREATE INDEX IF NOT EXISTS "idx_order_item_product_id" ON "order_item" ("product_id");

CREATE TABLE IF NOT EXISTS "public_inquiry" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "product_id" UUID,
  "contact_email" TEXT NOT NULL,
  "contact_name" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "internal_note" TEXT,
  CHECK ("status" IN ('open', 'triaged', 'resolved', 'closed')),
  FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_public_inquiry_product_id" ON "public_inquiry" ("product_id");

CREATE TABLE IF NOT EXISTS "review" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "author_id" UUID NOT NULL,
  "rating" BIGINT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT,
  "status" TEXT NOT NULL DEFAULT 'published',
  "moderation_flag_reason" TEXT,
  CHECK ("status" IN ('published', 'hidden', 'flagged')),
  CONSTRAINT "chk_review_rating_bounds" CHECK ((("rating" >= 1) AND ("rating" <= 5))),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE CASCADE,
  FOREIGN KEY ("author_id") REFERENCES "user"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_review_created_by_id" ON "review" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_review_product_id" ON "review" ("product_id");
CREATE INDEX IF NOT EXISTS "idx_review_author_id" ON "review" ("author_id");

CREATE TABLE IF NOT EXISTS "seller_payout" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "store_id" UUID NOT NULL,
  "seller_id" UUID NOT NULL,
  "amount_cents" BIGINT NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "reference_code" TEXT NOT NULL UNIQUE,
  "paid_at" TIMESTAMPTZ(3),
  CONSTRAINT "chk_seller_payout_amount_non_negative" CHECK (("amount_cents" >= 0)),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("store_id") REFERENCES "store"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("seller_id") REFERENCES "user"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_seller_payout_created_by_id" ON "seller_payout" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_seller_payout_store_id" ON "seller_payout" ("store_id");
CREATE INDEX IF NOT EXISTS "idx_seller_payout_seller_id" ON "seller_payout" ("seller_id");

CREATE TABLE IF NOT EXISTS "shipment" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "shipping_tier_id" UUID NOT NULL,
  "carrier" TEXT NOT NULL,
  "tracking_number" TEXT NOT NULL UNIQUE,
  "dispatched_at" TIMESTAMPTZ(3),
  "delivered_at" TIMESTAMPTZ(3),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("order_id") REFERENCES "order"("id") ON DELETE CASCADE,
  FOREIGN KEY ("shipping_tier_id") REFERENCES "_srv_options"("id")
);

CREATE INDEX IF NOT EXISTS "idx_shipment_created_by_id" ON "shipment" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_shipment_order_id" ON "shipment" ("order_id");
CREATE INDEX IF NOT EXISTS "idx_shipment_shipping_tier_id" ON "shipment" ("shipping_tier_id");
