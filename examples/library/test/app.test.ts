import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestApp, failed, ok, type TestOptions } from "../gen/testing.ts";

// Tests run the whole application through Hono on a database in memory, without mocks.

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

function setup(options: TestOptions = {}) {
  let clock = "2026-03-01T10:00:00.000Z";
  const notices: { to: string; text: string }[] = [];
  const t = createTestApp({
    now: () => clock,
    ports: {
      Notifier: {
        sendNotice: (input) => {
          notices.push(input);
          return { delivered: true };
        },
      },
    },
    ...options,
  });
  const user = (name: string) =>
    t.seed("User", { name, email: `${name.toLowerCase()}@example.com` });
  const users = {
    admin: user("Ada"),
    librarian: user("Lars"),
    mia: user("Mia"),
    ole: user("Ole"),
    kiosk: user("Kiosk"),
  };
  const admin = t.as({ id: users.admin.id, role: "admin", client: "web" });
  const librarian = t.as({ id: users.librarian.id, role: "librarian", client: "web" });
  const mia = t.as({ id: users.mia.id, role: "member", client: "web" });
  const ole = t.as({ id: users.ole.id, role: "member", client: "web" });
  const kiosk = t.as({ id: users.kiosk.id, role: "member", client: "kiosk" });
  const anonymous = t.as(null);

  const fiction = t.option("genre", "fiction", "Fiction");
  const crime = t.option("genre", "crime", "Crime");
  const main = t.seed("Branch", {
    name: "Main",
    address: "1 High Street",
    daily_fine: "0.35",
    loan_days: 21,
  });
  const member = (owner: { id: string }, card_number: string) =>
    t.seed("Member", { user_id: owner.id, card_number, joined_on: "2025-01-15" });
  const members = { mia: member(users.mia, "M000001"), ole: member(users.ole, "M000002") };

  let isbn = 9780000000000;
  const book = (title: string, author = "Anon", more: Record<string, unknown> = {}) =>
    t.seed("Book", { isbn: String(isbn++), title, author, genre_id: fiction, ...more });
  const copy = (book_id: string, barcode: string, more: Record<string, unknown> = {}) =>
    t.seed("Copy", { book_id, branch_id: main.id, barcode, ...more });

  return {
    t,
    users,
    members,
    admin,
    librarian,
    mia,
    ole,
    kiosk,
    anonymous,
    genres: { fiction, crime },
    main,
    book,
    copy,
    notices,
    setClock: (value: string) => {
      clock = value;
    },
  };
}

type Setup = ReturnType<typeof setup>;

/** Lends a copy to Mia at the kiosk, and gives the loan. */
async function lend(s: Setup, barcode: string, card_number = "M000001") {
  const made = ok(
    await s.kiosk.command(
      "loan.checkout",
      { barcode, card_number },
      { idempotencyKey: `checkout-${barcode}-${card_number}` },
    ),
  );
  return made.data;
}

// --- Reading ----------------------------------------------------------------

test("the catalogue is open to callers without sign-in, with genre and copies", async () => {
  const s = setup();
  const dune = s.book("Dune", "Frank Herbert", { published_on: "1965-08-01" });
  s.copy(dune.id, "B0002");
  s.copy(dune.id, "B0001");
  s.copy(dune.id, "B0003", { status: "withdrawn" });

  const page = ok(await s.anonymous.view("book.catalogue"));
  assert.equal(page.items.length, 1);
  const item = page.items[0]!;
  assert.equal(item.genre?.label, "Fiction");
  assert.equal(item.published_on, "1965-08-01");
  assert.equal(item.cover, null);
  // The include sorts by barcode, and leaves out the withdrawn copy.
  assert.deepEqual(
    item.copies.map((c) => [c.barcode, c.status, c.branch?.name]),
    [
      ["B0001", "available", "Main"],
      ["B0002", "available", "Main"],
    ],
  );
  s.t.close();
});

test("a view that lists no anonymous client answers 401 without credentials", async () => {
  const s = setup();
  failed(await s.anonymous.view("member.list"), "Unauthorized");
  failed(await s.anonymous.view("loan.list"), "Unauthorized");
  // The kiosk is a client, but member.list does not list it.
  failed(await s.kiosk.view("member.list"), "ClientNotAllowed");
  // A client name that the service does not have.
  const reply = await s.t.app.call({
    method: "POST",
    path: "/views/book.catalogue",
    headers: {
      "content-type": "application/json",
      "x-test-actor": JSON.stringify({ id: s.users.mia.id, role: "visitor", client: "web" }),
    },
    body: Buffer.from("{}"),
  });
  assert.equal(reply.status, 401);
  s.t.close();
});

test("the catalogue filters by title, author, genre and date", async () => {
  const s = setup();
  s.book("The Snowman", "Jo Nesbø", { genre_id: s.genres.crime, published_on: "2007-01-01" });
  s.book("Snow Crash", "Neal Stephenson", { published_on: "1992-06-01" });
  s.book("100%_done", "Øystein Ås");
  const titles = async (params: Record<string, string>) =>
    ok(
      await s.anonymous.view("book.catalogue", {
        params,
        sort_by: [{ field: "title", dir: "asc" }],
      }),
    ).items.map((b) => b.title);

  assert.deepEqual(await titles({ q: "SNOW" }), ["Snow Crash", "The Snowman"]);
  assert.deepEqual(await titles({ author: "jo" }), ["The Snowman"]);
  // Ø matches ø, and % and _ are ordinary characters.
  assert.deepEqual(await titles({ author: "øystein" }), ["100%_done"]);
  assert.deepEqual(await titles({ q: "%" }), ["100%_done"]);
  assert.deepEqual(await titles({ q: "_d" }), ["100%_done"]);
  assert.deepEqual(await titles({ genre_id: s.genres.crime }), ["The Snowman"]);
  // A book without a date is never after a date.
  assert.deepEqual(await titles({ published_after: "2000-01-01" }), ["The Snowman"]);
  // The empty text is in every text.
  assert.equal((await titles({ q: "" })).length, 3);

  const bad = failed(
    await s.anonymous.view("book.catalogue", { params: { published_after: "2026-02-30" } }),
    "ValidationError",
  );
  assert.deepEqual(
    bad.errors?.map((e) => e.field),
    ["params.published_after"],
  );
  const unknown = failed(
    await s.anonymous.view("book.catalogue", { params: { title: "x" } as never }),
    "ValidationError",
  );
  assert.deepEqual(
    unknown.errors?.map((e) => e.field),
    ["params.title"],
  );
  s.t.close();
});

test("the catalogue is read in pages, in the order the caller asks for", async () => {
  const s = setup();
  for (let i = 1; i <= 12; i++) {
    s.book(`Book ${String(i).padStart(2, "0")}`, "Anon", {
      published_on: i <= 2 ? null : `20${String(i).padStart(2, "0")}-01-01`,
    });
  }
  const first = ok(await s.anonymous.view("book.catalogue", { count: true }));
  assert.equal(first.items.length, 5, "default_limit is 5");
  assert.equal(first.page_info.total, 12);
  assert.equal(first.page_info.has_more, true);

  const seen: string[] = [];
  let cursor: string | undefined;
  let pages = 0;
  do {
    const page = ok(
      await s.anonymous.view("book.catalogue", {
        sort_by: [{ field: "title", dir: "desc" }],
        limit: 5,
        ...(cursor ? { cursor } : {}),
      }),
    );
    seen.push(...page.items.map((b) => b.title));
    cursor = page.page_info.next_cursor ?? undefined;
    assert.equal(page.page_info.has_more, cursor !== undefined);
    pages++;
  } while (cursor);
  assert.equal(pages, 3);
  assert.equal(seen.length, 12);
  assert.deepEqual(seen, [...seen].sort().reverse());

  // Rows without a value come last in both directions.
  for (const dir of ["asc", "desc"] as const) {
    const page = ok(
      await s.anonymous.view("book.catalogue", {
        sort_by: [{ field: "published_on", dir }],
        limit: 50,
      }),
    );
    const dates = page.items.map((b) => b.published_on);
    assert.deepEqual(dates.slice(-2), [null, null], dir);
    assert.equal(dates[0], dir === "asc" ? "2003-01-01" : "2012-01-01");
  }

  // A cursor only works for the sort order it came from.
  const byTitle = ok(
    await s.anonymous.view("book.catalogue", { sort_by: [{ field: "title", dir: "asc" }] }),
  );
  failed(
    await s.anonymous.view("book.catalogue", {
      sort_by: [{ field: "author", dir: "asc" }],
      cursor: byTitle.page_info.next_cursor!,
    }),
    "InvalidCursor",
  );
  failed(
    await s.anonymous.view("branch.list", { cursor: byTitle.page_info.next_cursor! }),
    "InvalidCursor",
  );
  failed(await s.anonymous.view("book.catalogue", { cursor: "nonsense" }), "InvalidCursor");
  failed(await s.anonymous.view("book.catalogue", { limit: 51 }), "ValidationError");
  failed(await s.anonymous.view("book.catalogue", { limit: 0 }), "ValidationError");
  failed(
    await s.anonymous.view("book.catalogue", {
      sort_by: [{ field: "isbn" as never, dir: "asc" }],
    }),
    "ValidationError",
  );
  // branch.list does not allow count.
  failed(await s.anonymous.view("branch.list", { count: true as never }), "ValidationError");
  s.t.close();
});

test("a shelf note is only for the staff", async () => {
  const s = setup();
  const book = s.book("Dune");
  s.copy(book.id, "B0001", { shelf_note: "Spine is loose" });
  const params = { book_id: book.id };

  const forStaff = ok(await s.librarian.view("copy.list", { params }));
  assert.equal(forStaff.items[0]!.shelf_note, "Spine is loose");
  for (const caller of [s.anonymous, s.mia, s.kiosk]) {
    const page = ok(await caller.view("copy.list", { params }));
    assert.equal(page.items.length, 1);
    assert.equal("shelf_note" in page.items[0]!, false, "the key is left out, not null");
  }
  s.t.close();
});

test("a member sees only their own loans, fines and member row", async () => {
  const s = setup();
  const book = s.book("Dune");
  s.copy(book.id, "B0001");
  s.copy(book.id, "B0002");
  const miasLoan = await lend(s, "B0001", "M000001");
  const olesLoan = await lend(s, "B0002", "M000002");
  s.t.seed("Fine", {
    loan_id: olesLoan.loan_id,
    member_id: s.members.ole.id,
    amount: "4.00",
    reason: "Late",
  });

  const mine = ok(await s.mia.view("loan.list", { count: true }));
  assert.deepEqual(
    mine.items.map((l) => l.id),
    [miasLoan.loan_id],
  );
  assert.equal(mine.page_info.total, 1);
  assert.equal(mine.items[0]!.copy?.book?.title, "Dune");
  assert.equal(mine.items[0]!.member?.card_number, "M000001");
  // Asking for the other member's loans gives nothing, and no error.
  const theirs = ok(await s.mia.view("loan.list", { params: { member_id: s.members.ole.id } }));
  assert.deepEqual(theirs.items, []);
  assert.deepEqual(
    ok(await s.mia.view("loan.get", { params: { loan_id: olesLoan.loan_id } })).items,
    [],
  );

  assert.equal(ok(await s.librarian.view("loan.list")).items.length, 2);
  assert.equal(ok(await s.kiosk.view("loan.list")).items.length, 2);

  assert.equal(ok(await s.mia.view("fine.list")).items.length, 0);
  assert.equal(ok(await s.ole.view("fine.list")).items.length, 1);
  assert.equal(ok(await s.librarian.view("fine.list")).items.length, 1);

  const members = ok(await s.mia.view("member.list", { count: true }));
  assert.deepEqual(
    members.items.map((m) => m.card_number),
    ["M000001"],
  );
  assert.equal(members.page_info.total, 1);
  assert.equal(ok(await s.librarian.view("member.list")).items.length, 2);
  s.t.close();
});

test("staff notes are hidden from the member they are about", async () => {
  const s = setup();
  const params = { member_id: s.members.mia.id };
  const before = ok(await s.librarian.view("member.get", { params })).items[0]!;
  ok(
    await s.librarian.command("member.update", {
      member_id: s.members.mia.id,
      expected_version: before.version,
      max_loans: 5,
      blocked: false,
      staff_notes: "Returns books late",
    }),
  );
  const forStaff = ok(await s.librarian.view("member.get", { params })).items[0]!;
  assert.equal(forStaff.staff_notes, "Returns books late");
  assert.equal(forStaff.max_loans, 5);
  assert.equal(forStaff.version, before.version + 1);
  assert.equal(forStaff.user?.name, "Mia");

  const forMia = ok(await s.mia.view("member.get", { params })).items[0]!;
  assert.equal("staff_notes" in forMia, false);
  assert.equal(forMia.card_number, "M000001");
  const forKiosk = ok(await s.kiosk.view("member.get", { params })).items[0]!;
  assert.equal("staff_notes" in forKiosk, false);

  // The e-mail of a user is for the user and the staff.
  const users = ok(await s.mia.view("user.list", { sort_by: [{ field: "name", dir: "asc" }] }));
  assert.deepEqual(
    users.items.filter((u) => "email" in u).map((u) => u.name),
    ["Mia"],
  );
  const all = ok(await s.librarian.view("user.list"));
  assert.equal(
    all.items.every((u) => typeof u.email === "string"),
    true,
  );
  s.t.close();
});

// --- Changing ---------------------------------------------------------------

test("member.update: access comes before the version, and a hidden row is not found", async () => {
  const s = setup();
  const input = { max_loans: 9, blocked: false, staff_notes: null };
  // Mia sees her own row, but may not change it. The wrong version does not matter.
  failed(
    await s.mia.command("member.update", {
      ...input,
      member_id: s.members.mia.id,
      expected_version: 99,
    }),
    "Forbidden",
  );
  // Ole's row is hidden from Mia: the same answer as for a row that does not exist.
  const hidden = failed(
    await s.mia.command("member.update", {
      ...input,
      member_id: s.members.ole.id,
      expected_version: 1,
    }),
    "NotFound",
  );
  const missing = failed(
    await s.mia.command("member.update", {
      ...input,
      member_id: "00000000-0000-7000-8000-000000000000",
      expected_version: 1,
    }),
    "NotFound",
  );
  assert.equal(hidden.detail, missing.detail);

  failed(
    await s.librarian.command("member.update", {
      ...input,
      member_id: s.members.mia.id,
      expected_version: 99,
    }),
    "VersionConflict",
  );
  const noVersion = failed(
    await s.librarian.command("member.update", {
      ...input,
      member_id: s.members.mia.id,
    } as never),
    "ValidationError",
  );
  assert.deepEqual(
    noVersion.errors?.map((e) => e.field),
    ["expected_version"],
  );
  // Two who saw version 1 cannot both save.
  const body = { ...input, member_id: s.members.mia.id, expected_version: 1 };
  ok(await s.librarian.command("member.update", body));
  failed(await s.admin.command("member.update", body), "VersionConflict");
  s.t.close();
});

test("book.create needs an Idempotency-Key, and gives the first answer again", async () => {
  const s = setup();
  const input = {
    isbn: "9781234567890",
    title: "Dune",
    author: "Frank Herbert",
    genre_id: s.genres.fiction,
  };
  failed(await s.librarian.command("book.create", input), "MissingIdempotencyKey");
  failed(
    await s.librarian.command("book.create", input, { idempotencyKey: "not valid!" }),
    "InvalidIdempotencyKey",
  );
  const first = ok(await s.librarian.command("book.create", input, { idempotencyKey: "k-1" }));
  assert.deepEqual(first.invalidates, [
    "book.catalogue",
    "book.get",
    "book.reserved",
    "loan.get",
    "loan.list",
    "reservation.list",
  ]);
  const again = ok(await s.librarian.command("book.create", input, { idempotencyKey: "k-1" }));
  assert.equal(again.data.book_id, first.data.book_id);
  assert.equal(ok(await s.anonymous.view("book.catalogue")).items.length, 1);

  failed(
    await s.librarian.command(
      "book.create",
      { ...input, title: "Dune Messiah" },
      { idempotencyKey: "k-1" },
    ),
    "IdempotencyKeyReused",
  );
  // A key belongs to the caller: the admin's k-1 is another key, and the ISBN is taken.
  failed(await s.admin.command("book.create", input, { idempotencyKey: "k-1" }), "UniqueConflict");
  // Only success is remembered, so the admin can use the key again.
  ok(
    await s.admin.command(
      "book.create",
      { ...input, isbn: "9781234567891" },
      { idempotencyKey: "k-1" },
    ),
  );
  failed(await s.mia.command("book.create", input, { idempotencyKey: "k-2" }), "Forbidden");
  s.t.close();
});

test("book.create checks the whole input at once, and the option", async () => {
  const s = setup();
  const input = {
    isbn: "9781234567890",
    title: "Dune",
    author: "Frank Herbert",
    genre_id: s.genres.fiction,
  };
  let n = 0;
  const create = (body: Record<string, unknown>) =>
    s.librarian.command("book.create", body as never, { idempotencyKey: `c-${n++}` });

  const bad = failed(
    await create({ ...input, isbn: "978-12", title: "", published_on: "1965-13-01", pages: 412 }),
    "ValidationError",
  );
  assert.deepEqual(bad.errors?.map((e) => e.field).sort(), [
    "isbn",
    "pages",
    "published_on",
    "title",
  ]);
  assert.equal(bad.status, 422);
  // No conversion between JSON types.
  failed(await create({ ...input, title: 42 }), "ValidationError");
  failed(await create({ ...input, genre_id: null }), "ValidationError");

  failed(
    await create({ ...input, genre_id: "00000000-0000-7000-8000-000000000000" }),
    "InvalidOption",
  );
  const archived = s.t.option("genre", "pulp", "Pulp", false);
  failed(await create({ ...input, genre_id: archived }), "OptionArchived");

  // null is a value, and a missing key is not: both are fine here.
  ok(await create({ ...input, published_on: null }));
  const made = ok(await create({ ...input, isbn: "9781234567891", summary: "Sand." }));
  const row = ok(await s.anonymous.view("book.get", { params: { book_id: made.data.book_id } }))
    .items[0]!;
  assert.equal(row.summary, "Sand.");
  assert.equal(row.published_on, null);
  s.t.close();
});

test("genres: everyone lists them, and only the staff changes them", async () => {
  const s = setup();
  const listed = ok(await s.anonymous.options.list("genre"));
  assert.deepEqual(
    listed.items.map((o) => o.key),
    ["crime", "fiction"],
  );
  failed(await s.mia.options.create("genre", { key: "poetry", label: "Poetry" }), "Forbidden");
  failed(await s.kiosk.options.create("genre", { key: "poetry", label: "Poetry" }), "Forbidden");
  const made = ok(await s.librarian.options.create("genre", { key: "poetry", label: "Poetry" }));
  failed(
    await s.librarian.options.create("genre", { key: "poetry", label: "Again" }),
    "UniqueConflict",
  );
  ok(await s.admin.options.update("genre", { id: made.data.id, active: false }));
  assert.equal(ok(await s.mia.options.list("genre")).items.length, 2);
  failed(await s.mia.options.list("genre", { include_archived: true }), "Forbidden");
  assert.equal(
    ok(await s.librarian.options.list("genre", { include_archived: true })).items.length,
    3,
  );
  s.t.close();
});

test("a cover is uploaded, stored on the book and downloaded by everyone", async () => {
  const s = setup();
  const book = s.book("Dune");
  failed(await s.mia.upload("book.setCover", "cover", PNG, "dune.png", "image/png"), "Forbidden");
  failed(
    await s.anonymous.upload("book.setCover", "cover", PNG, "dune.png", "image/png"),
    "Unauthorized",
  );
  // The content decides the type.
  failed(
    await s.librarian.upload(
      "book.setCover",
      "cover",
      new TextEncoder().encode("not a picture"),
      "dune.png",
      "image/png",
    ),
    "InvalidFile",
  );
  failed(
    await s.librarian.upload("book.setCover", "cover", PNG, "dune.gif", "image/gif"),
    "InvalidFile",
  );
  const large = new Uint8Array(200_001);
  large.set(PNG);
  failed(
    await s.librarian.upload("book.setCover", "cover", large, "large.png", "image/png"),
    "FileTooLarge",
  );

  const uploaded = ok(
    await s.librarian.upload("book.setCover", "cover", PNG, "dune æ.png", "image/png"),
  );
  assert.equal(uploaded.status, 201);
  assert.equal(uploaded.filename, "dune æ.png");
  assert.equal(uploaded.size, PNG.length);

  // Somebody else's upload cannot be used.
  failed(
    await s.admin.command("book.setCover", { book_id: book.id, cover: uploaded.file }),
    "InvalidFile",
  );
  failed(await s.anonymous.download("Book", book.id, "cover"), "NotFound");
  ok(await s.librarian.command("book.setCover", { book_id: book.id, cover: uploaded.file }));

  const row = ok(await s.anonymous.view("book.get", { params: { book_id: book.id } })).items[0]!;
  assert.deepEqual(row.cover, {
    filename: "dune æ.png",
    content_type: "image/png",
    size: PNG.length,
  });
  const file = ok(await s.anonymous.download("Book", book.id, "cover"));
  assert.deepEqual([...file.bytes], [...PNG]);
  assert.equal(file.headers["content-type"], "image/png");
  assert.equal(file.headers["x-content-type-options"], "nosniff");
  assert.match(file.headers["content-disposition"] ?? "", /^attachment/);

  // A file in use cannot be stored again.
  const other = s.book("Emma");
  failed(
    await s.librarian.command("book.setCover", { book_id: other.id, cover: uploaded.file }),
    "InvalidFile",
  );
  // null takes the cover away, and the file with it.
  ok(await s.librarian.command("book.setCover", { book_id: book.id, cover: null }));
  failed(await s.anonymous.download("Book", book.id, "cover"), "NotFound");
  s.t.close();
});

test("copy.add: a barcode is unique, and the branch must exist", async () => {
  const s = setup();
  const book = s.book("Dune");
  const input = { book_id: book.id, branch_id: s.main.id, barcode: "B0001" };
  const made = ok(await s.librarian.command("copy.add", input));
  assert.deepEqual(made.invalidates, ["book.catalogue", "copy.list", "loan.get", "loan.list"]);
  failed(await s.librarian.command("copy.add", input), "UniqueConflict");
  failed(
    await s.librarian.command("copy.add", {
      ...input,
      barcode: "B0002",
      branch_id: "00000000-0000-7000-8000-000000000000",
    }),
    "ReferenceViolation",
  );
  failed(await s.librarian.command("copy.add", { ...input, barcode: "B1" }), "ValidationError");
  failed(await s.mia.command("copy.add", { ...input, barcode: "B0003" }), "Forbidden");
  failed(await s.kiosk.command("copy.add", { ...input, barcode: "B0003" }), "ClientNotAllowed");
  failed(await s.anonymous.command("copy.add", { ...input, barcode: "B0003" }), "Unauthorized");
  const copies = ok(await s.librarian.view("copy.list", { params: { book_id: book.id } }));
  assert.deepEqual(
    copies.items.map((c) => [c.barcode, c.status, c.shelf_note, c.branch?.name]),
    [["B0001", "available", null, "Main"]],
  );
  s.t.close();
});

test("loan.checkout: the kiosk lends a copy by barcode and card", async () => {
  const s = setup();
  const book = s.book("Dune");
  const copy = s.copy(book.id, "B0001");
  s.copy(book.id, "B0002");
  const input = { barcode: "B0001", card_number: "M000001" };

  failed(await s.mia.command("loan.checkout", input, { idempotencyKey: "a" }), "Forbidden");
  failed(
    await s.kiosk.command("loan.checkout", { ...input, barcode: "B9999" }, { idempotencyKey: "b" }),
    "NotFound",
  );
  failed(
    await s.kiosk.command(
      "loan.checkout",
      { ...input, card_number: "M999999" },
      { idempotencyKey: "c" },
    ),
    "MemberNotFound",
  );

  const made = ok(await s.kiosk.command("loan.checkout", input, { idempotencyKey: "d" }));
  assert.equal(made.data.due_on, "2026-03-22", "21 days after 1 March");
  const replay = ok(await s.kiosk.command("loan.checkout", input, { idempotencyKey: "d" }));
  assert.equal(replay.data.loan_id, made.data.loan_id);
  // The copy is on loan now, so a new request is forbidden, also for the staff.
  failed(await s.kiosk.command("loan.checkout", input, { idempotencyKey: "e" }), "Forbidden");
  failed(await s.librarian.command("loan.checkout", input, { idempotencyKey: "e" }), "Forbidden");
  failed(
    await s.librarian.command("copy.withdraw", { copy_id: copy.id, expected_version: 2 }),
    "Forbidden",
  );

  const loan = ok(await s.mia.view("loan.get", { params: { loan_id: made.data.loan_id } }))
    .items[0]!;
  assert.equal(loan.status, "active");
  assert.equal(loan.loaned_at, "2026-03-01T10:00:00.000Z");
  assert.equal(loan.returned_at, null);
  assert.equal(loan.copy?.barcode, "B0001");
  s.t.close();
});

test("loan.checkout stops a blocked member, and one with too many loans", async () => {
  const s = setup();
  const book = s.book("Dune");
  for (const barcode of ["B0001", "B0002", "B0003", "B0004"]) s.copy(book.id, barcode);
  await lend(s, "B0001");
  await lend(s, "B0002");
  await lend(s, "B0003");
  const fourth = failed(
    await s.kiosk.command(
      "loan.checkout",
      { barcode: "B0004", card_number: "M000001" },
      { idempotencyKey: "x" },
    ),
    "LoanLimitReached",
  );
  assert.equal(fourth.status, 409);

  ok(
    await s.librarian.command("member.update", {
      member_id: s.members.ole.id,
      expected_version: 1,
      max_loans: 3,
      blocked: true,
      staff_notes: null,
    }),
  );
  failed(
    await s.librarian.command(
      "loan.checkout",
      { barcode: "B0004", card_number: "M000002" },
      { idempotencyKey: "y" },
    ),
    "MemberBlocked",
  );
  // Nothing was stored by the failures.
  const copies = ok(
    await s.anonymous.view("copy.list", { params: { book_id: book.id, status: "available" } }),
  );
  assert.deepEqual(
    copies.items.map((c) => c.barcode),
    ["B0004"],
  );
  s.t.close();
});

test("loan.renew: the member renews their own loan, twice", async () => {
  const s = setup();
  const book = s.book("Dune");
  s.copy(book.id, "B0001");
  const { loan_id } = await lend(s, "B0001");

  failed(await s.ole.command("loan.renew", { loan_id, expected_version: 1 }), "NotFound");
  failed(await s.kiosk.command("loan.renew", { loan_id, expected_version: 1 }), "ClientNotAllowed");
  failed(await s.mia.command("loan.renew", { loan_id, expected_version: 7 }), "VersionConflict");

  s.setClock("2026-03-10T09:00:00.000Z");
  const first = ok(await s.mia.command("loan.renew", { loan_id, expected_version: 1 }));
  assert.deepEqual(first.data, { due_on: "2026-03-31", renewals: 1 });
  failed(await s.mia.command("loan.renew", { loan_id, expected_version: 1 }), "VersionConflict");
  ok(await s.librarian.command("loan.renew", { loan_id, expected_version: 2 }));
  const third = failed(
    await s.mia.command("loan.renew", { loan_id, expected_version: 3 }),
    "RenewalLimitReached",
  );
  assert.equal(third.status, 409);
  const loan = ok(await s.mia.view("loan.get", { params: { loan_id } })).items[0]!;
  assert.equal(loan.renewals, 2);
  assert.equal(loan.version, 3);
  s.t.close();
});

test("loan.return: a late loan gives a fine, counted without floats", async () => {
  const s = setup();
  const book = s.book("Dune");
  s.copy(book.id, "B0001");
  s.copy(book.id, "B0002");
  const late = await lend(s, "B0001");
  const onTime = await lend(s, "B0002");

  failed(await s.mia.command("loan.return", { loan_id: late.loan_id }), "Forbidden");

  s.setClock("2026-03-22T23:59:59.000Z");
  const none = ok(await s.kiosk.command("loan.return", { loan_id: onTime.loan_id }));
  assert.deepEqual(none.data, { late_days: 0, fine: null });
  assert.equal(s.notices.length, 0);

  // Three days late at 0.35 a day. As floats, 3 * 0.35 is 1.0499999999999998.
  s.setClock("2026-03-25T08:00:00.000Z");
  const done = ok(await s.librarian.command("loan.return", { loan_id: late.loan_id }));
  assert.deepEqual(done.data, { late_days: 3, fine: "1.05" });
  assert.deepEqual(s.notices, [{ to: "mia@example.com", text: "You owe 1.05." }]);
  assert.deepEqual(s.t.events().at(-1), {
    name: "BookReturned",
    payload: { loan_id: late.loan_id, late_days: 3, fine: "1.05" },
  });

  // A returned loan cannot be returned again.
  failed(await s.librarian.command("loan.return", { loan_id: late.loan_id }), "Forbidden");
  failed(
    await s.mia.command("loan.renew", { loan_id: late.loan_id, expected_version: 2 }),
    "Forbidden",
  );

  const loan = ok(await s.mia.view("loan.get", { params: { loan_id: late.loan_id } })).items[0]!;
  assert.equal(loan.status, "returned");
  assert.equal(loan.returned_at, "2026-03-25T08:00:00.000Z");
  const fines = ok(await s.mia.view("fine.list"));
  assert.deepEqual(
    fines.items.map((f) => [f.amount, f.paid, f.status, f.reason]),
    [["1.05", "0.00", "unpaid", "Returned 3 day(s) late."]],
  );
  // The copy can be lent again.
  const copies = ok(await s.anonymous.view("copy.list", { params: { book_id: book.id } }));
  assert.equal(
    copies.items.every((c) => c.status === "available"),
    true,
  );
  const overdue = ok(
    await s.librarian.view("loan.list", { params: { due_before: "2026-03-25", status: "active" } }),
  );
  assert.deepEqual(overdue.items, []);
  s.t.close();
});

test("fine.pay: parts add up exactly, and never to more than the fine", async () => {
  const s = setup();
  const book = s.book("Dune");
  s.copy(book.id, "B0001");
  const { loan_id } = await lend(s, "B0001");
  const fine = s.t.seed("Fine", {
    loan_id,
    member_id: s.members.mia.id,
    amount: "0.30",
    reason: "Late",
  });
  const pay = (amount: unknown, expected_version: number, caller = s.librarian) =>
    caller.command("fine.pay", { fine_id: fine.id, amount, expected_version } as never);

  failed(await pay("0.10", 1, s.mia), "Forbidden");
  // A decimal is a text, with at most two decimals here, and at least 0.01.
  failed(await pay(0.1, 1), "ValidationError");
  failed(await pay("0.101", 1), "ValidationError");
  failed(await pay("0.00", 1), "ValidationError");
  failed(await pay("+0.10", 1), "ValidationError");
  failed(await pay("1e-1", 1), "ValidationError");
  failed(await pay("00.10", 1), "ValidationError");

  // 0.1 + 0.2 is 0.30000000000000004 as floats.
  const first = ok(await pay("0.1", 1));
  assert.deepEqual(first.data, { remaining: "0.20", status: "unpaid" });
  const over = failed(await pay("0.21", 2), "Overpayment");
  assert.equal(over.status, 422);
  assert.equal(over.detail, "That is more than what is left to pay.");
  failed(await pay("0.20", 1), "VersionConflict");
  const second = ok(await pay("0.20", 2));
  assert.deepEqual(second.data, { remaining: "0.00", status: "paid" });
  assert.deepEqual(second.invalidates, ["fine.list", "member.get"]);

  const row = ok(await s.mia.view("fine.list")).items[0]!;
  assert.deepEqual([row.amount, row.paid, row.status], ["0.30", "0.30", "paid"]);
  assert.equal(row.settled_at, "2026-03-01T10:00:00.000Z");
  assert.deepEqual(s.t.events().at(-1), {
    name: "FineSettled",
    payload: { fine_id: fine.id, status: "paid" },
  });
  // A fine that is paid cannot be paid or waived.
  failed(await pay("0.01", 3), "Forbidden");
  failed(await s.admin.command("fine.waive", { fine_id: fine.id }), "Forbidden");
  s.t.close();
});

test("fines filter and sort as numbers, and only an admin waives one", async () => {
  const s = setup();
  const book = s.book("Dune");
  s.copy(book.id, "B0001");
  const { loan_id } = await lend(s, "B0001");
  const fine = (amount: string) =>
    s.t.seed("Fine", { loan_id, member_id: s.members.mia.id, amount, reason: "Late" });
  const small = fine("9.00");
  fine("10.00");
  fine("100.5");

  const sorted = ok(await s.mia.view("fine.list", { sort_by: [{ field: "amount", dir: "asc" }] }));
  assert.deepEqual(
    sorted.items.map((f) => f.amount),
    ["9.00", "10.00", "100.50"],
  );
  const large = ok(
    await s.librarian.view("fine.list", { params: { min_amount: "10" }, count: true }),
  );
  assert.equal(large.page_info.total, 2);
  failed(
    await s.librarian.view("fine.list", { params: { min_amount: "10.001" } }),
    "ValidationError",
  );
  // The member's own unpaid fines come with the member, largest first.
  const member = ok(await s.mia.view("member.get", { params: { member_id: s.members.mia.id } }))
    .items[0]!;
  assert.deepEqual(
    member.fines.map((f) => f.amount),
    ["100.50", "10.00", "9.00"],
  );

  failed(await s.librarian.command("fine.waive", { fine_id: small.id }), "Forbidden");
  failed(await s.mia.command("fine.waive", { fine_id: small.id }), "Forbidden");
  ok(await s.admin.command("fine.waive", { fine_id: small.id }));
  const unpaid = ok(await s.mia.view("fine.list", { params: { status: "unpaid" } }));
  assert.equal(unpaid.items.length, 2);
  s.t.close();
});

test("reservations: a member reserves for themselves, once", async () => {
  const s = setup();
  const book = s.book("Dune");
  const input = { book_id: book.id, branch_id: s.main.id };

  failed(await s.librarian.command("reservation.place", input), "Forbidden");
  // A signed-in member role without a member row.
  const guest = s.t.seed("User", { name: "Gus", email: "gus@example.com" });
  const gus = s.t.as({ id: guest.id, role: "member", client: "web" });
  failed(await gus.command("reservation.place", input), "NotAMember");

  const made = ok(await s.mia.command("reservation.place", input));
  failed(await s.mia.command("reservation.place", input), "AlreadyReserved");
  ok(await s.ole.command("reservation.place", input));

  const mine = ok(await s.mia.view("reservation.list"));
  assert.deepEqual(
    mine.items.map((r) => [r.id, r.status, r.book?.title, r.branch?.name]),
    [[made.data.reservation_id, "waiting", "Dune", "Main"]],
  );
  assert.equal(ok(await s.librarian.view("reservation.list")).items.length, 2);

  const cancel = { reservation_id: made.data.reservation_id };
  failed(await s.ole.command("reservation.cancel", cancel), "NotFound");
  ok(await s.mia.command("reservation.cancel", cancel));
  failed(await s.mia.command("reservation.cancel", cancel), "Forbidden");
  // A cancelled one does not stop a new one.
  ok(await s.mia.command("reservation.place", input));
  s.t.close();
});

test("member.register: one member for each user", async () => {
  const s = setup();
  const user = s.t.seed("User", { name: "Nora", email: "nora@example.com" });
  failed(
    await s.librarian.command("member.register", {
      user_id: "00000000-0000-7000-8000-000000000000",
      card_number: "M000009",
    }),
    "UserNotFound",
  );
  failed(
    await s.librarian.command("member.register", { user_id: user.id, card_number: "9" }),
    "ValidationError",
  );
  const made = ok(
    await s.librarian.command("member.register", { user_id: user.id, card_number: "M000009" }),
  );
  const row = ok(
    await s.librarian.view("member.get", { params: { member_id: made.data.member_id } }),
  ).items[0]!;
  assert.deepEqual(
    [row.joined_on, row.max_loans, row.blocked, row.staff_notes],
    ["2026-03-01", 3, false, null],
  );
  failed(
    await s.librarian.command("member.register", { user_id: user.id, card_number: "M000010" }),
    "UniqueConflict",
  );
  failed(
    await s.librarian.command("member.register", {
      user_id: s.users.kiosk.id,
      card_number: "M000009",
    }),
    "UniqueConflict",
  );
  failed(
    await s.mia.command("member.register", { user_id: s.users.kiosk.id, card_number: "M000011" }),
    "Forbidden",
  );
  s.t.close();
});

test("branch.create: defaults, limits and the admin only", async () => {
  const s = setup();
  failed(
    await s.librarian.command("branch.create", { name: "East", address: "2 Road" }),
    "Forbidden",
  );
  const made = ok(await s.admin.command("branch.create", { name: "East", address: "2 Road" }));
  failed(
    await s.admin.command("branch.create", { name: "East", address: "3 Road" }),
    "UniqueConflict",
  );
  failed(
    await s.admin.command("branch.create", { name: "West", address: "3 Road", daily_fine: "-1" }),
    "ValidationError",
  );
  failed(
    await s.admin.command("branch.create", { name: "West", address: "3 Road", loan_days: 1.5 }),
    "ValidationError",
  );
  const branches = ok(
    await s.anonymous.view("branch.list", { sort_by: [{ field: "name", dir: "asc" }] }),
  );
  assert.deepEqual(
    branches.items.map((b) => [b.id === made.data.branch_id, b.name, b.daily_fine, b.loan_days]),
    [
      [true, "East", "0.50", 21],
      [false, "Main", "0.35", 21],
    ],
  );
  s.t.close();
});

test("book.remove takes copies and reservations along, but not a copy with a loan", async () => {
  const s = setup();
  const dune = s.book("Dune");
  const emma = s.book("Emma");
  s.copy(dune.id, "B0001");
  s.copy(emma.id, "B0002");
  await lend(s, "B0001");
  ok(await s.mia.command("reservation.place", { book_id: emma.id, branch_id: s.main.id }));

  failed(await s.librarian.command("book.remove", { book_id: emma.id }), "Forbidden");
  // The loan refers to the copy, and stops the deletion of it and of the book.
  failed(await s.admin.command("book.remove", { book_id: dune.id }), "ReferenceViolation");
  assert.equal(ok(await s.anonymous.view("book.catalogue")).items.length, 2);

  const removed = ok(await s.admin.command("book.remove", { book_id: emma.id }));
  assert.equal(removed.invalidates.includes("copy.list"), true);
  assert.equal(removed.invalidates.includes("reservation.list"), true);
  assert.equal(ok(await s.anonymous.view("book.catalogue")).items.length, 1);
  assert.equal(ok(await s.librarian.view("reservation.list")).items.length, 0);
  s.t.close();
});

// --- What a handler cannot do -----------------------------------------------

test("a row that breaks an invariant or a limit is never stored", async () => {
  const s = setup({
    handlers: {
      // Forgets the time of the return.
      "loan.return": (ctx) => {
        ctx.tx.Loan.update(ctx.target.id, { status: "returned" });
        return { late_days: 0, fine: null };
      },
      // Pays more than the fine, without checking.
      "fine.pay": (ctx) => {
        ctx.tx.Fine.update(ctx.target.id, { paid: ctx.input.amount });
        return { remaining: "0.00", status: "unpaid" };
      },
      // Counts renewals without a limit.
      "loan.renew": (ctx) => {
        const loan = ctx.tx.Loan.update(ctx.target.id, { renewals: 3 });
        return { due_on: loan.due_on, renewals: loan.renewals };
      },
    },
  });
  const book = s.book("Dune");
  s.copy(book.id, "B0001");
  const { loan_id } = await lend(s, "B0001");
  const fine = s.t.seed("Fine", {
    loan_id,
    member_id: s.members.mia.id,
    amount: "2.00",
    reason: "Late",
  });

  failed(await s.librarian.command("loan.return", { loan_id }), "InvariantViolation");
  failed(
    await s.librarian.command("fine.pay", {
      fine_id: fine.id,
      amount: "2.01",
      expected_version: 1,
    }),
    "InvariantViolation",
  );
  failed(
    await s.librarian.command("loan.renew", { loan_id, expected_version: 1 }),
    "ConstraintViolation",
  );
  const loan = ok(await s.mia.view("loan.get", { params: { loan_id } })).items[0]!;
  assert.deepEqual([loan.status, loan.renewals, loan.version], ["active", 0, 1]);
  s.t.close();
});

test("a handler that goes outside what the command declares is an InternalError", async () => {
  const s = setup({
    handlers: {
      // copy.withdraw may only change the status.
      "copy.withdraw": (ctx) => {
        (ctx.tx.Copy as any).update(ctx.target.id, { status: "withdrawn", barcode: "HACKED" });
      },
      // reservation.cancel declares no output and no error.
      "reservation.cancel": (ctx) => {
        (ctx as any).fail("NotDeclared");
      },
      // The output lacks due_on.
      "loan.checkout": () => ({ loan_id: "x" }) as never,
    },
  });
  const book = s.book("Dune");
  const copy = s.copy(book.id, "B0001");
  const reservation = ok(
    await s.mia.command("reservation.place", { book_id: book.id, branch_id: s.main.id }),
  );

  const a = failed(
    await s.librarian.command("copy.withdraw", { copy_id: copy.id, expected_version: 1 }),
    "InternalError",
  );
  assert.equal(a.status, 500);
  assert.equal(a.detail.includes("barcode"), false, "the answer does not say what happened");
  failed(
    await s.mia.command("reservation.cancel", { reservation_id: reservation.data.reservation_id }),
    "InternalError",
  );
  failed(
    await s.kiosk.command(
      "loan.checkout",
      { barcode: "B0001", card_number: "M000001" },
      { idempotencyKey: "z" },
    ),
    "InternalError",
  );
  const copies = ok(await s.anonymous.view("copy.list", { params: { book_id: book.id } }));
  assert.deepEqual(
    copies.items.map((c) => [c.barcode, c.status]),
    [["B0001", "available"]],
  );
  s.t.close();
});

test("copy.withdraw: only an available copy, with the version the caller saw", async () => {
  const s = setup();
  const book = s.book("Dune");
  const copy = s.copy(book.id, "B0001");
  failed(
    await s.mia.command("copy.withdraw", { copy_id: copy.id, expected_version: 1 }),
    "Forbidden",
  );
  failed(
    await s.librarian.command("copy.withdraw", { copy_id: copy.id, expected_version: 2 }),
    "VersionConflict",
  );
  ok(await s.librarian.command("copy.withdraw", { copy_id: copy.id, expected_version: 1 }));
  // Withdrawn is the end: the command forbids every status but available.
  failed(
    await s.librarian.command("copy.withdraw", { copy_id: copy.id, expected_version: 2 }),
    "Forbidden",
  );
  failed(
    await s.kiosk.command(
      "loan.checkout",
      { barcode: "B0001", card_number: "M000001" },
      { idempotencyKey: "w" },
    ),
    "Forbidden",
  );
  assert.deepEqual(ok(await s.anonymous.view("book.catalogue")).items[0]!.copies, []);
  s.t.close();
});

test("the protocol: unknown addresses, methods and bodies", async () => {
  const s = setup();
  const call = async (method: string, path: string, body?: string, type = "application/json") => {
    const reply = await s.t.app.call({
      method,
      path,
      headers: { "content-type": type },
      ...(body === undefined ? {} : { body: Buffer.from(body) }),
    });
    return [reply.status, (reply.json as { code?: string } | undefined)?.code];
  };
  assert.deepEqual(await call("POST", "/views/book.nothing", "{}"), [404, "UnknownOperation"]);
  assert.deepEqual(await call("GET", "/views/book.catalogue"), [405, "MethodNotAllowed"]);
  assert.deepEqual(await call("POST", "/views/book.catalogue", "[]"), [400, "BadRequest"]);
  assert.deepEqual(await call("POST", "/views/book.catalogue", "{", "application/json"), [
    400,
    "BadRequest",
  ]);
  assert.deepEqual(await call("POST", "/views/book.catalogue", "{}", "text/plain"), [
    415,
    "UnsupportedMediaType",
  ]);
  assert.deepEqual(await call("POST", "/views/book.catalogue", '{"page":2}'), [
    422,
    "ValidationError",
  ]);
  s.t.close();
});

// --- Rules of the standard that are easy to get wrong -------------------------

test("a filter and a sort see a hidden e-mail as nothing", async () => {
  const s = setup();
  // Mia may read her own e-mail only. Searching for Ole's finds nothing.
  const found = ok(await s.mia.view("user.list", { params: { email: "ole@example.com" } }));
  assert.deepEqual(found.items, []);
  const own = ok(await s.mia.view("user.list", { params: { email: "mia@example.com" } }));
  assert.deepEqual(
    own.items.map((u) => u.name),
    ["Mia"],
  );
  assert.equal(
    ok(await s.librarian.view("user.list", { params: { email: "ole@example.com" } })).items.length,
    1,
  );
  // Sorted by e-mail, the only one she can read comes first in both directions.
  for (const dir of ["asc", "desc"] as const) {
    const names: string[] = [];
    let cursor: string | undefined;
    do {
      const page = ok(
        await s.mia.view("user.list", {
          sort_by: [{ field: "email", dir }],
          limit: 2,
          ...(cursor ? { cursor } : {}),
        }),
      );
      names.push(...page.items.map((u) => u.name));
      cursor = page.page_info.next_cursor ?? undefined;
      // A cursor can be read by the caller, and must not hold an e-mail she cannot read.
      if (cursor) {
        const text = Buffer.from(cursor, "base64url").toString("utf8") + cursor;
        assert.equal(/ole@|lars@|ada@|kiosk@/.test(text), false, text);
      }
    } while (cursor);
    assert.equal(names[0], "Mia", dir);
    assert.equal(names.length, 5);
    assert.equal(new Set(names).size, 5);
  }
  failed(await s.mia.view("user.list", { params: { email: "not an email" } }), "ValidationError");
  s.t.close();
});

test("related rows in a view follow the caller: includes and exists", async () => {
  const s = setup();
  const dune = s.book("Dune");
  const emma = s.book("Emma");
  ok(await s.mia.command("reservation.place", { book_id: dune.id, branch_id: s.main.id }));
  ok(await s.ole.command("reservation.place", { book_id: dune.id, branch_id: s.main.id }));
  ok(await s.ole.command("reservation.place", { book_id: emma.id, branch_id: s.main.id }));

  const reservations = async (caller: Setup["mia"]) =>
    ok(await caller.view("book.get", { params: { book_id: dune.id } })).items[0]!.reservations
      .length;
  assert.equal(await reservations(s.anonymous), 0);
  assert.equal(await reservations(s.mia), 1);
  assert.equal(await reservations(s.librarian), 2);
  assert.equal(await reservations(s.kiosk), 0);

  const reserved = async (caller: Setup["mia"]) =>
    ok(await caller.view("book.reserved", { sort_by: [{ field: "title", dir: "asc" }] })).items.map(
      (b) => b.title,
    );
  assert.deepEqual(await reserved(s.mia), ["Dune"]);
  assert.deepEqual(await reserved(s.ole), ["Dune", "Emma"]);
  assert.deepEqual(await reserved(s.librarian), ["Dune", "Emma"]);
  const gus = s.t.seed("User", { name: "Gus", email: "gus@example.com" });
  assert.deepEqual(await reserved(s.t.as({ id: gus.id, role: "member", client: "web" })), []);
  s.t.close();
});

test("values are stored and compared in their canonical form", async () => {
  const s = setup();
  const dune = s.book("Dune");
  s.book("Emma", "Jane Austen", { genre_id: s.genres.crime });
  s.copy(dune.id, "B0001");
  // A uuid is lower case.
  const upper = ok(
    await s.anonymous.view("book.get", { params: { book_id: dune.id.toUpperCase() } }),
  );
  assert.equal(upper.items.length, 1);
  // A list of options, and an empty list.
  const both = ok(
    await s.anonymous.view("book.catalogue", {
      params: { genre_ids: [s.genres.crime, s.genres.fiction] },
    }),
  );
  assert.equal(both.items.length, 2);
  const one = ok(
    await s.anonymous.view("book.catalogue", { params: { genre_ids: [s.genres.crime] } }),
  );
  assert.deepEqual(
    one.items.map((b) => b.title),
    ["Emma"],
  );
  assert.equal(
    ok(await s.anonymous.view("book.catalogue", { params: { genre_ids: [] } })).items.length,
    0,
    "in an empty list is false",
  );
  failed(
    await s.anonymous.view("book.catalogue", { params: { genre_ids: [null] as never } }),
    "ValidationError",
  );

  // A timestamp with a time zone becomes UTC with milliseconds.
  const { loan_id } = await lend(s, "B0001");
  for (const bad of ["2026-03-02T10:00:00", "2026-03-02", "2026-03-02T23:59:60Z", 1772445600000]) {
    failed(
      await s.librarian.command("loan.return", { loan_id, returned_at: bad as never }),
      "ValidationError",
    );
  }
  ok(
    await s.librarian.command("loan.return", {
      loan_id,
      returned_at: "2026-03-02T12:30:00.123456+02:00",
    }),
  );
  const loan = ok(await s.mia.view("loan.get", { params: { loan_id } })).items[0]!;
  assert.equal(loan.returned_at, "2026-03-02T10:30:00.123Z");

  // The length of a text is counted in code points.
  ok(await s.admin.command("branch.create", { name: "😀".repeat(80), address: "x" }));
  failed(
    await s.admin.command("branch.create", { name: "😀".repeat(81), address: "x" }),
    "ValidationError",
  );
  failed(
    await s.admin.command("branch.create", { name: "a\u0000b", address: "x" }),
    "ValidationError",
  );
  failed(
    await s.admin.command("branch.create", { name: "\ud83d", address: "x" }),
    "ValidationError",
  );
  // Not trimmed: these are two names.
  ok(await s.admin.command("branch.create", { name: "North", address: "x" }));
  ok(await s.admin.command("branch.create", { name: "North ", address: "x" }));
  // A decimal has at most 18 digits in total.
  ok(
    await s.admin.command("branch.create", {
      name: "Rich",
      address: "x",
      daily_fine: "9999999999999999.99",
    }),
  );
  failed(
    await s.admin.command("branch.create", {
      name: "Richer",
      address: "x",
      daily_fine: "99999999999999999.99",
    }),
    "ValidationError",
  );
  const rich = ok(
    await s.anonymous.view("branch.list", { sort_by: [{ field: "name", dir: "desc" }] }),
  ).items.find((b) => b.name === "Rich");
  assert.equal(rich?.daily_fine, "9999999999999999.99");
  s.t.close();
});

test("an Idempotency-Key: equal inputs are equal in canonical form, and two at once", async () => {
  const s = setup();
  const book = s.book("Dune");
  s.copy(book.id, "B0001");
  const { loan_id } = await lend(s, "B0001");
  const fine = s.t.seed("Fine", {
    loan_id,
    member_id: s.members.mia.id,
    amount: "1.00",
    reason: "Late",
  });
  const pay = (amount: string, key: string) =>
    s.librarian.command(
      "fine.pay",
      { fine_id: fine.id.toUpperCase(), amount, expected_version: 1 },
      { idempotencyKey: key },
    );
  const first = ok(await pay("0.1", "pay-1"));
  // "0.10" is the same value as "0.1", so this is the same request.
  const again = ok(await pay("0.10", "pay-1"));
  assert.deepEqual(again.data, first.data);
  failed(await pay("0.11", "pay-1"), "IdempotencyKeyReused");
  assert.equal(ok(await s.mia.view("fine.list")).items[0]!.paid, "0.10");

  // The same key twice at once: both get the answer of the one that ran, or one is told to wait.
  s.copy(book.id, "B0002");
  const input = { barcode: "B0002", card_number: "M000002" };
  const replies = await Promise.all([
    s.kiosk.command("loan.checkout", input, { idempotencyKey: "twice" }),
    s.kiosk.command("loan.checkout", input, { idempotencyKey: "twice" }),
  ]);
  const went = replies.filter((r) => r.ok);
  assert.equal(went.length >= 1, true);
  for (const r of replies) if (!r.ok) assert.equal(r.code, "IdempotencyConflict");
  assert.equal(
    ok(await s.ole.view("loan.list", { count: true })).page_info.total,
    1,
    "one loan was made",
  );
  s.t.close();
});
