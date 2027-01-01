import {
  allow,
  choiceSet,
  command,
  defineService,
  e,
  entity,
  enumType,
  event,
  f,
  forbid,
  hasMany,
  port,
  view,
  write,
} from "vard-spec";

// A public lending library: branches, books with copies, members, loans, reservations and fines.

const CopyStatus = enumType("CopyStatus", ["available", "on_loan", "withdrawn"]);
const LoanStatus = enumType("LoanStatus", ["active", "returned", "lost"]);
const ReservationStatus = enumType("ReservationStatus", ["waiting", "fulfilled", "cancelled"]);
const FineStatus = enumType("FineStatus", ["unpaid", "paid", "waived"]);

const genre = choiceSet("genre", {
  description: "The genres of the catalogue.",
  clients: ["web", "catalogue", "kiosk"],
  managed_by_roles: ["librarian", "admin"],
});

const staff = allow.role("librarian", "admin");
const kiosk = allow.actorKind("service");

// A member's own rows, seen from a row that has `member_id`.
const ownMember = (path: string) =>
  allow.where(e.exists(path, "m", (m) => e.eq(m.user_id, "actor.id")));

const User = entity("User", {
  track_creator: false,
  fields: {
    name: f.string().length(1, 120),
    email: f.email().unique(),
  },
  visibility: {
    row: allow.authenticated(),
    open: ["name"],
    fields: { email: allow.any(allow.self(), staff) },
  },
});

const Branch = entity("Branch", {
  description: "A place where copies stand and loans are made.",
  fields: {
    name: f.string().length(1, 80).unique(),
    address: f.string().maxLength(200),
    daily_fine: f
      .decimal(2)
      .min("0")
      .default("0.50")
      .describe("The fine for each day a loan is late."),
    loan_days: f.int().min(1).max(90).default(21),
  },
  visibility: { row: allow.public(), open: ["name", "address", "daily_fine", "loan_days"] },
});

const Book = entity("Book", {
  fields: {
    isbn: f.string().pattern("[0-9]{13}").unique(),
    title: f.string().length(1, 200),
    author: f.string().length(1, 120),
    genre_id: f.choice(genre),
    published_on: f.date().nullable(),
    summary: f.string().maxLength(2000).nullable(),
    cover: f.file({ accept: ["image/png", "image/jpeg"], max_bytes: 200_000 }).nullable(),
  },
  relations: {
    copies: hasMany("Copy", "book_id"),
    reservations: hasMany("Reservation", "book_id"),
  },
  indexes: [{ fields: ["author", "title"] }],
  visibility: {
    row: allow.public(),
    open: ["isbn", "title", "author", "genre_id", "published_on", "summary", "cover", "created_at"],
  },
});

const Copy = entity("Copy", {
  fields: {
    book_id: f.ref(Book).onDelete("cascade"),
    branch_id: f.ref(Branch),
    barcode: f.string().length(4, 20).unique(),
    status: f.enum(CopyStatus).default("available"),
    shelf_note: f.string().maxLength(200).nullable(),
  },
  visibility: {
    row: allow.public(),
    open: ["book_id", "branch_id", "barcode", "status", "version"],
    fields: { shelf_note: staff },
  },
});

const Member = entity("Member", {
  fields: {
    user_id: f.ref(User).unique(),
    card_number: f.string().pattern("M[0-9]{6}").unique(),
    joined_on: f.date(),
    max_loans: f.int().min(0).max(50).default(3),
    blocked: f.bool().default(false),
    staff_notes: f.string().maxLength(1000).nullable(),
  },
  relations: { loans: hasMany("Loan", "member_id"), fines: hasMany("Fine", "member_id") },
  visibility: {
    row: allow.any(allow.owner("user_id"), staff, kiosk),
    open: ["user_id", "card_number", "joined_on", "max_loans", "blocked", "version"],
    fields: { staff_notes: staff },
  },
});

const Loan = entity("Loan", {
  fields: {
    copy_id: f.ref(Copy),
    member_id: f.ref(Member),
    status: f.enum(LoanStatus).default("active"),
    loaned_at: f.timestamp(),
    due_on: f.date(),
    returned_at: f.timestamp().nullable(),
    renewals: f.int().min(0).max(2).default(0),
  },
  indexes: [{ fields: ["member_id", "status"] }],
  invariants: {
    returned_has_time: e.or(e.neq("row.status", "returned"), e.notNull("row.returned_at")),
    active_has_no_time: e.or(e.neq("row.status", "active"), e.isNull("row.returned_at")),
  },
  visibility: {
    row: allow.any(staff, kiosk, ownMember("row.member")),
    open: [
      "copy_id",
      "member_id",
      "status",
      "loaned_at",
      "due_on",
      "returned_at",
      "renewals",
      "version",
    ],
  },
});

const Reservation = entity("Reservation", {
  fields: {
    book_id: f.ref(Book).onDelete("cascade"),
    member_id: f.ref(Member),
    branch_id: f.ref(Branch),
    status: f.enum(ReservationStatus).default("waiting"),
    reserved_at: f.timestamp(),
  },
  visibility: {
    row: allow.any(staff, ownMember("row.member")),
    open: ["book_id", "member_id", "branch_id", "status", "reserved_at"],
  },
});

const Fine = entity("Fine", {
  fields: {
    loan_id: f.ref(Loan),
    member_id: f.ref(Member),
    amount: f.decimal(2).min("0.01"),
    paid: f.decimal(2).min("0").default("0.00"),
    status: f.enum(FineStatus).default("unpaid"),
    reason: f.string().maxLength(200),
    settled_at: f.timestamp().nullable(),
  },
  invariants: { not_overpaid: e.lte("row.paid", "row.amount") },
  visibility: {
    row: allow.any(staff, ownMember("row.member")),
    open: [
      "loan_id",
      "member_id",
      "amount",
      "paid",
      "status",
      "reason",
      "settled_at",
      "version",
      "created_at",
    ],
  },
});

const BookReturned = event("BookReturned", {
  payload: { loan_id: f.uuid(), late_days: f.int(), fine: f.decimal(2).nullable() },
});
const FineSettled = event("FineSettled", {
  payload: { fine_id: f.uuid(), status: f.enum(FineStatus) },
});

const Notifier = port("Notifier", {
  description: "Sends a message to a member.",
  methods: {
    sendNotice: { input: { to: f.email(), text: f.string() }, output: { delivered: f.bool() } },
  },
});

const everyone = ["web", "catalogue", "kiosk"];

export default defineService({
  service: {
    id: "library",
    name: "Library",
    version: "1.0.0",
    description: "A public lending library.",
  },
  clients: {
    web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
    catalogue: { label: "Public catalogue", auth: "none", actor_kind: "anonymous" },
    kiosk: { label: "Self-service kiosk", auth: "api_key", actor_kind: "service" },
  },
  roles: ["member", "librarian", "admin"],
  types: [CopyStatus, LoanStatus, ReservationStatus, FineStatus],
  choice_sets: [genre],
  entities: [User, Branch, Book, Copy, Member, Loan, Reservation, Fine],
  events: [BookReturned, FineSettled],
  ports: [Notifier],
  views: [
    view("user.list", {
      from: User,
      params: { email: f.email().optional() },
      where: e.given("param.email", e.eq("row.email", "param.email")),
      fields: ["id", "name", "email"],
      sort_by: ["name", "email"],
    }),
    view("branch.list", {
      from: Branch,
      clients: everyone,
      fields: ["id", "name", "address", "daily_fine", "loan_days"],
      sort_by: ["name"],
    }),
    view("book.catalogue", {
      description: "The catalogue, for everyone.",
      from: Book,
      clients: everyone,
      params: {
        q: f.string().maxLength(100).optional(),
        author: f.string().optional(),
        genre_id: f.choice(genre).optional(),
        genre_ids: f.choice(genre).array().optional(),
        published_after: f.date().optional(),
      },
      where: [
        e.given("param.q", e.contains("row.title", "param.q")),
        e.given("param.author", e.startsWith("row.author", "param.author")),
        e.given("param.genre_id", e.eq("row.genre_id", "param.genre_id")),
        e.given("param.genre_ids", e.in("row.genre_id", "param.genre_ids")),
        e.given("param.published_after", e.gt("row.published_on", "param.published_after")),
      ],
      fields: ["id", "isbn", "title", "author", "genre_id", "published_on", "cover"],
      include: {
        genre: { fields: ["label", "color"] },
        copies: {
          fields: ["barcode", "status"],
          where: e.neq("row.status", "withdrawn"),
          sort_by: [{ field: "barcode", dir: "asc" }],
          limit: 10,
          include: { branch: { fields: ["name"] } },
        },
      },
      sort_by: ["title", "author", "published_on", "created_at"],
      count: true,
      default_limit: 5,
      max_limit: 50,
    }),
    view("book.get", {
      from: Book,
      clients: everyone,
      params: { book_id: f.ref(Book) },
      where: e.eq("row.id", "param.book_id"),
      fields: ["id", "isbn", "title", "author", "genre_id", "published_on", "summary", "cover"],
      include: {
        genre: { fields: ["label"] },
        reservations: { fields: ["status", "reserved_at"], where: e.eq("row.status", "waiting") },
      },
    }),
    view("book.reserved", {
      description:
        "The books with a reservation that is waiting, as far as the caller may see one.",
      from: Book,
      where: e.exists("row.reservations", "r", (r) => e.eq(r.status, "waiting")),
      fields: ["id", "title"],
      sort_by: ["title"],
    }),
    view("copy.list", {
      from: Copy,
      clients: everyone,
      params: { book_id: f.ref(Book), status: f.enum(CopyStatus).optional() },
      where: [
        e.eq("row.book_id", "param.book_id"),
        e.given("param.status", e.eq("row.status", "param.status")),
      ],
      fields: ["id", "version", "barcode", "status", "shelf_note", "branch_id"],
      include: { branch: { fields: ["name"] } },
      sort_by: ["barcode", "status"],
    }),
    view("member.list", {
      from: Member,
      params: { card_number: f.string().optional(), blocked: f.bool().optional() },
      where: [
        e.given("param.card_number", e.startsWith("row.card_number", "param.card_number")),
        e.given("param.blocked", e.eq("row.blocked", "param.blocked")),
      ],
      fields: ["id", "card_number", "joined_on", "blocked", "max_loans", "user_id"],
      include: { user: { fields: ["name", "email"] } },
      sort_by: ["card_number", "joined_on"],
      count: true,
    }),
    view("member.get", {
      from: Member,
      clients: ["web", "kiosk"],
      params: { member_id: f.ref(Member) },
      where: e.eq("row.id", "param.member_id"),
      fields: [
        "id",
        "version",
        "card_number",
        "joined_on",
        "blocked",
        "max_loans",
        "staff_notes",
        "user_id",
      ],
      include: {
        user: { fields: ["name"] },
        fines: {
          fields: ["amount", "paid", "status"],
          where: e.eq("row.status", "unpaid"),
          sort_by: [{ field: "amount", dir: "desc" }],
        },
      },
    }),
    view("loan.list", {
      from: Loan,
      clients: ["web", "kiosk"],
      params: {
        member_id: f.ref(Member).optional(),
        status: f.enum(LoanStatus).optional(),
        due_before: f.date().optional(),
      },
      where: [
        e.given("param.member_id", e.eq("row.member_id", "param.member_id")),
        e.given("param.status", e.eq("row.status", "param.status")),
        e.given("param.due_before", e.lt("row.due_on", "param.due_before")),
      ],
      fields: ["id", "version", "status", "loaned_at", "due_on", "returned_at", "renewals"],
      include: {
        copy: { fields: ["barcode"], include: { book: { fields: ["title", "author"] } } },
        member: { fields: ["card_number"] },
      },
      sort_by: ["due_on", "loaned_at", "status"],
      count: true,
      default_limit: 10,
    }),
    view("loan.get", {
      from: Loan,
      clients: ["web", "kiosk"],
      params: { loan_id: f.ref(Loan) },
      where: e.eq("row.id", "param.loan_id"),
      fields: [
        "id",
        "version",
        "status",
        "loaned_at",
        "due_on",
        "returned_at",
        "renewals",
        "member_id",
      ],
      include: {
        copy: { fields: ["barcode"], include: { book: { fields: ["title"] } } },
        member: { fields: ["card_number"] },
      },
    }),
    view("reservation.list", {
      from: Reservation,
      params: { status: f.enum(ReservationStatus).optional() },
      where: e.given("param.status", e.eq("row.status", "param.status")),
      fields: ["id", "status", "reserved_at"],
      include: {
        book: { fields: ["title"] },
        branch: { fields: ["name"] },
        member: { fields: ["card_number"] },
      },
      sort_by: ["reserved_at"],
    }),
    view("fine.list", {
      from: Fine,
      params: {
        member_id: f.ref(Member).optional(),
        status: f.enum(FineStatus).optional(),
        min_amount: f.decimal(2).optional(),
      },
      where: [
        e.given("param.member_id", e.eq("row.member_id", "param.member_id")),
        e.given("param.status", e.eq("row.status", "param.status")),
        e.given("param.min_amount", e.gte("row.amount", "param.min_amount")),
      ],
      fields: ["id", "version", "amount", "paid", "status", "reason", "settled_at", "created_at"],
      include: { member: { fields: ["card_number"] } },
      sort_by: ["amount", "created_at"],
      count: true,
    }),
  ],
  commands: [
    command("branch.create", {
      access: allow.role("admin"),
      input: {
        name: Branch.fields.name,
        address: Branch.fields.address,
        daily_fine: Branch.fields.daily_fine,
        loan_days: Branch.fields.loan_days,
      },
      output: { branch_id: f.uuid() },
      writes: [write.create(Branch, "name", "address", "daily_fine", "loan_days")],
    }),
    command("book.create", {
      access: staff,
      idempotency: "required",
      input: {
        isbn: Book.fields.isbn,
        title: Book.fields.title,
        author: Book.fields.author,
        genre_id: Book.fields.genre_id,
        published_on: Book.fields.published_on.optional(),
        summary: Book.fields.summary.optional(),
      },
      output: { book_id: f.uuid() },
      writes: [
        write.create(Book, "isbn", "title", "author", "genre_id", "published_on", "summary"),
      ],
    }),
    command("book.setCover", {
      access: staff,
      input: { book_id: f.ref(Book), cover: Book.fields.cover },
      target: { entity: Book, by: "book_id" },
      writes: [write.update(Book, "cover")],
    }),
    command("book.remove", {
      description: "Deletes a book, its copies and its reservations.",
      access: allow.role("admin"),
      input: { book_id: f.ref(Book) },
      target: { entity: Book, by: "book_id" },
      writes: [write.delete(Book)],
    }),
    command("copy.add", {
      access: staff,
      input: {
        book_id: f.ref(Book),
        branch_id: f.ref(Branch),
        barcode: Copy.fields.barcode,
        shelf_note: Copy.fields.shelf_note.optional(),
      },
      output: { copy_id: f.uuid() },
      target: { entity: Book, by: "book_id" },
      writes: [write.create(Copy, "book_id", "branch_id", "barcode", "shelf_note")],
    }),
    command("copy.withdraw", {
      access: {
        permit: staff,
        forbid: forbid.where(e.neq("target.status", "available")),
      },
      input: { copy_id: f.ref(Copy) },
      target: { entity: Copy, by: "copy_id", check_version: true },
      writes: [write.update(Copy, "status")],
    }),
    command("member.register", {
      access: staff,
      input: {
        user_id: f.ref(User),
        card_number: Member.fields.card_number,
        max_loans: Member.fields.max_loans,
      },
      output: { member_id: f.uuid() },
      errors: { UserNotFound: 404 },
      reads: [User],
      writes: [write.create(Member, "user_id", "card_number", "joined_on", "max_loans")],
    }),
    command("member.update", {
      access: staff,
      input: {
        member_id: f.ref(Member),
        max_loans: Member.fields.max_loans,
        blocked: Member.fields.blocked,
        staff_notes: Member.fields.staff_notes,
      },
      target: { entity: Member, by: "member_id", check_version: true },
      writes: [write.update(Member, "max_loans", "blocked", "staff_notes")],
    }),
    command("loan.checkout", {
      description: "Lends a copy, found by its barcode, to a member, found by the card.",
      access: {
        permit: allow.any(staff, kiosk),
        forbid: forbid.where(e.neq("target.status", "available")),
      },
      clients: ["web", "kiosk"],
      idempotency: "required",
      input: { barcode: Copy.fields.barcode, card_number: Member.fields.card_number },
      output: { loan_id: f.uuid(), due_on: f.date() },
      errors: { MemberNotFound: 404, MemberBlocked: 409, LoanLimitReached: 409 },
      target: { entity: Copy, by: "barcode", field: "barcode" },
      reads: [Member, Branch],
      writes: [
        write.create(Loan, "copy_id", "member_id", "loaned_at", "due_on"),
        write.update(Copy, "status"),
      ],
    }),
    command("loan.renew", {
      access: {
        permit: allow.any(staff, ownMember("target.member")),
        forbid: forbid.where(e.neq("target.status", "active")),
      },
      input: { loan_id: f.ref(Loan) },
      output: { due_on: f.date(), renewals: f.int() },
      errors: { RenewalLimitReached: 409 },
      target: { entity: Loan, by: "loan_id", check_version: true },
      reads: [Copy, Branch],
      writes: [write.update(Loan, "due_on", "renewals")],
    }),
    command("loan.return", {
      description: "Takes a copy back. A late loan gives a fine.",
      access: {
        permit: allow.any(staff, kiosk),
        forbid: forbid.where(e.neq("target.status", "active")),
      },
      clients: ["web", "kiosk"],
      input: {
        loan_id: f.ref(Loan),
        returned_at: f
          .timestamp()
          .optional()
          .describe("When the copy came back, if that was before now."),
      },
      output: { late_days: f.int(), fine: f.decimal(2).nullable() },
      target: { entity: Loan, by: "loan_id" },
      reads: [Branch, Member, User],
      writes: [
        write.update(Loan, "status", "returned_at"),
        write.update(Copy, "status"),
        write.create(Fine, "loan_id", "member_id", "amount", "reason"),
      ],
      emits: [BookReturned],
      uses_ports: [Notifier],
    }),
    command("reservation.place", {
      access: allow.role("member"),
      input: { book_id: f.ref(Book), branch_id: f.ref(Branch) },
      output: { reservation_id: f.uuid() },
      errors: { NotAMember: 409, AlreadyReserved: 409 },
      target: { entity: Book, by: "book_id" },
      reads: [Member],
      writes: [write.create(Reservation, "book_id", "member_id", "branch_id", "reserved_at")],
    }),
    command("reservation.cancel", {
      access: {
        permit: allow.any(staff, ownMember("target.member")),
        forbid: forbid.where(e.neq("target.status", "waiting")),
      },
      input: { reservation_id: f.ref(Reservation) },
      target: { entity: Reservation, by: "reservation_id" },
      writes: [write.update(Reservation, "status")],
    }),
    command("fine.pay", {
      description: "Pays a fine, or a part of it.",
      access: {
        permit: staff,
        forbid: forbid.where(e.neq("target.status", "unpaid")),
      },
      input: { fine_id: f.ref(Fine), amount: f.decimal(2).min("0.01") },
      output: { remaining: f.decimal(2), status: f.enum(FineStatus) },
      errors: { Overpayment: 422 },
      target: { entity: Fine, by: "fine_id", check_version: true },
      writes: [write.update(Fine, "paid", "status", "settled_at")],
      emits: [FineSettled],
    }),
    command("fine.waive", {
      access: {
        permit: allow.role("admin"),
        forbid: forbid.where(e.neq("target.status", "unpaid")),
      },
      input: { fine_id: f.ref(Fine) },
      target: { entity: Fine, by: "fine_id" },
      writes: [write.update(Fine, "status", "settled_at")],
      emits: [FineSettled],
    }),
  ],
});
