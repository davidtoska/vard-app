// The content of stored files: for a handler, a port and the application itself. Over HTTP a file
// is only reached through the row it is on: see upload and download in app.ts.
import { entityFields } from "vard-format";
import type { FileInfo, Runtime } from "./runtime.ts";
import { q } from "./schema.ts";
import { own, ownMethod, uuidv7 } from "./util.ts";

/** A stored file with its content. A text is `new TextDecoder().decode(file.content)`. */
export interface FileContent extends FileInfo {
  content: Uint8Array;
}

/** A file to store. A text is stored in UTF-8. */
export interface NewFile {
  /** What it is called when it is downloaded: `invoice-12.pdf`. */
  filename: string;
  /** The type without parameters: `text/csv`. */
  content_type: string;
  content: Uint8Array | string;
}

/** The types that are known by their first bytes. What a file says it is must agree with them. */
export const SIGNATURES: [string, (b: Buffer) => boolean][] = [
  ["image/jpeg", (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))],
  ["image/png", (b) => b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))],
  ["image/gif", (b) => /^GIF8[79]a/.test(b.subarray(0, 6).toString("latin1"))],
  [
    "image/webp",
    (b) =>
      b.subarray(0, 4).toString("latin1") === "RIFF" &&
      b.subarray(8, 12).toString("latin1") === "WEBP",
  ],
  ["application/pdf", (b) => b.subarray(0, 5).toString("latin1") === "%PDF-"],
];

/** A name without a folder, and without characters that cannot be seen. */
export const isFilename = (name: string): boolean =>
  name !== "" && Array.from(name).length <= 255 && !/[/\\\p{Cc}]/u.test(name);

const idOf = (file: unknown): unknown =>
  file !== null && typeof file === "object" ? (file as { id?: unknown }).id : file;

/** Reads the files that `may` lets through. Every other id is a mistake in the one who asks. */
function reader(rt: Runtime, who: string, may: (id: string) => boolean) {
  return (file: unknown): FileContent => {
    const id = idOf(file);
    const row =
      typeof id === "string" && may(id)
        ? rt.get(`SELECT * FROM "_vard_files" WHERE "id" = :id`, { id })
        : undefined;
    if (!row) {
      throw new Error(
        `${who} cannot read the file ${JSON.stringify(id)}. It can read one that is in its input, or on a row it may read.`,
      );
    }
    const { filename, content_type, size, content } = row;
    return { id: row.id, filename, content_type, size, content };
  };
}

/** Stores a file that no row has yet, and gives the id to write to a file field. */
function createFile(rt: Runtime, now: string, file: NewFile): string {
  const wrong = (why: string) =>
    new Error(`The file ${JSON.stringify(file?.filename)} was not made: ${why}`);
  const name = file?.filename;
  if (typeof name !== "string" || !isFilename(name)) {
    throw wrong("its name must have 1 to 255 characters, and none of / and \\.");
  }
  const type = String(file.content_type).toLowerCase();
  if (!/^[\w.+-]+\/[\w.+-]+$/.test(type)) {
    throw wrong(
      `content_type is ${JSON.stringify(file.content_type)}. Write it as "text/csv", with nothing after it.`,
    );
  }
  const given = file.content as unknown;
  if (typeof given !== "string" && !(given instanceof Uint8Array)) {
    throw wrong("its content must be a text or a Uint8Array.");
  }
  const content = Buffer.from(given as Uint8Array);
  if (content.length === 0) throw wrong("it is empty.");
  const detected = SIGNATURES.find(([, test]) => test(content))?.[0];
  if (detected !== type && (detected || SIGNATURES.some(([known]) => known === type))) {
    throw wrong(`its content is ${detected ?? "something else"}, and not ${type}.`);
  }
  const id = uuidv7();
  rt.run(
    `INSERT INTO "_vard_files" ("id", "content", "filename", "content_type", "size", "created_at") VALUES (:id, :content, :name, :type, :size, :now)`,
    { id, content, name, type, size: content.length, now },
  );
  return id;
}

const fileFields = (fields: Record<string, any>) =>
  Object.keys(fields).filter((name) => fields[name].type === "file");

/**
 * `ctx.files` of a handler, which reaches as far as the command does: the files of its input, those
 * on rows it may read, and those it has made. It makes one only when it may write a file field.
 */
export function handlerFiles(
  rt: Runtime,
  now: string,
  name: string,
  input: Record<string, any>,
  reads: (entity: string) => boolean,
) {
  const { doc } = rt;
  const command = doc.commands[name];
  const reached = new Set<string>(
    fileFields(command.input ?? {}).map((field) => own(input, field)),
  );
  const may = (id: string) =>
    reached.has(id) ||
    Object.keys(doc.entities).some(
      (entity) =>
        reads(entity) &&
        fileFields(entityFields(doc, entity)).some((field) =>
          rt.get(`SELECT 1 AS "found" FROM ${q(entity)} WHERE ${q(field)} = :id LIMIT 1`, { id }),
        ),
    );
  const read = reader(rt, name, may);
  return {
    read,
    create(file: NewFile): string {
      const writes = Object.entries<any>(command.writes ?? {}).some(([entity, w]) =>
        fileFields(doc.entities[entity].fields).some(
          (field) => w.create?.includes(field) || w.update?.includes(field),
        ),
      );
      if (!writes) throw new Error(`${name} writes no file field, so it cannot make a file.`);
      const id = createFile(rt, now, file);
      reached.add(id);
      return id;
    },
  };
}

/** The files of the application itself, which reads every file as it reads every row. */
export const systemFiles = (rt: Runtime, now: string) => ({
  read: reader(rt, "The application", () => true),
  create: (file: NewFile) => createFile(rt, now, file),
});

/**
 * The ports for the application itself: after an event, when no command is waiting for them. A
 * method that takes a file is called when the file is read, and that waits for its turn: a command
 * that is running may have replaced the file, or made it, and not saved that.
 */
export const systemPorts = (rt: Runtime, now: () => string): Record<string, any> =>
  Object.fromEntries(
    // Only those of the service: src/ports.ts may still have one that was removed from it.
    Object.entries<any>(rt.doc.ports ?? {}).map(([port, { methods = {} }]) => {
      const nothing = (): never => {
        throw new Error(`${port} was called with another file than the one that was read for it.`);
      };
      const direct = callPort(rt, port, nothing);
      const calls = Object.entries<any>(methods).map(([method, def]) => {
        const fields = fileFields(def.input ?? {});
        if (fields.length === 0) return [method, direct[method]];
        const call = async (input: any) => {
          const ids = fields.map((field) => idOf(own(input, field)));
          const read = await rt.exclusive(() => {
            const { read } = systemFiles(rt, now());
            const wanted = [...new Set(ids.filter((id) => typeof id === "string"))];
            return new Map(wanted.map((id) => [id, attempt(() => read(id))]));
          });
          // One that is not there is an error for the port that reads it, and not before.
          const reader = (id: string) => (read.get(id) ?? nothing)();
          return callPort(rt, port, reader)[method]!(input);
        };
        return [method, call];
      });
      return [port, Object.fromEntries(calls)];
    }),
  );

/** Does the work now, and gives what it gave, or throws what it threw, when it is asked. */
function attempt<T>(work: () => T): () => T {
  try {
    const result = work();
    return () => result;
  } catch (err) {
    return () => {
      throw err;
    };
  }
}

/**
 * The port as the one who calls it has it: with the input only. The method also gets a reader of
 * the files that its input names, and `read` decides whether the caller itself may read them.
 */
export function callPort(
  rt: Runtime,
  port: string,
  read: (id: string) => FileContent,
): Record<string, (input: any) => unknown> {
  const given = rt.ports[port];
  if (!given) throw new Error(`The port ${port} is not set up.`);
  const methods = Object.entries<any>(rt.doc.ports[port].methods ?? {});
  return Object.fromEntries(
    methods.map(([method, def]) => [
      method,
      (input: any) => {
        const named = fileFields(def.input ?? {}).map((field) => idOf(own(input, field)));
        const files = {
          read(file: unknown): FileContent {
            const id = idOf(file);
            if (typeof id !== "string" || !named.includes(id)) {
              throw new Error(
                `${port}.${method} cannot read the file ${JSON.stringify(id)}. It can read those in its input.`,
              );
            }
            return read(id);
          },
        };
        return ownMethod(given, method)!.call(given, input, files);
      },
    ]),
  );
}
