import {
  allow,
  command,
  defineService,
  e,
  entity,
  enumType,
  event,
  f,
  forbid,
  port,
  rel,
  view,
} from "@srv/spec";

// Static Enums
const StoreStatus = enumType("StoreStatus", ["active", "suspended", "closed"]);
const ListingStatus = enumType("ListingStatus", [
  "draft",
  "active",
  "paused",
  "flagged",
  "archived",
]);
const OrderStatus = enumType("OrderStatus", [
  "pending",
  "confirmed",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
]);
const InquiryStatus = enumType("InquiryStatus", ["open", "triaged", "resolved", "closed"]);
const ReviewStatus = enumType("ReviewStatus", ["published", "hidden", "flagged"]);

// Entities (10 custom entities + built-in User)
const Store = entity("Store", {
  fields: {
    owner_id: f.ref("User").onDelete("restrict"),
    slug: f.string().length(2, 80).unique(),
    name: f.string().length(2, 120),
    description: f.string().length(0, 1000).nullable(),
    status: f.ref(StoreStatus).default("active"),
    internal_rating_note: f.string().length(0, 500).nullable(),
  },
  relations: {
    products: rel.hasMany("Product", "store_id"),
    orders: rel.hasMany("Order", "store_id"),
    payouts: rel.hasMany("SellerPayout", "store_id"),
  },
  visibility: {
    row: {
      permit: [
        allow.where(e.eq(e.var("row.status"), e.lit("active"))),
        allow.owner("owner_id"),
        allow.role("moderator", "support", "admin"),
      ],
      forbid: [],
    },
    fields: {
      internal_rating_note: {
        permit: [allow.role("moderator", "support", "admin")],
        forbid: [],
      },
    },
  },
});

const Product = entity("Product", {
  fields: {
    store_id: f.ref("Store").onDelete("cascade"),
    seller_id: f.ref("User").onDelete("restrict"),
    category_id: f.choice("product_category", {
      managed_by_roles: ["admin", "moderator"],
    }),
    sku: f.string().length(2, 64).unique(),
    title: f.string().length(2, 200),
    description: f.string().length(0, 2000).nullable(),
    status: f.ref(ListingStatus).default("draft"),
    price_cents: f.int().min(0),
    wholesale_cost_cents: f.int().min(0).nullable(),
    stock_qty: f.int().min(0).default(0),
    featured_rank: f.int().min(0).nullable(),
    moderation_note: f.string().length(0, 1000).nullable(),
  },
  invariants: {
    price_non_negative: e.gte(e.var("row.price_cents"), e.lit(0)),
    stock_non_negative: e.gte(e.var("row.stock_qty"), e.lit(0)),
  },
  relations: {
    reviews: rel.hasMany("Review", "product_id"),
    order_items: rel.hasMany("OrderItem", "product_id"),
    moderation_actions: rel.hasMany("ModerationAction", "product_id"),
  },
  visibility: {
    row: {
      permit: [
        allow.where(e.eq(e.var("row.status"), e.lit("active"))),
        allow.owner("seller_id"),
        allow.role("moderator", "support", "admin"),
      ],
      forbid: [],
    },
    fields: {
      wholesale_cost_cents: {
        permit: [allow.owner("seller_id"), allow.role("admin")],
        forbid: [],
      },
      moderation_note: {
        permit: [allow.role("moderator", "support", "admin")],
        forbid: [],
      },
    },
  },
});

const Review = entity("Review", {
  fields: {
    product_id: f.ref("Product").onDelete("cascade"),
    author_id: f.ref("User").onDelete("restrict"),
    rating: f.int().min(1).max(5),
    title: f.string().length(1, 160),
    body: f.string().length(0, 2000).nullable(),
    status: f.ref(ReviewStatus).default("published"),
    moderation_flag_reason: f.string().length(0, 500).nullable(),
  },
  invariants: {
    rating_bounds: e.and(
      e.gte(e.var("row.rating"), e.lit(1)),
      e.lte(e.var("row.rating"), e.lit(5)),
    ),
  },
  visibility: {
    row: {
      permit: [
        allow.where(e.eq(e.var("row.status"), e.lit("published"))),
        allow.owner("author_id"),
        allow.role("moderator", "support", "admin"),
      ],
      forbid: [],
    },
    fields: {
      moderation_flag_reason: {
        permit: [allow.role("moderator", "support", "admin")],
        forbid: [],
      },
    },
  },
});

const Order = entity("Order", {
  fields: {
    buyer_id: f.ref("User").onDelete("restrict"),
    store_id: f.ref("Store").onDelete("restrict"),
    seller_id: f.ref("User").onDelete("restrict"),
    shipping_tier_id: f.choice("shipping_tier", {
      managed_by_roles: ["admin", "support"],
    }),
    order_number: f.string().length(3, 64).unique(),
    status: f.ref(OrderStatus).default("pending"),
    total_cents: f.int().min(0),
    currency: f.string().length(3, 3).default("USD"),
    shipping_address: f.string().length(5, 500),
    shipped_at: f.timestamp().nullable(),
    support_note: f.string().length(0, 1000).nullable(),
  },
  invariants: {
    total_non_negative: e.gte(e.var("row.total_cents"), e.lit(0)),
  },
  relations: {
    items: rel.hasMany("OrderItem", "order_id"),
    shipments: rel.hasMany("Shipment", "order_id"),
    disputes: rel.hasMany("Dispute", "order_id"),
  },
  visibility: {
    row: {
      permit: [
        allow.owner("buyer_id"),
        allow.owner("seller_id"),
        allow.role("support", "moderator", "admin"),
      ],
      forbid: [],
    },
    fields: {
      support_note: {
        permit: [allow.role("support", "admin")],
        forbid: [],
      },
    },
  },
});

const OrderItem = entity("OrderItem", {
  fields: {
    order_id: f.ref("Order").onDelete("cascade"),
    product_id: f.ref("Product").onDelete("restrict"),
    quantity: f.int().min(1),
    unit_price_cents: f.int().min(0),
    line_total_cents: f.int().min(0),
  },
  invariants: {
    quantity_positive: e.gte(e.var("row.quantity"), e.lit(1)),
    unit_price_non_negative: e.gte(e.var("row.unit_price_cents"), e.lit(0)),
    line_total_non_negative: e.gte(e.var("row.line_total_cents"), e.lit(0)),
  },
  visibility: {
    row: {
      permit: [
        allow.where(
          e.exists("order", "o", (o) =>
            e.or(e.eq(o.buyer_id!, e.var("actor.id")), e.eq(o.seller_id!, e.var("actor.id"))),
          ),
        ),
        allow.role("support", "moderator", "admin"),
      ],
      forbid: [],
    },
  },
});

const Shipment = entity("Shipment", {
  fields: {
    order_id: f.ref("Order").onDelete("cascade"),
    shipping_tier_id: f.choice("shipping_tier", {
      managed_by_roles: ["admin", "support"],
    }),
    carrier: f.string().length(1, 80),
    tracking_number: f.string().length(3, 100).unique(),
    dispatched_at: f.timestamp().nullable(),
    delivered_at: f.timestamp().nullable(),
  },
  visibility: {
    row: {
      permit: [
        allow.where(
          e.exists("order", "o", (o) =>
            e.or(e.eq(o.buyer_id!, e.var("actor.id")), e.eq(o.seller_id!, e.var("actor.id"))),
          ),
        ),
        allow.role("support", "admin"),
      ],
      forbid: [],
    },
  },
});

const Dispute = entity("Dispute", {
  fields: {
    order_id: f.ref("Order").onDelete("cascade"),
    opened_by_id: f.ref("User").onDelete("restrict"),
    reason: f.string().length(5, 1000),
    status: f.ref(InquiryStatus).default("open"),
    internal_triage_note: f.string().length(0, 1000).nullable(),
  },
  visibility: {
    row: {
      permit: [
        allow.owner("opened_by_id"),
        allow.where(
          e.exists("order", "o", (o) =>
            e.or(e.eq(o.buyer_id!, e.var("actor.id")), e.eq(o.seller_id!, e.var("actor.id"))),
          ),
        ),
        allow.role("support", "moderator", "admin"),
      ],
      forbid: [],
    },
    fields: {
      internal_triage_note: {
        permit: [allow.role("support", "moderator", "admin")],
        forbid: [],
      },
    },
  },
});

const PublicInquiry = entity("PublicInquiry", {
  track_creator: false,
  fields: {
    product_id: f.ref("Product").onDelete("set_null").nullable(),
    contact_email: f.email(),
    contact_name: f.string().length(1, 120),
    subject: f.string().length(3, 200),
    message: f.string().length(5, 2000),
    status: f.ref(InquiryStatus).default("open"),
    internal_note: f.string().length(0, 1000).nullable(),
  },
  visibility: {
    row: {
      permit: [allow.role("support", "moderator", "admin")],
      forbid: [],
    },
    fields: {
      internal_note: {
        permit: [allow.role("support", "admin")],
        forbid: [],
      },
    },
  },
});

const ModerationAction = entity("ModerationAction", {
  fields: {
    product_id: f.ref("Product").onDelete("cascade"),
    moderator_id: f.ref("User").onDelete("restrict"),
    action: f.string().length(2, 40),
    reason: f.string().length(3, 1000),
    internal_evidence: f.string().length(0, 2000).nullable(),
  },
  visibility: {
    row: {
      permit: [allow.role("moderator", "admin")],
      forbid: [],
    },
    fields: {
      internal_evidence: {
        permit: [allow.role("moderator", "admin")],
        forbid: [],
      },
    },
  },
});

const SellerPayout = entity("SellerPayout", {
  fields: {
    store_id: f.ref("Store").onDelete("restrict"),
    seller_id: f.ref("User").onDelete("restrict"),
    amount_cents: f.int().min(0),
    currency: f.string().length(3, 3).default("USD"),
    reference_code: f.string().length(3, 64).unique(),
    paid_at: f.timestamp().nullable(),
  },
  invariants: {
    amount_non_negative: e.gte(e.var("row.amount_cents"), e.lit(0)),
  },
  visibility: {
    row: {
      permit: [allow.owner("seller_id"), allow.role("admin")],
      forbid: [],
    },
  },
});

export const service = defineService({
  service: {
    id: "marketplace-hub",
    name: "Marketplace Hub",
    version: "1.0.0",
  },
  auth: {
    roles: ["buyer", "seller", "moderator", "support", "admin"],
    default_role: "buyer",
  },
  clients: {
    storefront_public: {
      label: "Public Storefront",
      auth: "none",
      actor_kind: "anonymous",
      default_exposed: false,
    },
    buyer_mobile: {
      label: "Buyer Mobile App",
      auth: "bearer",
      actor_kind: "user",
      default_exposed: true,
    },
    seller_web: {
      label: "Seller Web Portal",
      auth: "session",
      actor_kind: "user",
      default_exposed: true,
    },
    support_agent: {
      label: "Support AI Agent",
      auth: "api_key",
      actor_kind: "agent",
      default_exposed: false,
    },
  },
  types: [StoreStatus, ListingStatus, OrderStatus, InquiryStatus, ReviewStatus],
  entities: [
    Store,
    Product,
    Review,
    Order,
    OrderItem,
    Shipment,
    Dispute,
    PublicInquiry,
    ModerationAction,
    SellerPayout,
  ],

  views: [
    view("publicCatalog", {
      from: "Product",
      clients: ["storefront_public", "buyer_mobile", "seller_web", "support_agent"],
      access: allow.public(),
      row_scope: allow.where(e.eq(e.var("row.status"), e.lit("active"))),
      fields: [
        "id",
        "store_id",
        "seller_id",
        "category_id",
        "sku",
        "title",
        "description",
        "status",
        "price_cents",
        "wholesale_cost_cents",
        "stock_qty",
        "featured_rank",
        "moderation_note",
        "created_at",
      ],
      params: {
        search: f.string().optional(),
        sku_prefix: f.string().optional(),
        categories: f.array(f.string()).optional(),
      },
      where: [
        { field: "title", op: "contains", param: "search", optional: true },
        { field: "sku", op: "starts_with", param: "sku_prefix", optional: true },
        { field: "category_id", op: "in", param: "categories", optional: true },
      ],
      include: {
        store: { fields: ["id", "slug", "name", "status", "internal_rating_note"] },
        category: { fields: ["key", "label", "active"] },
        reviews: {
          fields: ["id", "rating", "title", "body", "status", "created_at"],
          sort_by: [{ field: "rating", dir: "desc" }],
          limit: 5,
        },
      },
      sort_by: ["featured_rank", "price_cents", "title", "created_at"],
    }),

    view("publicStores", {
      from: "Store",
      clients: ["storefront_public", "buyer_mobile", "seller_web"],
      access: allow.public(),
      row_scope: allow.where(e.eq(e.var("row.status"), e.lit("active"))),
      fields: [
        "id",
        "owner_id",
        "slug",
        "name",
        "description",
        "status",
        "internal_rating_note",
        "created_at",
      ],
      params: {
        name_contains: f.string().optional(),
        slug_prefix: f.string().optional(),
      },
      where: [
        { field: "name", op: "contains", param: "name_contains", optional: true },
        { field: "slug", op: "starts_with", param: "slug_prefix", optional: true },
      ],
      include: {
        products: {
          fields: ["id", "sku", "title", "price_cents", "featured_rank", "status"],
          sort_by: [{ field: "featured_rank", dir: "asc" }],
          limit: 10,
        },
      },
      sort_by: ["name", "created_at"],
    }),

    view("sellerProducts", {
      from: "Product",
      clients: ["seller_web", "support_agent"],
      access: allow.role("seller", "moderator", "support", "admin"),
      fields: [
        "id",
        "store_id",
        "seller_id",
        "category_id",
        "sku",
        "title",
        "description",
        "status",
        "price_cents",
        "wholesale_cost_cents",
        "stock_qty",
        "featured_rank",
        "moderation_note",
        "version",
        "created_at",
      ],
      params: {
        title_contains: f.string().optional(),
        sku_prefix: f.string().optional(),
        statuses: f.array(f.ref(ListingStatus)).optional(),
      },
      where: [
        { field: "title", op: "contains", param: "title_contains", optional: true },
        { field: "sku", op: "starts_with", param: "sku_prefix", optional: true },
        { field: "status", op: "in", param: "statuses", optional: true },
      ],
      include: {
        store: { fields: ["id", "slug", "name", "status"] },
        category: { fields: ["key", "label", "active"] },
        reviews: {
          fields: ["id", "rating", "title", "status", "created_at"],
          sort_by: [{ field: "created_at", dir: "desc" }],
          limit: 10,
        },
      },
      sort_by: ["featured_rank", "price_cents", "stock_qty", "created_at"],
    }),

    view("orderDetail", {
      from: "Order",
      clients: ["buyer_mobile", "seller_web", "support_agent"],
      access: allow.authenticated(),
      fields: [
        "id",
        "buyer_id",
        "store_id",
        "seller_id",
        "shipping_tier_id",
        "order_number",
        "status",
        "total_cents",
        "currency",
        "shipping_address",
        "shipped_at",
        "support_note",
        "version",
        "created_at",
      ],
      params: {
        statuses: f.array(f.ref(OrderStatus)).optional(),
        order_number_prefix: f.string().optional(),
      },
      where: [
        { field: "status", op: "in", param: "statuses", optional: true },
        { field: "order_number", op: "starts_with", param: "order_number_prefix", optional: true },
      ],
      include: {
        store: { fields: ["id", "slug", "name"] },
        shipping_tier: { fields: ["key", "label", "active"] },
        items: {
          fields: ["id", "product_id", "quantity", "unit_price_cents", "line_total_cents"],
          sort_by: [{ field: "line_total_cents", dir: "desc" }],
          limit: 20,
        },
        shipments: {
          fields: [
            "id",
            "carrier",
            "tracking_number",
            "dispatched_at",
            "delivered_at",
            "created_at",
          ],
          sort_by: [{ field: "created_at", dir: "desc" }],
          limit: 10,
        },
        disputes: {
          fields: ["id", "opened_by_id", "reason", "status", "internal_triage_note", "created_at"],
          sort_by: [{ field: "created_at", dir: "desc" }],
          limit: 10,
        },
      },
      sort_by: ["shipped_at", "total_cents", "created_at"],
    }),

    view("buyerOrders", {
      from: "Order",
      clients: ["buyer_mobile"],
      access: allow.role("buyer", "admin"),
      row_scope: allow.where(e.eq(e.var("row.buyer_id"), e.var("actor.id"))),
      fields: [
        "id",
        "buyer_id",
        "store_id",
        "shipping_tier_id",
        "order_number",
        "status",
        "total_cents",
        "currency",
        "shipping_address",
        "shipped_at",
        "support_note",
        "version",
        "created_at",
      ],
      include: {
        store: { fields: ["id", "slug", "name"] },
        shipping_tier: { fields: ["key", "label", "active"] },
        items: {
          fields: [
            "id",
            "product_id",
            "quantity",
            "unit_price_cents",
            "line_total_cents",
            "created_at",
          ],
          sort_by: [{ field: "created_at", dir: "asc" }],
          limit: 20,
        },
      },
      sort_by: ["shipped_at", "total_cents", "created_at"],
    }),

    view("publicInquiries", {
      from: "PublicInquiry",
      clients: ["seller_web", "support_agent"],
      access: allow.role("support", "moderator", "admin"),
      fields: [
        "id",
        "product_id",
        "contact_email",
        "contact_name",
        "subject",
        "message",
        "status",
        "internal_note",
        "version",
        "created_at",
      ],
      params: {
        subject_contains: f.string().optional(),
        statuses: f.array(f.ref(InquiryStatus)).optional(),
      },
      where: [
        { field: "subject", op: "contains", param: "subject_contains", optional: true },
        { field: "status", op: "in", param: "statuses", optional: true },
      ],
      sort_by: ["created_at", "status"],
    }),

    view("moderationQueue", {
      from: "Product",
      clients: ["seller_web", "support_agent"],
      access: allow.role("moderator", "admin"),
      fields: [
        "id",
        "store_id",
        "seller_id",
        "category_id",
        "sku",
        "title",
        "status",
        "price_cents",
        "wholesale_cost_cents",
        "featured_rank",
        "moderation_note",
        "version",
        "created_at",
      ],
      params: {
        statuses: f.array(f.ref(ListingStatus)).optional(),
        title_contains: f.string().optional(),
      },
      where: [
        { field: "status", op: "in", param: "statuses", optional: true },
        { field: "title", op: "contains", param: "title_contains", optional: true },
      ],
      include: {
        store: { fields: ["id", "slug", "name"] },
        category: { fields: ["key", "label", "active"] },
        moderation_actions: {
          fields: ["id", "moderator_id", "action", "reason", "internal_evidence", "created_at"],
          sort_by: [{ field: "created_at", dir: "desc" }],
          limit: 10,
        },
      },
      sort_by: ["featured_rank", "created_at"],
    }),
  ],

  commands: [
    command("submitPublicInquiry", {
      clients: ["storefront_public", "buyer_mobile", "seller_web"],
      access: allow.public(),
      idempotency: "optional",
      reads: ["Product"],
      writes: ["PublicInquiry"],
      emits: ["InquirySubmitted"],
      errors: { ProductNotFound: 404 },
      input: {
        product_id: f.ref("Product").nullable().optional(),
        contact_email: f.email(),
        contact_name: f.string().length(1, 120),
        subject: f.string().length(3, 200),
        message: f.string().length(5, 2000),
      },
      output: {
        id: f.uuid(),
        status: f.ref(InquiryStatus),
      },
    }),

    command("createProduct", {
      clients: ["seller_web"],
      access: allow.role("seller", "admin"),
      idempotency: "optional",
      reads: ["Store"],
      writes: ["Product"],
      emits: ["ProductCreated"],
      errors: {
        StoreNotFound: 404,
        NotStoreOwner: 403,
      },
      input: {
        store_id: f.ref("Store"),
        category_id: f.choice("product_category", {
          managed_by_roles: ["admin", "moderator"],
        }),
        sku: f.string().length(2, 64),
        title: f.string().length(2, 200),
        description: f.string().length(0, 2000).nullable().optional(),
        status: f.ref(ListingStatus).default("draft"),
        price_cents: f.int().min(0),
        wholesale_cost_cents: f.int().min(0).nullable().optional(),
        stock_qty: f.int().min(0).default(0),
        featured_rank: f.int().min(0).nullable().optional(),
      },
      output: {
        id: f.uuid(),
        sku: f.string(),
        status: f.ref(ListingStatus),
      },
    }),

    command("placeOrder", {
      clients: ["buyer_mobile", "seller_web"],
      access: allow.role("buyer", "seller", "admin"),
      idempotency: "required",
      reads: ["Product", "Store"],
      writes: ["Order", "OrderItem", "Product"],
      emits: ["OrderPlaced"],
      errors: {
        StoreNotFound: 404,
        ProductNotFound: 404,
        ProductUnavailable: 409,
        InsufficientStock: 409,
      },
      input: {
        store_id: f.ref("Store"),
        product_id: f.ref("Product"),
        quantity: f.int().min(1),
        shipping_tier_id: f.choice("shipping_tier", {
          managed_by_roles: ["admin", "support"],
        }),
        shipping_address: f.string().length(5, 500),
      },
      output: {
        id: f.uuid(),
        order_number: f.string(),
        status: f.ref(OrderStatus),
        total_cents: f.int(),
        version: f.int(),
      },
    }),

    command("transitionOrderStatus", {
      clients: ["buyer_mobile", "seller_web", "support_agent"],
      target: {
        name: "order",
        entity: "Order",
        by: "order_id",
        lock: "for_update",
        optimistic_lock_param: "expected_version",
        not_found_error: "OrderNotFound",
        conflict_error: "VersionConflict",
      },
      access: {
        permit: [
          allow.where(e.eq(e.var("target.seller_id"), e.var("actor.id"))),
          allow.where(e.eq(e.var("target.buyer_id"), e.var("actor.id"))),
          allow.role("support", "admin"),
        ],
        forbid: [forbid.role("moderator")],
      },
      idempotency: "optional",
      writes: ["Order", "Shipment"],
      emits: ["OrderStatusChanged"],
      uses_ports: ["NotificationPort"],
      errors: {
        OrderNotFound: 404,
        VersionConflict: 409,
        InvalidStatusTransition: 422,
        ShipmentDetailsRequired: 422,
      },
      input: {
        order_id: f.uuid(),
        expected_version: f.int().min(1),
        new_status: f.ref(OrderStatus),
        carrier: f.string().length(0, 80).nullable().optional(),
        tracking_number: f.string().length(0, 100).nullable().optional(),
        support_note: f.string().length(0, 1000).nullable().optional(),
      },
      output: {
        id: f.uuid(),
        status: f.ref(OrderStatus),
        version: f.int(),
      },
    }),

    command("moderateProduct", {
      clients: ["seller_web", "support_agent"],
      target: {
        name: "product",
        entity: "Product",
        by: "product_id",
        lock: "for_update",
        optimistic_lock_param: "expected_version",
        not_found_error: "ProductNotFound",
        conflict_error: "VersionConflict",
      },
      access: allow.role("moderator", "admin"),
      idempotency: "optional",
      writes: ["Product", "ModerationAction"],
      emits: ["ProductModerated"],
      errors: {
        ProductNotFound: 404,
        VersionConflict: 409,
      },
      input: {
        product_id: f.uuid(),
        expected_version: f.int().min(1),
        new_status: f.ref(ListingStatus),
        action: f.string().length(2, 40),
        reason: f.string().length(3, 1000),
        moderation_note: f.string().length(0, 1000).nullable().optional(),
        internal_evidence: f.string().length(0, 2000).nullable().optional(),
      },
      output: {
        id: f.uuid(),
        status: f.ref(ListingStatus),
        version: f.int(),
      },
    }),

    command("postReview", {
      clients: ["buyer_mobile", "seller_web"],
      access: allow.role("buyer", "seller", "admin"),
      idempotency: "optional",
      reads: ["Product"],
      writes: ["Review"],
      emits: ["ReviewPosted"],
      errors: {
        ProductNotFound: 404,
      },
      input: {
        product_id: f.ref("Product"),
        rating: f.int().min(1).max(5),
        title: f.string().length(1, 160),
        body: f.string().length(0, 2000).nullable().optional(),
      },
      output: {
        id: f.uuid(),
        status: f.ref(ReviewStatus),
      },
    }),

    command("triageInquiry", {
      clients: ["seller_web", "support_agent"],
      target: {
        name: "inquiry",
        entity: "PublicInquiry",
        by: "inquiry_id",
        lock: "for_update",
        optimistic_lock_param: "expected_version",
        not_found_error: "InquiryNotFound",
        conflict_error: "VersionConflict",
      },
      access: allow.role("support", "admin"),
      idempotency: "optional",
      writes: ["PublicInquiry"],
      emits: ["InquiryTriaged"],
      errors: {
        InquiryNotFound: 404,
        VersionConflict: 409,
      },
      input: {
        inquiry_id: f.uuid(),
        expected_version: f.int().min(1),
        new_status: f.ref(InquiryStatus),
        internal_note: f.string().length(0, 1000).nullable().optional(),
      },
      output: {
        id: f.uuid(),
        status: f.ref(InquiryStatus),
        version: f.int(),
      },
    }),

    command("openDispute", {
      clients: ["buyer_mobile", "support_agent"],
      access: allow.role("buyer", "support", "admin"),
      idempotency: "optional",
      reads: ["Order"],
      writes: ["Dispute"],
      emits: ["DisputeOpened"],
      errors: {
        OrderNotFound: 404,
        NotOrderParticipant: 403,
      },
      input: {
        order_id: f.ref("Order"),
        reason: f.string().length(5, 1000),
      },
      output: {
        id: f.uuid(),
        status: f.ref(InquiryStatus),
      },
    }),
  ],

  events: [
    event("InquirySubmitted", {
      payload: {
        inquiry_id: f.uuid(),
        product_id: f.uuid().nullable(),
        subject: f.string(),
      },
    }),
    event("ProductCreated", {
      payload: {
        product_id: f.uuid(),
        store_id: f.uuid(),
        sku: f.string(),
        category_id: f.string(),
      },
    }),
    event("OrderPlaced", {
      payload: {
        order_id: f.uuid(),
        order_number: f.string(),
        buyer_id: f.uuid(),
        store_id: f.uuid(),
        total_cents: f.int(),
      },
    }),
    event("OrderStatusChanged", {
      payload: {
        order_id: f.uuid(),
        old_status: f.ref(OrderStatus),
        new_status: f.ref(OrderStatus),
        actor_id: f.uuid(),
      },
    }),
    event("ProductModerated", {
      payload: {
        product_id: f.uuid(),
        moderator_id: f.uuid(),
        action: f.string(),
        new_status: f.ref(ListingStatus),
      },
    }),
    event("ReviewPosted", {
      payload: {
        review_id: f.uuid(),
        product_id: f.uuid(),
        rating: f.int(),
      },
    }),
    event("InquiryTriaged", {
      payload: {
        inquiry_id: f.uuid(),
        new_status: f.ref(InquiryStatus),
      },
    }),
    event("DisputeOpened", {
      payload: {
        dispute_id: f.uuid(),
        order_id: f.uuid(),
      },
    }),
  ],

  ports: [
    port("NotificationPort", {
      methods: {
        sendEmail: {
          input: {
            to: f.string(),
            subject: f.string(),
            body: f.string(),
          },
          output: {
            accepted: f.bool(),
          },
        },
      },
    }),
  ],
});

export default service;
