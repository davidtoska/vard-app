// Pure: the same facts always give the same phase, blockers and next action.
import type { AuthTestReport, CliResult } from "@srv/cli";
import type { Diagnostic, SpecDiff, SrvSpec } from "@srv/format";
import type {
  Blocker,
  BlockerCode,
  NextAction,
  Phase,
  PhaseId,
  StudioStatus,
  TestRun,
} from "./types.js";

export interface Facts {
  app: StudioStatus["app"];
  baseRef: string;
  spec: SrvSpec | null;
  build: CliResult;
  upToDate: boolean;
  warnings: Diagnostic[];
  budget: StudioStatus["iteration_budget"];
  review: { id: string; base: SrvSpec | null; diff: SpecDiff | null; approved: boolean };
  /** A string is the reason the test could not run. */
  auth: AuthTestReport | string | null;
  dialect: "sqlite" | "postgres";
  staleGenerated: string[];
  commands: StudioStatus["handlers"]["commands"];
  typecheck: { ok: boolean; errors: string[] };
  lastTest: TestRun | null;
  testOutOfDate: boolean;
}

const lines = (text: string | undefined): string[] =>
  (text ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

export function describeStatus(facts: Facts): StudioStatus {
  const { spec, auth, review } = facts;
  const findings = review.diff?.contractChanges.filter((c) => c.securityReviewRequired) ?? [];
  const destructive = review.diff?.dbChanges.filter((c) => c.destructive) ?? [];
  const report = auth !== null && typeof auth === "object" ? auth : null;
  const snapshot = (report?.snapshotStatus ?? null) as StudioStatus["security"]["snapshot"];
  const missing = facts.commands.filter((c) => c.file === null).map((c) => c.name);

  const phase = (id: PhaseId, found: Array<false | [BlockerCode, string, string[], true?]>) => {
    const blockers: Blocker[] = found
      .filter((b) => b !== false)
      .map(([code, message, items, human]) => ({
        phase: id,
        code,
        message,
        items,
        requires_human: human ?? false,
      }));
    return { id, state: blockers.length > 0 ? "blocked" : "ok", blockers } satisfies Phase;
  };
  const needsSpec = (id: PhaseId) =>
    phase(id, [["WAITING_FOR_SPEC", "There is no valid spec to check yet.", []]]);

  const [failed = "", ...details] = lines(facts.build.message);
  const phases: Phase[] = [
    phase("spec", [
      !facts.build.ok && ["SPEC_BUILD_FAILED", failed, details],
      facts.build.ok &&
        !facts.upToDate && [
          "SPEC_JSON_OUT_OF_DATE",
          "dist/srv.json is not what spec/service.spec.ts gives now.",
          [],
        ],
    ]),
    !spec
      ? needsSpec("security")
      : phase("security", [
          typeof auth === "string" && [
            "AUTH_TEST_FAILED",
            "The access test could not run.",
            [auth],
          ],
          report?.invariants.some((i) => !i.ok) === true && [
            "AUTH_INVARIANT_FAILED",
            "The access test found a hole in the policies.",
            report.invariants.filter((i) => !i.ok).map((i) => `${i.target}: ${i.detail}`),
          ],
          snapshot === "missing" && [
            "AUTH_SNAPSHOT_MISSING",
            "No access matrix has been approved yet.",
            [],
            true,
          ],
          snapshot === "mismatch" && [
            "AUTH_SNAPSHOT_MISMATCH",
            "The access matrix differs from the approved one.",
            report?.snapshotDiffs ?? [],
            true,
          ],
          findings.length + destructive.length > 0 &&
            !review.approved && [
              "SECURITY_REVIEW_REQUIRED",
              `Changes since ${facts.baseRef} widen access or destroy data.`,
              [
                ...findings.map((c) => `${c.kind} ${c.target}${c.field ? `.${c.field}` : ""}`),
                ...destructive.map(
                  (c) => `DESTRUCTIVE ${c.kind} ${c.entity}${c.field ? `.${c.field}` : ""}`,
                ),
              ],
              true,
            ],
        ]),
    !spec
      ? needsSpec("generation")
      : phase("generation", [
          facts.staleGenerated.length > 0 && [
            "GEN_OUT_OF_DATE",
            "gen/ is not what the spec gives now.",
            facts.staleGenerated.map((f) => `gen/${f}`),
          ],
        ]),
    !spec
      ? needsSpec("handlers")
      : phase("handlers", [
          missing.length > 0 && [
            "HANDLER_MISSING",
            "Commands without an exported handler in src/handlers/.",
            missing,
          ],
          !facts.typecheck.ok && [
            "TYPECHECK_FAILED",
            "tsc reports type errors.",
            facts.typecheck.errors,
          ],
        ]),
    phase("verification", [
      !facts.lastTest && ["TESTS_NOT_RUN", "Studio has not run the tests since it started.", []],
      facts.testOutOfDate && ["TESTS_OUT_OF_DATE", "Files changed after the last test run.", []],
      facts.lastTest !== null &&
        !facts.testOutOfDate &&
        !facts.lastTest.ok && [
          "TESTS_FAILED",
          "The last test run failed.",
          facts.lastTest.failures.map((f) => f.name),
        ],
    ]),
  ];

  const current = phases.find((p) => p.state === "blocked");
  return {
    format: "srv-studio/1-status",
    app: facts.app,
    phase: current?.id ?? "done",
    blocked_by: current?.blockers ?? [],
    next_action: nextAction(current?.blockers[0]),
    phases,
    iteration_budget: facts.budget,
    spec: {
      warnings: facts.warnings,
      entities: Object.keys(spec?.entities ?? {}).length,
      views: Object.keys(spec?.views ?? {}).length,
      commands: Object.keys(spec?.commands ?? {}).length,
    },
    security: {
      base: review.base ? facts.baseRef : null,
      review_id: spec ? review.id : null,
      snapshot,
      findings: findings.length,
      destructive: destructive.length,
      approved_in_studio: review.approved,
    },
    generation: { dialect: facts.dialect, out_of_date: facts.staleGenerated },
    handlers: { commands: facts.commands, typecheck: facts.typecheck },
    verification: { last_run: facts.lastTest, out_of_date: facts.testOutOfDate },
  };

  function nextAction(blocker: Blocker | undefined): NextAction {
    const action = (
      id: NextAction["id"],
      description: string,
      command: string | null = null,
      requires_human = false,
    ): NextAction => ({ id, description, command, requires_human });
    switch (blocker?.code) {
      case undefined:
        return action("commit", "Every phase is ok. Review the changes and commit them.");
      case "SPEC_BUILD_FAILED":
      case "WAITING_FOR_SPEC":
        return action("fix_spec", "Fix the errors in spec/service.spec.ts.");
      case "SPEC_JSON_OUT_OF_DATE":
        return action(
          "build",
          "Build dist/srv.json from the spec.",
          "srv build --spec spec/service.spec.ts --out dist/srv.json",
        );
      case "AUTH_TEST_FAILED":
      case "AUTH_INVARIANT_FAILED":
        return action(
          "fix_policy",
          "Fix the access rules in spec/service.spec.ts.",
          "srv test-auth dist/srv.json --snapshot srv.auth-matrix.snap.json",
        );
      case "AUTH_SNAPSHOT_MISSING":
      case "AUTH_SNAPSHOT_MISMATCH":
      case "SECURITY_REVIEW_REQUIRED":
        return action(
          "approve",
          "Stop. A person must read the security review in Studio and approve it there.",
          null,
          true,
        );
      case "GEN_OUT_OF_DATE":
        return action(
          "gen",
          "Generate gen/ from dist/srv.json.",
          `srv gen --spec-json dist/srv.json --out gen --dialect ${facts.dialect}`,
        );
      case "HANDLER_MISSING":
        return action(
          "write_handler",
          `Write src/handlers/${blocker.items[0]}.ts and register it in src/server.ts.`,
        );
      case "TYPECHECK_FAILED":
        return action("fix_code", "Fix the type errors.", "tsc -p tsconfig.json --noEmit");
      case "TESTS_FAILED":
        return action("fix_code", "Fix what makes the tests fail.");
      case "TESTS_NOT_RUN":
      case "TESTS_OUT_OF_DATE":
        return action("test", "Run the tests in Studio: POST /api/actions/test.");
    }
  }
}
