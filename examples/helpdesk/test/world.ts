import { createTestApp, ok, type TestOptions } from "../gen/testing.ts";
import type { ClientName, MemberRole, Role } from "../gen/types.ts";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/**
 * Two organizations with staff and customers, and one ticket in each.
 *
 * acme:   sue (supervisor), ann (agent), bot (the assistant), cat and carl (customers)
 * globex: bob (agent), gus (customer)
 * root is an admin and a member of nothing. nomad is an agent and a member of nothing.
 */
export function world(options: TestOptions & { clock?: { now: string } } = {}) {
  const sent: Mail[] = [];
  const clock = options.clock ?? { now: "2026-06-01T12:00:00.000Z" };
  const t = createTestApp({
    now: () => clock.now,
    ports: {
      Mail: {
        sendMail: (mail) => {
          sent.push(mail);
          return { accepted: true };
        },
      },
    },
    ...options,
  });

  const user = (name: string) =>
    t.seed("User", { name, email: `${name.toLowerCase()}@example.com` });
  const people = {
    root: user("Root"),
    sue: user("Sue"),
    ann: user("Ann"),
    bot: user("Bot"),
    cat: user("Cat"),
    carl: user("Carl"),
    bob: user("Bob"),
    gus: user("Gus"),
    nomad: user("Nomad"),
  };
  const acme = t.seed("Organization", {
    name: "Acme",
    slug: "acme",
    ticket_prefix: "AC",
    notify_email: "desk@acme.example",
  });
  const globex = t.seed("Organization", { name: "Globex", slug: "globex", ticket_prefix: "GX" });
  const join = (organization_id: string, user_id: string, member_role: MemberRole) =>
    t.seed("Membership", { organization_id, user_id, member_role });
  join(acme.id, people.sue.id, "supervisor");
  join(acme.id, people.ann.id, "agent");
  join(acme.id, people.bot.id, "agent");
  const catMembership = join(acme.id, people.cat.id, "customer");
  join(acme.id, people.carl.id, "customer");
  join(globex.id, people.bob.id, "agent");
  join(globex.id, people.gus.id, "customer");

  const as = (who: keyof typeof people, role: Role, client: ClientName) =>
    t.as({ id: people[who].id, role, client });
  const callers = {
    root: as("root", "admin", "web"),
    sue: as("sue", "supervisor", "web"),
    ann: as("ann", "agent", "web"),
    bot: as("bot", "agent", "assistant"),
    cat: as("cat", "customer", "portal"),
    catOnWeb: as("cat", "customer", "web"),
    carl: as("carl", "customer", "portal"),
    bob: as("bob", "agent", "web"),
    gus: as("gus", "customer", "portal"),
    nomad: as("nomad", "agent", "web"),
    nobody: t.as(null),
  };

  let keys = 0;
  /** Opens a ticket as a customer through the portal, and gives its id. */
  const open = async (
    who: "cat" | "carl" | "gus",
    organization_id: string,
    title: string,
    more: { priority?: number; due_at?: string | null; category_id?: string } = {},
  ) => {
    const reply = ok(
      await callers[who].command(
        "ticket.open",
        { organization_id, title, channel: "web", body: `About: ${title}`, ...more },
        { idempotencyKey: `open-${++keys}` },
      ),
    );
    return reply.data;
  };

  return { t, clock, sent, people, acme, globex, catMembership, callers, open, as };
}

/** A small PNG: the signature and some bytes. */
export const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
export const PDF = new TextEncoder().encode("%PDF-1.4 not really");
