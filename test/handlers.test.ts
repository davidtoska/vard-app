// What a handler can ask for, and what it is told when it asks for something else.
import assert from "node:assert/strict";
import { test } from "node:test";
import { start, typesSay } from "./depot.ts";

/** Runs the work as the handler of a command that may read bookings. */
async function probe(work: (tx: any) => unknown) {
  let answer: unknown;
  const s = start({
    handlers: {
      "booking.probe": ({ tx }) => {
        answer = work(tx);
      },
    },
  });
  await s.app.system((tx) => {
    const at = (hour: number) => `2027-03-01T${String(hour).padStart(2, "0")}:00:00Z`;
    const add = (room: string, from: number, to: number | null, more: object) =>
      tx.Booking.create({ room, starts_at: at(from), ends_at: to && at(to), ...more });
    add("a", 9, 10, { price: "9.50", seats: 2, day: "2027-03-01", extra: { ne: 1 } });
    add("b", 10, 12, { price: "10.00", seats: 10, status: "held", paid: true });
    add("c", 12, 13, { status: "gone" });
    add("d", 13, null, { price: "-1.00" });
  });
  const reply = await s.post("/commands/booking.probe");
  return { status: reply.status, answer, said: s.logged.join("\n") };
}

test("find, count and sum take ranges, lists and what a value is not", async () => {
  const rooms = (rows: any[]) => rows.map((row) => row.room).join("");
  const { answer, said } = await probe(({ Booking }) => ({
    // What overlaps 09:30 to 12:00: the one that starts at 12:00 does not.
    overlap: rooms(
      Booking.find({
        starts_at: { lt: "2027-03-01T12:00:00Z" },
        ends_at: { gt: "2027-03-01T10:30:00+01:00" },
      }),
    ),
    price: Booking.count({ price: { gte: "9.5", lte: "10" } }),
    sum: [Booking.sum("seats", { price: { gt: "0" } }), Booking.sum("price", { seats: { lt: 5 } })],
    day: Booking.count({ day: { gte: "2027-03-01", lt: "2027-04-01" } }),
    notOne: rooms(Booking.find({ status: { not: "booked" } })),
    notThese: rooms(Booking.find({ status: { not: ["booked", "held"] } })),
    notNothing: Booking.count({ status: { not: [] } }),
    // A row without a value is not any of the values, and is there only when that is asked.
    notPrice: rooms(Booking.find({ price: { not: ["9.50", "10.00"] } })),
    priced: rooms(Booking.find({ price: { not: null } })),
    both: rooms(Booking.find({ price: { not: "9.50", gt: "0" } })),
    extra: [Booking.count({ extra: { not: null } }), Booking.count({ extra: { ne: 1 } })],
    paid: rooms(Booking.find({ paid: { not: false } })),
  }));
  assert.equal(said, "");
  assert.deepEqual(answer, {
    overlap: "ab",
    price: 2,
    sum: [12, "8.50"],
    day: 1,
    notOne: "bc",
    notThese: "c",
    notNothing: 4,
    notPrice: "cd",
    priced: "abd",
    both: "b",
    extra: [1, 1],
    paid: "b",
  });
});

test("a comparison that says nothing, or cannot be made, is a mistake and never every row", async () => {
  for (const [match, said] of [
    [{ starts_at: {} }, /got nothing to compare starts_at with: \{\}/],
    [{ starts_at: new Date() }, /starts_at with: a Date\. Give the time as a text/],
    [{ status: { gt: "held" } }, /Booking\.status is BookingStatus, which has no order/],
    [{ paid: { gte: true } }, /Booking\.paid is bool, which has no order/],
    [{ seats: { not: undefined } }, /got undefined for seats\.not/],
    [{ seats: { not: ["two"] } }, /got "two" for seats/],
    [{ seats: { between: [1, 2] } }, /cannot compare seats with between/],
  ] as const) {
    const told = await probe(({ Booking }) => Booking.count(match));
    assert.equal(told.status, 500, JSON.stringify(match));
    assert.match(told.said, said);
  }
});

test("the types of a handler say what each field can be compared with", () => {
  const said = typesSay({
    "booking.probe": `import type { BookingProbeHandler } from "../../../gen/types.ts";
export const handler: BookingProbeHandler = ({ tx, now }) => {
  tx.Booking.find({ starts_at: { lt: now }, ends_at: { gt: now }, seats: { gte: 1, not: [3, 4] } });
  tx.Booking.count({ status: { not: "gone" }, paid: true, price: { lte: "1" }, extra: { not: null } });
  tx.Booking.sum("price", { status: { in: ["held"] }, day: { not: null } });
  // @ts-expect-error A number field is compared with a number.
  tx.Booking.find({ seats: { gt: "1" } });
  // @ts-expect-error An enum has no order.
  tx.Booking.find({ status: { gt: "held" } });
  // @ts-expect-error The enum has no such value.
  tx.Booking.find({ status: { not: ["lost"] } });
  // @ts-expect-error A field that always has a value is not asked for without one.
  tx.Booking.count({ seats: null });
  // @ts-expect-error A Date is not a time as the service stores it.
  tx.Booking.sum("price", { starts_at: new Date() });
};
`,
  });
  assert.equal(said, "");
});
