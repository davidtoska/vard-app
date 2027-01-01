import { field, fixed, group, interfaceFor, link, output, param, screen, text } from "vard-ui-spec";
import { type Service, service } from "./service.ts";

// The web client of the library, for members and staff. The service decides who may do what:
// a member who opens a screen for the staff gets the answer of the service.

const ui = interfaceFor<Service>(service);

const branches = ui.options("branch.list", { value: "id", label: "name" });

export default ui.define({
  interface: {
    id: "library_web",
    name: "Library",
    version: "1.0.0",
    description: "The catalogue, loans, members and fines.",
  },
  client: "web",
  languages: ["en", "nb"],
  start: "books",
  navigation: [
    { screen: "books", label: { en: "Catalogue", nb: "Katalog" }, icon: "search" },
    { screen: "loans", label: { en: "Loans", nb: "Lån" }, icon: "list" },
    { screen: "reservations", label: { en: "Reservations", nb: "Reservasjoner" }, icon: "time" },
    { screen: "members", label: { en: "Members", nb: "Medlemmer" }, icon: "users" },
    { screen: "fines", label: { en: "Fines", nb: "Gebyrer" }, icon: "warning" },
  ],
  enums: {
    CopyStatus: {
      available: { en: "Available", nb: "Ledig" },
      on_loan: { en: "On loan", nb: "Utlånt" },
      withdrawn: { en: "Withdrawn", nb: "Kassert" },
    },
    LoanStatus: {
      active: { en: "Active", nb: "Aktivt" },
      returned: { en: "Returned", nb: "Levert" },
      lost: { en: "Lost", nb: "Tapt" },
    },
    ReservationStatus: {
      waiting: { en: "Waiting", nb: "Venter" },
      fulfilled: { en: "Fulfilled", nb: "Hentet" },
      cancelled: { en: "Cancelled", nb: "Avbestilt" },
    },
    FineStatus: {
      unpaid: { en: "Unpaid", nb: "Ubetalt" },
      paid: { en: "Paid", nb: "Betalt" },
      waived: { en: "Waived", nb: "Ettergitt" },
    },
  },
  screens: [
    screen("books", {
      title: { en: "Catalogue", nb: "Katalog" },
      show: group([
        text(
          {
            en: "Search the books of the library. Open a book to see its copies.",
            nb: "Søk i bibliotekets bøker. Åpne en bok for å se eksemplarene.",
          },
          { tone: "muted" },
        ),
        ui.list("book.catalogue", {
          filters: ["q", "author", "genre_id", "published_after"],
          columns: [
            { field: "title", label: { en: "Title", nb: "Tittel" } },
            { field: "author", label: { en: "Author", nb: "Forfatter" } },
            { field: "genre.label", label: { en: "Genre", nb: "Sjanger" } },
            { field: "published_on", label: { en: "Published", nb: "Utgitt" } },
            { field: "cover", label: { en: "Cover", nb: "Omslag" } },
          ],
          sort: ["title", { field: "published_on", dir: "desc" }],
          layout: "cards",
          open: { screen: "book", params: { book_id: field("id") } },
          empty: { en: "No books match.", nb: "Ingen bøker passer." },
        }),
        link({ en: "Add a book", nb: "Legg til en bok" }, { screen: "book_new" }, { icon: "add" }),
      ]),
    }),

    screen("book", {
      title: { en: "Book", nb: "Bok" },
      params: { book_id: "uuid" },
      show: group(
        [
          group(
            [
              ui.detail("book.get", {
                params: { book_id: param("book_id") },
                fields: [
                  "title",
                  "author",
                  "isbn",
                  { field: "genre.label", label: { en: "Genre", nb: "Sjanger" } },
                  { field: "published_on", label: { en: "Published", nb: "Utgitt" } },
                  "summary",
                  "cover",
                ],
                actions: [
                  ui.form("reservation.place", {
                    title: { en: "Reserve", nb: "Reserver" },
                    fields: [
                      {
                        input: "branch_id",
                        label: { en: "Pick up at", nb: "Hentes på" },
                        options: branches,
                      },
                    ],
                    values: { book_id: field("id") },
                    submit: { en: "Reserve", nb: "Reserver" },
                    emphasis: "primary",
                    after: { screen: "reservations" },
                  }),
                  ui.form("book.setCover", {
                    title: { en: "Cover", nb: "Omslag" },
                    fields: [
                      {
                        input: "cover",
                        help: { en: "A PNG or JPEG picture.", nb: "Et bilde i PNG eller JPEG." },
                      },
                    ],
                    values: { book_id: field("id") },
                  }),
                  ui.action("book.remove", {
                    label: { en: "Remove the book", nb: "Fjern boken" },
                    icon: "delete",
                    values: { book_id: field("id") },
                    confirm: {
                      en: "Remove the book, its copies and its reservations?",
                      nb: "Fjerne boken, eksemplarene og reservasjonene?",
                    },
                    emphasis: "danger",
                    after: "back",
                  }),
                ],
                missing: { en: "This book is gone.", nb: "Denne boken finnes ikke lenger." },
              }),
            ],
            { title: { en: "About", nb: "Om boken" } },
          ),
          group(
            [
              ui.list("copy.list", {
                params: { book_id: param("book_id") },
                filters: ["status"],
                columns: [
                  "barcode",
                  "status",
                  { field: "branch.name", label: { en: "Branch", nb: "Filial" } },
                  { field: "shelf_note", label: { en: "Shelf note", nb: "Hyllenotat" } },
                ],
                sort: ["barcode"],
                density: "compact",
                rowActions: [
                  ui.action("copy.withdraw", {
                    label: { en: "Withdraw", nb: "Kasser" },
                    icon: "archive",
                    values: { copy_id: field("id"), expected_version: field("version") },
                    confirm: { en: "Withdraw this copy?", nb: "Kassere dette eksemplaret?" },
                  }),
                ],
                empty: { en: "No copies.", nb: "Ingen eksemplarer." },
              }),
              ui.form("copy.add", {
                title: { en: "New copy", nb: "Nytt eksemplar" },
                fields: [
                  "barcode",
                  {
                    input: "branch_id",
                    label: { en: "Branch", nb: "Filial" },
                    options: branches,
                  },
                  { input: "shelf_note", label: { en: "Shelf note", nb: "Hyllenotat" } },
                ],
                values: { book_id: param("book_id") },
                submit: { en: "Add", nb: "Legg til" },
              }),
            ],
            { title: { en: "Copies", nb: "Eksemplarer" }, layout: "columns" },
          ),
        ],
        { layout: "tabs" },
      ),
    }),

    screen("book_new", {
      title: { en: "New book", nb: "Ny bok" },
      show: group([
        ui.form("book.create", {
          fields: [
            { input: "isbn", label: "ISBN", help: { en: "13 digits.", nb: "13 siffer." } },
            { input: "title", label: { en: "Title", nb: "Tittel" } },
            { input: "author", label: { en: "Author", nb: "Forfatter" } },
            { input: "genre_id", label: { en: "Genre", nb: "Sjanger" } },
            { input: "published_on", label: { en: "Published", nb: "Utgitt" } },
            { input: "summary", label: { en: "Summary", nb: "Sammendrag" } },
          ],
          submit: { en: "Create", nb: "Opprett" },
          emphasis: "primary",
          after: { screen: "book", params: { book_id: output("book_id") } },
        }),
        link(
          { en: "Back to the catalogue", nb: "Tilbake til katalogen" },
          { screen: "books" },
          {
            icon: "back",
          },
        ),
      ]),
    }),

    screen("loans", {
      title: { en: "Loans", nb: "Lån" },
      show: group([
        ui.form("loan.checkout", {
          title: { en: "Lend a copy", nb: "Lån ut et eksemplar" },
          fields: [
            { input: "barcode", label: { en: "Barcode", nb: "Strekkode" } },
            { input: "card_number", label: { en: "Card number", nb: "Kortnummer" } },
          ],
          submit: { en: "Lend", nb: "Lån ut" },
          emphasis: "primary",
          after: { screen: "loan", params: { loan_id: output("loan_id") } },
        }),
        ui.list("loan.list", {
          filters: ["status", "due_before"],
          columns: [
            { field: "copy.book.title", label: { en: "Book", nb: "Bok" } },
            { field: "copy.barcode", label: { en: "Barcode", nb: "Strekkode" } },
            { field: "member.card_number", label: { en: "Card", nb: "Kort" } },
            "status",
            { field: "due_on", label: { en: "Due", nb: "Frist" } },
            "renewals",
          ],
          sort: ["due_on"],
          open: { screen: "loan", params: { loan_id: field("id") } },
          rowActions: [
            ui.action("loan.renew", {
              label: { en: "Renew", nb: "Forny" },
              icon: "refresh",
              values: { loan_id: field("id"), expected_version: field("version") },
            }),
          ],
          empty: { en: "No loans.", nb: "Ingen lån." },
        }),
      ]),
    }),

    screen("loan", {
      title: { en: "Loan", nb: "Lån" },
      params: { loan_id: "uuid" },
      show: ui.detail("loan.get", {
        params: { loan_id: param("loan_id") },
        fields: [
          { field: "copy.book.title", label: { en: "Book", nb: "Bok" } },
          { field: "copy.barcode", label: { en: "Barcode", nb: "Strekkode" } },
          { field: "member.card_number", label: { en: "Card", nb: "Kort" } },
          "status",
          { field: "loaned_at", label: { en: "Lent", nb: "Utlånt" } },
          { field: "due_on", label: { en: "Due", nb: "Frist" } },
          { field: "returned_at", label: { en: "Returned", nb: "Levert" } },
          "renewals",
        ],
        actions: [
          ui.action("loan.renew", {
            label: { en: "Renew", nb: "Forny" },
            icon: "refresh",
            values: { loan_id: field("id"), expected_version: field("version") },
          }),
          ui.form("loan.return", {
            title: { en: "Return", nb: "Lever" },
            fields: [
              {
                input: "returned_at",
                label: { en: "Came back", nb: "Kom tilbake" },
                help: { en: "Leave it empty for now.", nb: "La stå tomt for nå." },
              },
            ],
            values: { loan_id: field("id") },
            submit: { en: "Return", nb: "Lever" },
            after: "back",
          }),
          link(
            { en: "The member", nb: "Medlemmet" },
            { screen: "member", params: { member_id: field("member_id") } },
            { icon: "user" },
          ),
        ],
        missing: { en: "There is no such loan.", nb: "Lånet finnes ikke." },
      }),
    }),

    screen("reservations", {
      title: { en: "Reservations", nb: "Reservasjoner" },
      show: ui.list("reservation.list", {
        filters: ["status"],
        columns: [
          { field: "book.title", label: { en: "Book", nb: "Bok" } },
          { field: "branch.name", label: { en: "Pick up at", nb: "Hentes på" } },
          { field: "member.card_number", label: { en: "Card", nb: "Kort" } },
          "status",
          { field: "reserved_at", label: { en: "Reserved", nb: "Reservert" } },
        ],
        sort: [{ field: "reserved_at", dir: "desc" }],
        rowActions: [
          ui.action("reservation.cancel", {
            label: { en: "Cancel", nb: "Avbestill" },
            icon: "close",
            values: { reservation_id: field("id") },
            confirm: { en: "Cancel the reservation?", nb: "Avbestille reservasjonen?" },
            emphasis: "danger",
          }),
        ],
        empty: { en: "No reservations.", nb: "Ingen reservasjoner." },
      }),
    }),

    screen("members", {
      title: { en: "Members", nb: "Medlemmer" },
      show: group(
        [
          ui.list("member.list", {
            filters: ["card_number", "blocked"],
            columns: [
              { field: "card_number", label: { en: "Card", nb: "Kort" } },
              { field: "user.name", label: { en: "Name", nb: "Navn" } },
              { field: "user.email", label: { en: "E-mail", nb: "E-post" } },
              { field: "joined_on", label: { en: "Joined", nb: "Innmeldt" } },
              { field: "blocked", label: { en: "Blocked", nb: "Sperret" } },
            ],
            sort: ["card_number"],
            open: { screen: "member", params: { member_id: field("id") } },
          }),
          ui.form("member.register", {
            title: { en: "New member", nb: "Nytt medlem" },
            fields: [
              {
                input: "user_id",
                label: { en: "User", nb: "Bruker" },
                options: ui.options("user.list", { value: "id", label: "name" }),
              },
              {
                input: "card_number",
                label: { en: "Card number", nb: "Kortnummer" },
                help: { en: "M and six digits.", nb: "M og seks siffer." },
              },
              {
                input: "max_loans",
                label: { en: "Loans at a time", nb: "Lån om gangen" },
                initial: fixed(3),
              },
            ],
            submit: { en: "Register", nb: "Meld inn" },
            after: { screen: "member", params: { member_id: output("member_id") } },
          }),
        ],
        { layout: "columns" },
      ),
    }),

    screen("member", {
      title: { en: "Member", nb: "Medlem" },
      params: { member_id: "uuid" },
      show: group(
        [
          group(
            [
              ui.detail("member.get", {
                params: { member_id: param("member_id") },
                fields: [
                  { field: "card_number", label: { en: "Card", nb: "Kort" } },
                  { field: "user.name", label: { en: "Name", nb: "Navn" } },
                  { field: "joined_on", label: { en: "Joined", nb: "Innmeldt" } },
                  { field: "max_loans", label: { en: "Loans at a time", nb: "Lån om gangen" } },
                  { field: "blocked", label: { en: "Blocked", nb: "Sperret" } },
                  { field: "staff_notes", label: { en: "Staff notes", nb: "Interne notater" } },
                ],
                actions: [
                  ui.form("member.update", {
                    title: { en: "Change", nb: "Endre" },
                    fields: [
                      {
                        input: "max_loans",
                        label: { en: "Loans at a time", nb: "Lån om gangen" },
                        initial: field("max_loans"),
                      },
                      {
                        input: "blocked",
                        label: { en: "Blocked", nb: "Sperret" },
                        initial: field("blocked"),
                      },
                      {
                        input: "staff_notes",
                        label: { en: "Staff notes", nb: "Interne notater" },
                        initial: field("staff_notes"),
                      },
                    ],
                    values: { member_id: field("id"), expected_version: field("version") },
                    submit: { en: "Save", nb: "Lagre" },
                  }),
                ],
                missing: { en: "There is no such member.", nb: "Medlemmet finnes ikke." },
              }),
            ],
            { title: { en: "Profile", nb: "Profil" } },
          ),
          group(
            [
              ui.list("loan.list", {
                params: { member_id: param("member_id"), status: fixed("active") },
                columns: [
                  { field: "copy.book.title", label: { en: "Book", nb: "Bok" } },
                  { field: "due_on", label: { en: "Due", nb: "Frist" } },
                ],
                sort: ["due_on"],
                open: { screen: "loan", params: { loan_id: field("id") } },
                empty: { en: "Nothing on loan.", nb: "Ingen lån." },
              }),
            ],
            { title: { en: "On loan", nb: "Utlånt" } },
          ),
          group(
            [
              ui.list("fine.list", {
                id: "member_fines",
                params: { member_id: param("member_id") },
                filters: ["status"],
                columns: ["amount", "paid", "status", "reason"],
                sort: [{ field: "created_at", dir: "desc" }],
                rowActions: [
                  ui.form("fine.pay", {
                    fields: [
                      {
                        input: "amount",
                        label: { en: "Pay", nb: "Betal" },
                        initial: field("amount"),
                      },
                    ],
                    values: { fine_id: field("id"), expected_version: field("version") },
                    submit: { en: "Pay", nb: "Betal" },
                  }),
                ],
                empty: { en: "No fines.", nb: "Ingen gebyrer." },
              }),
            ],
            { title: { en: "Fines", nb: "Gebyrer" } },
          ),
        ],
        { layout: "tabs" },
      ),
    }),

    screen("fines", {
      title: { en: "Fines", nb: "Gebyrer" },
      show: group([
        text({ en: "Choose which fines to see.", nb: "Velg hvilke gebyrer du vil se." }),
        link(
          { en: "Unpaid", nb: "Ubetalte" },
          { screen: "fines_by_status", params: { status: fixed("unpaid") } },
          { icon: "warning" },
        ),
        link(
          { en: "Paid", nb: "Betalte" },
          { screen: "fines_by_status", params: { status: fixed("paid") } },
          { icon: "check" },
        ),
        link(
          { en: "Waived", nb: "Ettergitte" },
          { screen: "fines_by_status", params: { status: fixed("waived") } },
        ),
      ]),
    }),

    screen("fines_by_status", {
      title: { en: "Fines", nb: "Gebyrer" },
      params: { status: "FineStatus" },
      show: group([
        ui.list("fine.list", {
          params: { status: param("status") },
          filters: ["min_amount"],
          columns: [
            { field: "member.card_number", label: { en: "Card", nb: "Kort" } },
            { field: "amount", label: { en: "Amount", nb: "Beløp" } },
            { field: "paid", label: { en: "Paid", nb: "Betalt" } },
            { field: "reason", label: { en: "Reason", nb: "Grunn" } },
            { field: "settled_at", label: { en: "Settled", nb: "Gjort opp" } },
          ],
          sort: [{ field: "amount", dir: "desc" }],
          rowActions: [
            ui.action("fine.waive", {
              label: { en: "Waive", nb: "Ettergi" },
              values: { fine_id: field("id") },
              confirm: { en: "Waive this fine?", nb: "Ettergi dette gebyret?" },
              emphasis: "danger",
            }),
          ],
          empty: { en: "No fines.", nb: "Ingen gebyrer." },
        }),
        link({ en: "All kinds", nb: "Alle typer" }, { screen: "fines" }, { icon: "back" }),
      ]),
    }),
  ],
});
