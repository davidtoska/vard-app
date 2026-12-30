// The JSON the Studio server sends. Shared by the server, the browser code and the tests.
import type { AuthMatrixSnapshot, AuthTestInvariant } from "@srv/cli";
import type { ContractChange, DbChange, Diagnostic, SrvSpec } from "@srv/format";

export type PhaseId = "spec" | "security" | "generation" | "handlers" | "verification";

export type BlockerCode =
  | "SPEC_BUILD_FAILED"
  | "SPEC_JSON_OUT_OF_DATE"
  | "WAITING_FOR_SPEC"
  | "AUTH_TEST_FAILED"
  | "AUTH_INVARIANT_FAILED"
  | "AUTH_SNAPSHOT_MISSING"
  | "AUTH_SNAPSHOT_MISMATCH"
  | "SECURITY_REVIEW_REQUIRED"
  | "GEN_OUT_OF_DATE"
  | "HANDLER_MISSING"
  | "TYPECHECK_FAILED"
  | "TESTS_NOT_RUN"
  | "TESTS_OUT_OF_DATE"
  | "TESTS_FAILED";

export interface Blocker {
  phase: PhaseId;
  code: BlockerCode;
  message: string;
  items: string[];
  /** Only a person may clear this one. An agent must stop and ask. */
  requires_human: boolean;
}

export interface Phase {
  id: PhaseId;
  state: "ok" | "blocked";
  blockers: Blocker[];
}

export type ActionId = "build" | "gen" | "test";

export interface NextAction {
  id: ActionId | "fix_spec" | "fix_policy" | "approve" | "write_handler" | "fix_code" | "commit";
  description: string;
  /** Shell command that does the same without Studio, run from the app directory. */
  command: string | null;
  requires_human: boolean;
}

export interface BudgetLine {
  added: string[];
  limit: number;
  exceeded: boolean;
}

export interface TestRun {
  ok: boolean;
  command: string;
  passed: number | null;
  failed: number | null;
  failures: Array<{ name: string; message: string }>;
  duration_ms: number;
  finished_at: string;
  output_tail: string;
}

export interface StudioStatus {
  format: "srv-studio/1-status";
  app: { name: string; dir: string; service: string | null };
  /** The first phase that is not ok, or "done". */
  phase: PhaseId | "done";
  /** What stops the current phase. Empty when phase is "done". */
  blocked_by: Blocker[];
  next_action: NextAction;
  phases: Phase[];
  /** `null` when there is nothing committed to compare with. */
  iteration_budget: {
    base: string;
    entities: BudgetLine;
    views: BudgetLine;
    exceeded: boolean;
  } | null;
  spec: {
    warnings: Diagnostic[];
    entities: number;
    views: number;
    commands: number;
  };
  security: {
    base: string | null;
    review_id: string | null;
    snapshot: "matched" | "missing" | "mismatch" | null;
    findings: number;
    destructive: number;
    approved_in_studio: boolean;
  };
  generation: { dialect: "sqlite" | "postgres"; out_of_date: string[] };
  handlers: {
    commands: Array<{ name: string; file: string | null }>;
    typecheck: { ok: boolean; errors: string[] } | null;
  };
  verification: { last_run: TestRun | null; out_of_date: boolean };
}

export interface ChangeLine {
  kind: DbChange["kind"] | ContractChange["kind"];
  /** Where in the object, e.g. "visibility.fields.email". Empty for the object itself. */
  path: string;
  field: string | null;
  from: string | null;
  note: string | null;
  destructive: boolean;
  breaking: boolean;
  security: boolean;
}

export type ChangeSection = "entity" | "view" | "command" | "client" | "other";

/** Every change to one named thing in the spec. */
export interface ObjectChange {
  section: ChangeSection;
  name: string;
  status: "added" | "changed" | "removed";
  changes: ChangeLine[];
  before: unknown;
  after: unknown;
}

export interface DiffResponse {
  base: string | null;
  objects: ObjectChange[];
}

export interface MatrixResponse {
  review_id: string;
  matrix: AuthMatrixSnapshot["matrix"];
  /** The matrix in srv.auth-matrix.snap.json, if there is one. */
  approved: AuthMatrixSnapshot["matrix"] | null;
  invariants: AuthTestInvariant[];
}

export interface SpecResponse {
  /** "build": what spec/service.spec.ts gives now. "file": dist/srv.json, because the build fails. */
  source: "build" | "file";
  spec: SrvSpec;
}

export interface DraftResponse {
  valid: boolean;
  errors: Diagnostic[];
  warnings: Diagnostic[];
  invalidation_map: Record<string, string[]> | null;
  /** Compared with the spec on disk. Empty while the draft is invalid. */
  objects: ObjectChange[];
}

export interface PreviewUser {
  id: string;
  label: string;
  role: string;
}

export interface Persona {
  id: string;
  label: string;
  /** `null` calls without any credentials. */
  client: string | null;
  user_id: string | null;
}

export interface LookupRow {
  id: string;
  label: string;
  version: number | null;
}

export interface PreviewMeta {
  /** Changes when the preview restarts. Its data is then back to the seed. */
  run: number;
  /** The spec gen/ was generated from, which is what the preview runs. */
  spec: SrvSpec;
  /** gen/ is older than the spec, so the preview shows the previous version. */
  out_of_date: boolean;
  seed: "app" | "sample";
  users: PreviewUser[];
  personas: Persona[];
  /** Row ids for form fields, read past the access rules. */
  lookup: Record<string, LookupRow[]>;
  options: Record<string, LookupRow[]>;
}

export interface PreviewCall {
  kind: "view" | "command";
  name: string;
  client: string | null;
  user_id: string | null;
  body: Record<string, unknown>;
}

export interface PreviewResult {
  run: number;
  status: number;
  body: Record<string, unknown>;
  invalidates: string[];
  port_calls: Array<{ port: string; method: string; input: unknown }>;
  /** Stack trace behind a 500, which the app itself never sends to a client. */
  debug_error: string | null;
}
