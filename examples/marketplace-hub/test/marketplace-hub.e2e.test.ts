import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { generateUuidV7 } from "@srv/sql";
import { describe, expect, it } from "vitest";
import { createStorefrontPublicClient } from "../gen/clients/storefront_public.js";
import { createTestHarness } from "../gen/testing.js";
import type {
  CreateProductResponse,
  ModerationQueueResponse,
  OpenDisputeResponse,
  OrderDetailResponse,
  PlaceOrderResponse,
  PublicCatalogResponse,
  PublicInquiriesResponse,
  PublicStoresResponse,
  SellerProductsResponse,
  SrvOptionRow,
  TransitionOrderStatusResponse,
  TriageInquiryResponse,
} from "../gen/types.js";
import { handlers } from "../src/handlers/index.js";

interface SeededFixture {
  harness: Awaited<ReturnType<typeof createTestHarness>>;
  sentEmails: Array<{ to: string; subject: string; body: string }>;
  users: {
    buyer1: { id: string; email: string; name: string };
    buyer2: { id: string; email: string; name: string };
    seller1: { id: string; email: string; name: string };
    seller2: { id: string; email: string; name: string };
    moderator: { id: string; email: string; name: string };
    support: { id: string; email: string; name: string };
    admin: { id: string; email: string; name: string };
  };
  options: {
    electronics: { id: string; key: string; label: string };
    books: { id: string; key: string; label: string };
    archivedCat: { id: string; key: string; label: string };
    expressShipping: { id: string; key: string; label: string };
    standardShipping: { id: string; key: string; label: string };
  };
  store1Id: string;
  store2Id: string;
}

async function setupFixture(): Promise<SeededFixture> {
  const sentEmails: Array<{ to: string; subject: string; body: string }> = [];
  const harness = await createTestHarness({
    handlers,
    ports: {
      NotificationPort: {
        async sendEmail(input) {
          sentEmails.push(input);
          return { accepted: true };
        },
      },
    },
  });

  const buyer1 = await harness.seedUser({
    email: "buyer1@test.local",
    name: "Buyer One",
    role: "buyer",
  });
  const buyer2 = await harness.seedUser({
    email: "buyer2@test.local",
    name: "Buyer Two",
    role: "buyer",
  });
  const seller1 = await harness.seedUser({
    email: "seller1@test.local",
    name: "Seller One",
    role: "seller",
  });
  const seller2 = await harness.seedUser({
    email: "seller2@test.local",
    name: "Seller Two",
    role: "seller",
  });
  const moderator = await harness.seedUser({
    email: "mod@test.local",
    name: "Mod One",
    role: "moderator",
  });
  const support = await harness.seedUser({
    email: "support@test.local",
    name: "Support One",
    role: "support",
  });
  const admin = await harness.seedUser({
    email: "admin@test.local",
    name: "Admin One",
    role: "admin",
  });

  const electronics = await harness.seedOption({
    set_key: "product_category",
    key: "electronics",
    label: "Electronics",
    sort_order: 1,
  });
  const books = await harness.seedOption({
    set_key: "product_category",
    key: "books",
    label: "Books",
    sort_order: 2,
  });
  const archivedCat = await harness.seedOption({
    set_key: "product_category",
    key: "legacy_media",
    label: "Legacy Media",
    sort_order: 3,
    active: false,
  });
  const expressShipping = await harness.seedOption({
    set_key: "shipping_tier",
    key: "express",
    label: "Express 2-Day",
    sort_order: 1,
  });
  const standardShipping = await harness.seedOption({
    set_key: "shipping_tier",
    key: "standard",
    label: "Standard Ground",
    sort_order: 2,
  });

  const now = new Date().toISOString();
  const store1Id = generateUuidV7();
  const store2Id = generateUuidV7();

  await harness.db.execute(
    'INSERT INTO "store" ("id", "created_at", "updated_at", "version", "created_by_id", "owner_id", "slug", "name", "description", "status", "internal_rating_note") VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)',
    [
      store1Id,
      now,
      now,
      seller1.id,
      seller1.id,
      "alpha-gadgets",
      "Alpha Gadgets",
      "Premium hardware",
      "active",
      "Top tier seller",
    ],
  );
  await harness.db.execute(
    'INSERT INTO "store" ("id", "created_at", "updated_at", "version", "created_by_id", "owner_id", "slug", "name", "description", "status", "internal_rating_note") VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)',
    [
      store2Id,
      now,
      now,
      seller2.id,
      seller2.id,
      "beta-books",
      "Beta Books",
      "Curated library",
      "active",
      "Needs audit",
    ],
  );

  return {
    harness,
    sentEmails,
    users: { buyer1, buyer2, seller1, seller2, moderator, support, admin },
    options: { electronics, books, archivedCat, expressShipping, standardShipping },
    store1Id,
    store2Id,
  };
}

describe("marketplace-hub E2E (10-step pipeline + Guarded CTE views)", () => {
  it("supports anonymous storefront views, SDK client, private view denial, and anonymous inquiry command", async () => {
    const fx = await setupFixture();
    try {
      const seller1Caller = fx.harness.asActor({
        id: fx.users.seller1.id,
        role: "seller",
        clientId: "seller_web",
      });
      const created = await seller1Caller.command<CreateProductResponse>("createProduct", {
        store_id: fx.store1Id,
        category_id: fx.options.electronics.id,
        sku: "ALP-100",
        title: "Wireless Keyboard Pro",
        status: "active",
        price_cents: 12900,
        wholesale_cost_cents: 6500,
        stock_qty: 10,
        featured_rank: 1,
      });
      expect(created.status).toBe(200);

      // Anonymous storefront view via harness
      const anonCatalog = await fx.harness.anonymous().view<PublicCatalogResponse>("publicCatalog");
      expect(anonCatalog.status).toBe(200);
      expect(anonCatalog.body.items).toHaveLength(1);
      const item = anonCatalog.body.items[0]!;
      expect(item.title).toBe("Wireless Keyboard Pro");
      // Field redaction: keys MUST be omitted, not null
      expect("wholesale_cost_cents" in item).toBe(false);
      expect("moderation_note" in item).toBe(false);
      expect(item.store && "internal_rating_note" in item.store).toBe(false);

      // Generated anonymous SDK talking directly to harness.fetch
      const storefrontClient = createStorefrontPublicClient({
        baseUrl: "http://srv.test",
        fetch: fx.harness.fetch,
      });
      const sdkStores = await storefrontClient.views.publicStores();
      expect(sdkStores.items.length).toBe(2);

      // Private views MUST deny anonymous callers (401 Unauthorized)
      expect((await fx.harness.anonymous().view("orderDetail")).status).toBe(401);
      expect((await fx.harness.anonymous().view("publicInquiries")).status).toBe(401);
      expect((await fx.harness.anonymous().view("sellerProducts")).status).toBe(401);
      expect((await fx.harness.anonymous().view("moderationQueue")).status).toBe(401);

      // Anonymous public inquiry command on entity with track_creator: false
      const inquiryRes = await storefrontClient.commands.submitPublicInquiry({
        product_id: created.body.data.id,
        contact_email: "visitor@example.com",
        contact_name: "Jane Visitor",
        subject: "Bulk pricing question",
        message: "Do you offer volume discounts for 50 units?",
      });
      expect(inquiryRes.data.status).toBe("open");

      // Outbox contains InquirySubmitted with actor_id === null
      const outbox = await fx.harness.getOutbox();
      const inqEvent = outbox.find((e) => e.event_name === "InquirySubmitted");
      expect(inqEvent).toBeDefined();
      expect(inqEvent?.actor_id).toBeNull();
      expect(inqEvent?.payload.inquiry_id).toBe(inquiryRes.data.id);

      // Support can read & triage the inquiry
      const supportCaller = fx.harness.asActor({
        id: fx.users.support.id,
        role: "support",
        clientId: "support_agent",
      });
      const inquiries = await supportCaller.view<PublicInquiriesResponse>("publicInquiries", {
        params: { subject_contains: "bulk" },
      });
      expect(inquiries.status).toBe(200);
      expect(inquiries.body.items).toHaveLength(1);

      const triaged = await supportCaller.command<TriageInquiryResponse>("triageInquiry", {
        inquiry_id: inquiryRes.data.id,
        expected_version: 1,
        new_status: "triaged",
        internal_note: "Assigned to enterprise team",
      });
      expect(triaged.status).toBe(200);
      expect(triaged.body.data.status).toBe("triaged");
      expect(triaged.body.data.version).toBe(2);
    } finally {
      await fx.harness.close();
    }
  });

  it("supports contains (case-insensitive + LIKE escaped), starts_with, and in filters", async () => {
    const fx = await setupFixture();
    try {
      const seller1 = fx.harness.asActor({
        id: fx.users.seller1.id,
        role: "seller",
        clientId: "seller_web",
      });
      const seller2 = fx.harness.asActor({
        id: fx.users.seller2.id,
        role: "seller",
        clientId: "seller_web",
      });

      await seller1.command("createProduct", {
        store_id: fx.store1Id,
        category_id: fx.options.electronics.id,
        sku: "ALP-KEY-1",
        title: "100% Mechanical Keyboard",
        status: "active",
        price_cents: 15000,
        stock_qty: 5,
      });
      await seller1.command("createProduct", {
        store_id: fx.store1Id,
        category_id: fx.options.electronics.id,
        sku: "ALP-MOU-1",
        title: "Ergonomic Wireless Mouse",
        status: "active",
        price_cents: 8000,
        stock_qty: 8,
      });
      await seller2.command("createProduct", {
        store_id: fx.store2Id,
        category_id: fx.options.books.id,
        sku: "BET-BK-1",
        title: "TypeScript_Guide Vol 1",
        status: "active",
        price_cents: 3900,
        stock_qty: 20,
      });

      const anon = fx.harness.anonymous();

      // Case-insensitive contains with literal '%' wildcard escaping
      const pctMatch = await anon.view<PublicCatalogResponse>("publicCatalog", {
        params: { search: "100%" },
      });
      expect(pctMatch.body.items).toHaveLength(1);
      expect(pctMatch.body.items[0]?.sku).toBe("ALP-KEY-1");

      // Case-insensitive contains with literal '_' wildcard escaping
      const underscoreMatch = await anon.view<PublicCatalogResponse>("publicCatalog", {
        params: { search: "typescript_g" },
      });
      expect(underscoreMatch.body.items).toHaveLength(1);
      expect(underscoreMatch.body.items[0]?.sku).toBe("BET-BK-1");

      // starts_with filter
      const prefixMatch = await anon.view<PublicCatalogResponse>("publicCatalog", {
        params: { sku_prefix: "ALP-" },
      });
      expect(prefixMatch.body.items).toHaveLength(2);

      // in filter using f.array(...)
      const catFilter = await anon.view<PublicCatalogResponse>("publicCatalog", {
        params: { categories: [fx.options.books.id] },
      });
      expect(catFilter.body.items).toHaveLength(1);
      expect(catFilter.body.items[0]?.sku).toBe("BET-BK-1");

      // Combined contains + starts_with + in
      const combo = await anon.view<PublicCatalogResponse>("publicCatalog", {
        params: {
          search: "mouse",
          sku_prefix: "ALP",
          categories: [fx.options.electronics.id, fx.options.books.id],
        },
      });
      expect(combo.body.items).toHaveLength(1);
      expect(combo.body.items[0]?.sku).toBe("ALP-MOU-1");

      // publicStores contains & starts_with
      const storeSearch = await anon.view<PublicStoresResponse>("publicStores", {
        params: { name_contains: "beta", slug_prefix: "beta-" },
      });
      expect(storeSearch.body.items).toHaveLength(1);
      expect(storeSearch.body.items[0]?.slug).toBe("beta-books");
    } finally {
      await fx.harness.close();
    }
  });

  it("paginates nullable sort fields with NULLS LAST keyset cursors (asc & desc)", async () => {
    const fx = await setupFixture();
    try {
      const seller1 = fx.harness.asActor({
        id: fx.users.seller1.id,
        role: "seller",
        clientId: "seller_web",
      });

      const specs = [
        { sku: "R-NULL-A", title: "Null Rank A", rank: null },
        { sku: "R-03", title: "Rank 3", rank: 3 },
        { sku: "R-01", title: "Rank 1", rank: 1 },
        { sku: "R-NULL-B", title: "Null Rank B", rank: null },
        { sku: "R-02", title: "Rank 2", rank: 2 },
      ];
      for (const s of specs) {
        const res = await seller1.command("createProduct", {
          store_id: fx.store1Id,
          category_id: fx.options.electronics.id,
          sku: s.sku,
          title: s.title,
          status: "active",
          price_cents: 1000,
          stock_qty: 5,
          featured_rank: s.rank,
        });
        expect(res.status).toBe(200);
      }

      const anon = fx.harness.anonymous();

      // Ascending pagination with limit=2: expects [1, 2], [3, null], [null]
      const ascCollected: Array<{ sku: string; featured_rank: number | null }> = [];
      let cursor: string | undefined;
      for (let i = 0; i < 5; i++) {
        const page = await anon.view<PublicCatalogResponse>("publicCatalog", {
          sort_by: [{ field: "featured_rank", dir: "asc" }],
          limit: 2,
          ...(cursor ? { cursor } : {}),
        });
        expect(page.status).toBe(200);
        for (const row of page.body.items) {
          ascCollected.push({ sku: row.sku, featured_rank: row.featured_rank });
        }
        if (!page.body.page_info.has_more) break;
        cursor = page.body.page_info.next_cursor ?? undefined;
      }
      expect(ascCollected.map((r) => r.featured_rank)).toEqual([1, 2, 3, null, null]);
      expect(new Set(ascCollected.map((r) => r.sku)).size).toBe(5);

      // Descending pagination with limit=2: expects [3, 2], [1, null], [null] (NULLS LAST!)
      const descCollected: Array<{ sku: string; featured_rank: number | null }> = [];
      cursor = undefined;
      for (let i = 0; i < 5; i++) {
        const page = await anon.view<PublicCatalogResponse>("publicCatalog", {
          sort_by: [{ field: "featured_rank", dir: "desc" }],
          limit: 2,
          ...(cursor ? { cursor } : {}),
        });
        expect(page.status).toBe(200);
        for (const row of page.body.items) {
          descCollected.push({ sku: row.sku, featured_rank: row.featured_rank });
        }
        if (!page.body.page_info.has_more) break;
        cursor = page.body.page_info.next_cursor ?? undefined;
      }
      expect(descCollected.map((r) => r.featured_rank)).toEqual([3, 2, 1, null, null]);
      expect(new Set(descCollected.map((r) => r.sku)).size).toBe(5);
    } finally {
      await fx.harness.close();
    }
  });

  it("enforces dynamic choice_sets (unknown/archived rejected on commands, archived resolved on views)", async () => {
    const fx = await setupFixture();
    try {
      const seller1 = fx.harness.asActor({
        id: fx.users.seller1.id,
        role: "seller",
        clientId: "seller_web",
      });
      const mod = fx.harness.asActor({
        id: fx.users.moderator.id,
        role: "moderator",
        clientId: "seller_web",
      });

      // Anonymous cannot mutate options (401 Unauthorized)
      const anonCreateOpt = await fx.harness.anonymous().options.create({
        set_key: "product_category",
        key: "hacked",
        label: "Hacked",
      });
      expect(anonCreateOpt.status).toBe(401);

      // Non-manager seller cannot create product_category options
      const sellerCreateOpt = await seller1.options.create({
        set_key: "product_category",
        key: "unofficial",
        label: "Unofficial",
      });
      expect(sellerCreateOpt.status).toBe(403);

      // Unknown option rejected
      const unknownRes = await seller1.command("createProduct", {
        store_id: fx.store1Id,
        category_id: generateUuidV7(),
        sku: "BAD-OPT-1",
        title: "Unknown Option Item",
        status: "active",
        price_cents: 500,
        stock_qty: 1,
      });
      expect(unknownRes.status).toBe(422);

      // Archived option rejected on create
      const archivedRes = await seller1.command("createProduct", {
        store_id: fx.store1Id,
        category_id: fx.options.archivedCat.id,
        sku: "ARCH-OPT-1",
        title: "Archived Option Item",
        status: "active",
        price_cents: 500,
        stock_qty: 1,
      });
      expect(archivedRes.status).toBe(422);

      // Moderator creates a new category option, seller uses it, moderator archives it
      const newOpt = await mod.options.create<SrvOptionRow & { data?: SrvOptionRow }>({
        set_key: "product_category",
        key: "audio",
        label: "Pro Audio",
      });
      expect(newOpt.status).toBe(201);
      const newOptId = newOpt.body.data?.id ?? newOpt.body.id;

      const created = await seller1.command<CreateProductResponse>("createProduct", {
        store_id: fx.store1Id,
        category_id: newOptId,
        sku: "AUD-01",
        title: "Studio Monitor",
        status: "active",
        price_cents: 29900,
        stock_qty: 4,
      });
      expect(created.status).toBe(200);

      const arch = await mod.options.archive({ id: newOptId });
      expect(arch.status).toBe(200);

      // New product with now-archived option is rejected
      const blockedAfterArchive = await seller1.command("createProduct", {
        store_id: fx.store1Id,
        category_id: newOptId,
        sku: "AUD-02",
        title: "Second Monitor",
        status: "active",
        price_cents: 29900,
        stock_qty: 4,
      });
      expect(blockedAfterArchive.status).toBe(422);

      // Historical view STILL resolves archived option label cleanly
      const viewRes = await fx.harness.anonymous().view<PublicCatalogResponse>("publicCatalog", {
        params: { sku_prefix: "AUD-" },
      });
      expect(viewRes.status).toBe(200);
      expect(viewRes.body.items).toHaveLength(1);
      expect(viewRes.body.items[0]?.category?.label).toBe("Pro Audio");
      expect(viewRes.body.items[0]?.category?.active).toBe(false);
    } finally {
      await fx.harness.close();
    }
  });

  it("returns bounded, sorted, visibility-filtered has_many includes", async () => {
    const fx = await setupFixture();
    try {
      const seller1 = fx.harness.asActor({
        id: fx.users.seller1.id,
        role: "seller",
        clientId: "seller_web",
      });
      const buyer1 = fx.harness.asActor({
        id: fx.users.buyer1.id,
        role: "buyer",
        clientId: "buyer_mobile",
      });

      const prod = await seller1.command<CreateProductResponse>("createProduct", {
        store_id: fx.store1Id,
        category_id: fx.options.electronics.id,
        sku: "REV-PROD",
        title: "Popular Gadget",
        status: "active",
        price_cents: 4900,
        stock_qty: 50,
      });
      expect(prod.status).toBe(200);

      // Post 7 published reviews with varied ratings
      const ratings = [1, 5, 3, 4, 2, 5, 4];
      for (let i = 0; i < ratings.length; i++) {
        const rev = await buyer1.command("postReview", {
          product_id: prod.body.data.id,
          rating: ratings[i]!,
          title: `Review ${i + 1}`,
          body: `Rating ${ratings[i]}`,
        });
        expect(rev.status, JSON.stringify(rev.body)).toBe(200);
      }

      // Insert 1 hidden review with rating 5 (should be hidden from anonymous)
      const now = new Date().toISOString();
      await fx.harness.db.execute(
        'INSERT INTO "review" ("id", "created_at", "updated_at", "version", "created_by_id", "product_id", "author_id", "rating", "title", "body", "status") VALUES (?, ?, ?, 1, ?, ?, ?, 5, ?, ?, ?)',
        [
          generateUuidV7(),
          now,
          now,
          fx.users.buyer2.id,
          prod.body.data.id,
          fx.users.buyer2.id,
          "Hidden Five Star",
          "Should not leak",
          "hidden",
        ],
      );

      const catalog = await fx.harness.anonymous().view<PublicCatalogResponse>("publicCatalog", {
        params: { sku_prefix: "REV-PROD" },
      });
      expect(catalog.status).toBe(200);
      const reviews = catalog.body.items[0]?.reviews ?? [];
      // Bounded to limit: 5
      expect(reviews).toHaveLength(5);
      // Sorted descending by rating
      expect(reviews.map((r) => r.rating)).toEqual([5, 5, 4, 4, 3]);
      // Hidden review excluded by Guarded CTE row visibility
      expect(reviews.some((r) => r.title === "Hidden Five Star")).toBe(false);
    } finally {
      await fx.harness.close();
    }
  });

  it("enforces optimistic locking, AuthZ-before-lock, required idempotency, outbox events, and ports", async () => {
    const fx = await setupFixture();
    try {
      const seller1 = fx.harness.asActor({
        id: fx.users.seller1.id,
        role: "seller",
        clientId: "seller_web",
      });
      const buyer1 = fx.harness.asActor({
        id: fx.users.buyer1.id,
        role: "buyer",
        clientId: "buyer_mobile",
      });
      const buyer2 = fx.harness.asActor({
        id: fx.users.buyer2.id,
        role: "buyer",
        clientId: "buyer_mobile",
      });
      const mod = fx.harness.asActor({
        id: fx.users.moderator.id,
        role: "moderator",
        clientId: "seller_web",
      });
      const support = fx.harness.asActor({
        id: fx.users.support.id,
        role: "support",
        clientId: "support_agent",
      });

      const prod = await seller1.command<CreateProductResponse>("createProduct", {
        store_id: fx.store1Id,
        category_id: fx.options.electronics.id,
        sku: "ORD-ITEM-1",
        title: "Noise Cancelling Headphones",
        status: "active",
        price_cents: 19900,
        stock_qty: 10,
      });
      expect(prod.status).toBe(200);

      // Missing required Idempotency-Key -> 400
      const noKey = await buyer1.command("placeOrder", {
        store_id: fx.store1Id,
        product_id: prod.body.data.id,
        quantity: 2,
        shipping_tier_id: fx.options.expressShipping.id,
        shipping_address: "123 Market St, Suite 4",
      });
      expect(noKey.status).toBe(400);

      // Valid idempotent placeOrder
      const placed = await buyer1.command<PlaceOrderResponse>(
        "placeOrder",
        {
          store_id: fx.store1Id,
          product_id: prod.body.data.id,
          quantity: 2,
          shipping_tier_id: fx.options.expressShipping.id,
          shipping_address: "123 Market St, Suite 4",
        },
        { idempotencyKey: "order-key-001" },
      );
      expect(placed.status, JSON.stringify(placed.body)).toBe(200);
      expect(placed.body.data.total_cents).toBe(39800);
      expect(placed.body.data.version).toBe(1);

      // Replay with same key & payload returns exact response with Idempotent-Replayed header
      const replay = await buyer1.command<PlaceOrderResponse>(
        "placeOrder",
        {
          store_id: fx.store1Id,
          product_id: prod.body.data.id,
          quantity: 2,
          shipping_tier_id: fx.options.expressShipping.id,
          shipping_address: "123 Market St, Suite 4",
        },
        { idempotencyKey: "order-key-001" },
      );
      expect(replay.status).toBe(200);
      expect(replay.body.data.id).toBe(placed.body.data.id);
      expect(replay.headers.get("Idempotent-Replayed")).toBe("true");

      // Reused key with different payload -> 422 IdempotencyKeyReused
      const reused = await buyer1.command(
        "placeOrder",
        {
          store_id: fx.store1Id,
          product_id: prod.body.data.id,
          quantity: 3,
          shipping_tier_id: fx.options.expressShipping.id,
          shipping_address: "123 Market St, Suite 4",
        },
        { idempotencyKey: "order-key-001" },
      );
      expect(reused.status).toBe(422);

      // Seller transitions pending -> confirmed (version 1 -> 2)
      const confirmed = await seller1.command<TransitionOrderStatusResponse>(
        "transitionOrderStatus",
        {
          order_id: placed.body.data.id,
          expected_version: 1,
          new_status: "confirmed",
        },
      );
      expect(confirmed.status).toBe(200);
      expect(confirmed.body.data.status).toBe("confirmed");
      expect(confirmed.body.data.version).toBe(2);

      // Authorized seller with STALE version -> 409 VersionConflict
      const staleAuthorized = await seller1.command("transitionOrderStatus", {
        order_id: placed.body.data.id,
        expected_version: 1,
        new_status: "shipped",
        carrier: "UPS",
        tracking_number: "1Z999AA10123456784",
      });
      expect(staleAuthorized.status).toBe(409);

      // AUTHZ-BEFORE-LOCK: Unauthorized buyer2 with STALE version -> MUST be 403 Forbidden (NOT 409!)
      const staleBuyer2 = await buyer2.command("transitionOrderStatus", {
        order_id: placed.body.data.id,
        expected_version: 1,
        new_status: "cancelled",
      });
      expect(staleBuyer2.status).toBe(403);

      // AUTHZ-BEFORE-LOCK: Forbidden moderator with STALE version -> MUST be 403 Forbidden (NOT 409!)
      const staleModerator = await mod.command("transitionOrderStatus", {
        order_id: placed.body.data.id,
        expected_version: 1,
        new_status: "cancelled",
      });
      expect(staleModerator.status).toBe(403);

      // Seller ships confirmed -> shipped (version 2 -> 3) creating Shipment + calling NotificationPort
      const shipped = await seller1.command<TransitionOrderStatusResponse>(
        "transitionOrderStatus",
        {
          order_id: placed.body.data.id,
          expected_version: 2,
          new_status: "shipped",
          carrier: "UPS",
          tracking_number: "1Z999AA10123456784",
        },
      );
      expect(shipped.status).toBe(200);
      expect(shipped.body.data.status).toBe("shipped");
      expect(shipped.body.data.version).toBe(3);

      // Port invoked for confirm + ship
      expect(fx.sentEmails.length).toBe(2);

      // Buyer opens a dispute
      const dispute = await buyer1.command<OpenDisputeResponse>("openDispute", {
        order_id: placed.body.data.id,
        reason: "Package arrived with damaged seal",
      });
      expect(dispute.status).toBe(200);

      // Support refunds order with support_note (redacted from buyer/seller!)
      const refunded = await support.command("transitionOrderStatus", {
        order_id: placed.body.data.id,
        expected_version: 3,
        new_status: "refunded",
        support_note: "Approved goodwill refund",
      });
      expect(refunded.status).toBe(200);

      // Verify field-level redaction of support_note on orderDetail
      const buyerOrderView = await buyer1.view<OrderDetailResponse>("orderDetail");
      expect(buyerOrderView.body.items).toHaveLength(1);
      expect("support_note" in buyerOrderView.body.items[0]!).toBe(false);
      expect(buyerOrderView.body.items[0]?.shipments).toHaveLength(1);
      expect(buyerOrderView.body.items[0]?.disputes).toHaveLength(1);

      const supportOrderView = await support.view<OrderDetailResponse>("orderDetail");
      expect(supportOrderView.body.items[0]?.support_note).toBe("Approved goodwill refund");

      // Verify domain events in _srv_outbox
      const outbox = await fx.harness.getOutbox();
      const eventNames = outbox.map((e) => e.event_name);
      expect(eventNames).toContain("ProductCreated");
      expect(eventNames).toContain("OrderPlaced");
      expect(eventNames).toContain("OrderStatusChanged");
      expect(eventNames).toContain("DisputeOpened");
    } finally {
      await fx.harness.close();
    }
  });

  it("enforces field-level redaction across owner seller, peer seller, moderator, and admin", async () => {
    const fx = await setupFixture();
    try {
      const seller1 = fx.harness.asActor({
        id: fx.users.seller1.id,
        role: "seller",
        clientId: "seller_web",
      });
      const seller2 = fx.harness.asActor({
        id: fx.users.seller2.id,
        role: "seller",
        clientId: "seller_web",
      });
      const mod = fx.harness.asActor({
        id: fx.users.moderator.id,
        role: "moderator",
        clientId: "seller_web",
      });
      const admin = fx.harness.asActor({
        id: fx.users.admin.id,
        role: "admin",
        clientId: "seller_web",
      });

      const prod = await seller1.command<CreateProductResponse>("createProduct", {
        store_id: fx.store1Id,
        category_id: fx.options.electronics.id,
        sku: "SEC-ITEM-1",
        title: "Secret Cost Widget",
        status: "active",
        price_cents: 10000,
        wholesale_cost_cents: 4200,
        stock_qty: 5,
      });
      expect(prod.status).toBe(200);

      // Moderator adds a moderation_note
      const modRes = await mod.command("moderateProduct", {
        product_id: prod.body.data.id,
        expected_version: 1,
        new_status: "active",
        action: "approve",
        reason: "Verified authenticity",
        moderation_note: "Internal review passed #42",
        internal_evidence: "Receipt hash abc123",
      });
      expect(modRes.status, JSON.stringify(modRes.body)).toBe(200);

      // Owner seller sees wholesale_cost_cents, NOT moderation_note
      const s1View = await seller1.view<SellerProductsResponse>("sellerProducts", {
        params: { sku_prefix: "SEC-ITEM-1" },
      });
      const s1Row = s1View.body.items[0]!;
      expect(s1Row.wholesale_cost_cents).toBe(4200);
      expect("moderation_note" in s1Row).toBe(false);

      // Peer seller sees NEITHER wholesale_cost_cents NOR moderation_note
      const s2View = await seller2.view<SellerProductsResponse>("sellerProducts", {
        params: { sku_prefix: "SEC-ITEM-1" },
      });
      const s2Row = s2View.body.items[0]!;
      expect("wholesale_cost_cents" in s2Row).toBe(false);
      expect("moderation_note" in s2Row).toBe(false);

      // Moderator sees moderation_note, NOT wholesale_cost_cents
      const modView = await mod.view<ModerationQueueResponse>("moderationQueue", {
        params: { title_contains: "Secret Cost" },
      });
      const modRow = modView.body.items[0]!;
      expect(modRow.moderation_note).toBe("Internal review passed #42");
      expect("wholesale_cost_cents" in modRow).toBe(false);
      expect(modRow.moderation_actions?.[0]?.internal_evidence).toBe("Receipt hash abc123");

      // Admin sees BOTH
      const adminView = await admin.view<ModerationQueueResponse>("moderationQueue", {
        params: { title_contains: "Secret Cost" },
      });
      const adminRow = adminView.body.items[0]!;
      expect(adminRow.wholesale_cost_cents).toBe(4200);
      expect(adminRow.moderation_note).toBe("Internal review passed #42");

      // Outbox contains ProductModerated
      const outbox = await fx.harness.getOutbox();
      expect(outbox.some((e) => e.event_name === "ProductModerated")).toBe(true);
    } finally {
      await fx.harness.close();
    }
  });

  it("matches srv.auth-matrix.snap.json via srv test-auth CLI", () => {
    const cliPath = resolve(import.meta.dirname, "../../../packages/srv-cli/dist/bin.js");
    const specPath = resolve(import.meta.dirname, "../dist/srv.json");
    const snapPath = resolve(import.meta.dirname, "../srv.auth-matrix.snap.json");
    const output = execFileSync(
      process.execPath,
      [cliPath, "test-auth", specPath, "--snapshot", snapPath],
      {
        encoding: "utf8",
      },
    );
    expect(output).toContain("0 failure(s)");
    expect(output).toContain("Snapshot matched");
  });
});
