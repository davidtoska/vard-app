// Passwords: how one is stored, how it is checked, and which are refused. See docs/signing-in.md.
import { randomBytes, type ScryptOptions, scrypt, timingSafeEqual } from "node:crypto";
import { Problem } from "./util.ts";

/** What scrypt costs. It is stored with each password, so it can be raised without losing one. */
export interface Cost {
  N: number;
  r: number;
  p: number;
}

/** What a password costs from today on. One that was stored with another cost is hashed again. */
export const COST: Cost = { N: 32768, r: 8, p: 3 };

const SIZE = 32;
const MEMORY = 64 * 1024 * 1024;

export const LEAST_CHARACTERS = 12;
const MOST_BYTES = 1024;

// --- One at a time, or nearly ---------------------------------------------------------------------

// Node has four threads for scrypt, files and DNS together. Hashing must never hold all of them.
const AT_ONCE = 2;
const MAY_WAIT = 20;
let running = 0;
const waiting: (() => void)[] = [];

/** How many passwords this process has hashed. For tests: every failed sign-in must cost the same. */
export const hashed = { count: 0 };

/** There are too many passwords to hash now. */
export const busy = () =>
  new Problem(503, "Busy", "The server is busy. Try again in a moment.", undefined, undefined, {
    "Retry-After": "2",
  });

async function turn<T>(work: () => Promise<T>): Promise<T> {
  if (running < AT_ONCE) running++;
  else {
    if (waiting.length >= MAY_WAIT) throw busy();
    await new Promise<void>((go) => waiting.push(go));
  }
  try {
    return await work();
  } finally {
    // The next one takes over the place, so the number that runs is the same.
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

function derive(password: string, salt: Uint8Array, cost: Cost): Promise<Buffer> {
  return turn(() => {
    hashed.count++;
    const options: ScryptOptions = { ...cost, maxmem: MEMORY };
    return new Promise((done, fail) => {
      scrypt(password.normalize("NFKC"), salt, SIZE, options, (err, key) =>
        err ? fail(err) : done(key),
      );
    });
  });
}

// --- Stored passwords -----------------------------------------------------------------------------

/** The text that is stored: the cost, a salt of its own, and the hash. */
export async function hashPassword(password: string, cost: Cost = COST): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, cost);
  const parts = [cost.N, cost.r, cost.p, salt.toString("base64url"), key.toString("base64url")];
  return `scrypt$${parts.join("$")}`;
}

/** What nobody's password gives. It is checked when there is none, so that it takes as long. */
const NOBODY = `scrypt$${COST.N}$${COST.r}$${COST.p}$${Buffer.alloc(16).toString("base64url")}$${Buffer.alloc(SIZE).toString("base64url")}`;

/** The parts of a stored text, or null when it is damaged or asks for more than it may. */
function parts(stored: string) {
  const found = /^scrypt\$(\d{1,7})\$(\d{1,2})\$(\d{1,2})\$([\w-]{22})\$([\w-]{43})$/.exec(stored);
  if (!found) return null;
  const [N, r, p] = found.slice(1, 4).map(Number) as [number, number, number];
  const known = N >= 2 && (N & (N - 1)) === 0 && r >= 1 && p >= 1;
  // The memory scrypt takes, and the time: never more than twice and eight times what it is today.
  if (!known || 128 * N * r > MEMORY - 1024 * 1024 || N * r * p > 8 * COST.N * COST.r * COST.p) {
    return null;
  }
  return {
    cost: { N, r, p },
    salt: Buffer.from(found[4]!, "base64url"),
    key: Buffer.from(found[5]!, "base64url"),
  };
}

/**
 * Whether the password is the stored one. With none stored, or a damaged one, the answer is no,
 * and it takes as long. `old` says that it was stored with another cost than that of today.
 */
export async function checkPassword(
  password: string,
  stored: string | null,
): Promise<{ right: boolean; old: boolean }> {
  const real = stored === null ? null : parts(stored);
  const { cost, salt, key } = real ?? parts(NOBODY)!;
  const given = await derive(password, salt, cost);
  const right = timingSafeEqual(given, key) && real !== null;
  const old = cost.N !== COST.N || cost.r !== COST.r || cost.p !== COST.p;
  return { right, old };
}

// --- Which passwords are refused ------------------------------------------------------------------

/**
 * The passwords of 12 characters or more that are tried first. The short ones are too short, and
 * a pattern that repeats is found by itself. There are no rules about digits and symbols: they
 * make passwords that are hard to remember, and not hard to guess.
 */
const COMMON = new Set(
  `123456789012 1234567890123 12345678901234 123456789012345 1234567890123456 12345678910
  1234567891011 123456789101112 012345678910 0123456789012 098765432109 987654321098 9876543210987
  qwertyuiop12 qwertyuiop123 qwertyuiop1234 qwertyuiop12345 qwertyuiopas qwertyuiopasdf
  qwertyuiopasdfghjkl qwertyuiopasdfghjklzxcvbnm qwerty123456 qwerty1234567 qwerty12345678
  qwerty123456789 qwertyqwerty 1q2w3e4r5t6y 1q2w3e4r5t6y7u 1q2w3e4r5t6y7u8i 1qaz2wsx3edc
  1qaz2wsx3edc4rfv zaq12wsxcde3 asdfghjkl123 asdfghjklqwe abcdefghijkl abcdefghijklm
  abcdefghijklmnop abcdefghijklmnopqrstuvwxyz abcdefg12345 abcdefgh1234 abcd12345678 abc123456789
  a1b2c3d4e5f6 password1234 password12345 password123456 password1234567 password12345678
  password123456789 passwordpassword passord12345 passord123456 passordpassord mypassword12
  mypassword123 changeme1234 changemechangeme letmeinletmein welcome12345 welcome123456
  administrator administrator1 admin1234567 admin12345678 adminadminadmin iloveyou1234
  iloveyouiloveyou correcthorsebatterystaple`.split(/\s+/),
);

/** Why a new password is refused, or null. `names` are words that it must not be. */
export function weakness(password: string, names: (string | null | undefined)[]): string | null {
  const text = password.normalize("NFKC");
  if (Array.from(text).length < LEAST_CHARACTERS) {
    return `Must have at least ${LEAST_CHARACTERS} characters.`;
  }
  if (Buffer.byteLength(text) > MOST_BYTES) return "Is too long.";
  const plain = text.toLowerCase().trim();
  const easy =
    COMMON.has(plain) ||
    /^(.{1,4})\1+$/su.test(plain) ||
    names.some((name) => name && name.normalize("NFKC").toLowerCase().trim() === plain);
  return easy ? "Is too easy to guess." : null;
}
