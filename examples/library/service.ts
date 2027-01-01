// Written by vard-ui types from the service "library" 1.0.0, for the client "web". Do not edit.
export const service = { id: "library", version: "1.0.0" } as const;

export type Service = {
  clients: "web";
  views: {
    "user.list": { params: "email"; fields: "id" | "name" | "email"; sort: "name" | "email"; relations: {} };
    "branch.list": { params: never; fields: "id" | "name" | "address" | "daily_fine" | "loan_days"; sort: "name"; relations: {} };
    "book.catalogue": { params: "q" | "author" | "genre_id" | "genre_ids" | "published_after"; fields: "id" | "isbn" | "title" | "author" | "genre_id" | "published_on" | "cover" | "genre.label" | "genre.color"; sort: "title" | "author" | "published_on" | "created_at"; relations: { "copies": "barcode" | "status" | "branch.name" } };
    "book.get": { params: "book_id"; fields: "id" | "isbn" | "title" | "author" | "genre_id" | "published_on" | "summary" | "cover" | "genre.label"; sort: never; relations: { "reservations": "status" | "reserved_at" } };
    "book.reserved": { params: never; fields: "id" | "title"; sort: "title"; relations: {} };
    "copy.list": { params: "book_id" | "status"; fields: "id" | "version" | "barcode" | "status" | "shelf_note" | "branch_id" | "branch.name"; sort: "barcode" | "status"; relations: {} };
    "member.list": { params: "card_number" | "blocked"; fields: "id" | "card_number" | "joined_on" | "blocked" | "max_loans" | "user_id" | "user.name" | "user.email"; sort: "card_number" | "joined_on"; relations: {} };
    "member.get": { params: "member_id"; fields: "id" | "version" | "card_number" | "joined_on" | "blocked" | "max_loans" | "staff_notes" | "user_id" | "user.name"; sort: never; relations: { "fines": "amount" | "paid" | "status" } };
    "loan.list": { params: "member_id" | "status" | "due_before"; fields: "id" | "version" | "status" | "loaned_at" | "due_on" | "returned_at" | "renewals" | "copy.barcode" | "copy.book.title" | "copy.book.author" | "member.card_number"; sort: "due_on" | "loaned_at" | "status"; relations: {} };
    "loan.get": { params: "loan_id"; fields: "id" | "version" | "status" | "loaned_at" | "due_on" | "returned_at" | "renewals" | "member_id" | "copy.barcode" | "copy.book.title" | "member.card_number"; sort: never; relations: {} };
    "reservation.list": { params: "status"; fields: "id" | "status" | "reserved_at" | "book.title" | "branch.name" | "member.card_number"; sort: "reserved_at"; relations: {} };
    "fine.list": { params: "member_id" | "status" | "min_amount"; fields: "id" | "version" | "amount" | "paid" | "status" | "reason" | "settled_at" | "created_at" | "member.card_number"; sort: "amount" | "created_at"; relations: {} };
  };
  commands: {
    "branch.create": { input: "name" | "address" | "daily_fine" | "loan_days"; output: "branch_id" };
    "book.create": { input: "isbn" | "title" | "author" | "genre_id" | "published_on" | "summary"; output: "book_id" };
    "book.setCover": { input: "book_id" | "cover"; output: never };
    "book.remove": { input: "book_id"; output: never };
    "copy.add": { input: "book_id" | "branch_id" | "barcode" | "shelf_note"; output: "copy_id" };
    "copy.withdraw": { input: "copy_id" | "expected_version"; output: never };
    "member.register": { input: "user_id" | "card_number" | "max_loans"; output: "member_id" };
    "member.update": { input: "member_id" | "max_loans" | "blocked" | "staff_notes" | "expected_version"; output: never };
    "loan.checkout": { input: "barcode" | "card_number"; output: "loan_id" | "due_on" };
    "loan.renew": { input: "loan_id" | "expected_version"; output: "due_on" | "renewals" };
    "loan.return": { input: "loan_id" | "returned_at"; output: "late_days" | "fine" };
    "reservation.place": { input: "book_id" | "branch_id"; output: "reservation_id" };
    "reservation.cancel": { input: "reservation_id"; output: never };
    "fine.pay": { input: "fine_id" | "amount" | "expected_version"; output: "remaining" | "status" };
    "fine.waive": { input: "fine_id"; output: never };
  };
  enums: {
    "CopyStatus": "available" | "on_loan" | "withdrawn";
    "LoanStatus": "active" | "returned" | "lost";
    "ReservationStatus": "waiting" | "fulfilled" | "cancelled";
    "FineStatus": "unpaid" | "paid" | "waived";
  };
};
