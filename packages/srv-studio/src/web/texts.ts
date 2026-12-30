// Norwegian texts for the codes in GET /api/status. The API itself stays in English.
import type { BlockerCode, ChangeSection, NextAction, ObjectChange, PhaseId } from "../types.js";

export const PHASES: Record<PhaseId, string> = {
  spec: "Spec og modell",
  security: "Sikkerhet og diff",
  generation: "Generering",
  handlers: "Handlere",
  verification: "Verifisering",
};

export const BLOCKERS: Record<BlockerCode, string> = {
  SPEC_BUILD_FAILED: "Spec-en lar seg ikke bygge",
  SPEC_JSON_OUT_OF_DATE: "dist/srv.json er eldre enn spec-en",
  WAITING_FOR_SPEC: "Venter på en gyldig spec",
  AUTH_TEST_FAILED: "Tilgangstesten kunne ikke kjøre",
  AUTH_INVARIANT_FAILED: "Tilgangstesten fant et hull i reglene",
  AUTH_SNAPSHOT_MISSING: "Ingen sikkerhetsmatrise er godkjent",
  AUTH_SNAPSHOT_MISMATCH: "Sikkerhetsmatrisen er endret siden sist godkjenning",
  SECURITY_REVIEW_REQUIRED: "Endringer som utvider tilgang eller sletter data",
  GEN_OUT_OF_DATE: "gen/ er ikke i takt med spec-en",
  HANDLER_MISSING: "Kommandoer uten handler",
  TYPECHECK_FAILED: "Typefeil",
  TESTS_NOT_RUN: "Testene er ikke kjørt i denne økten",
  TESTS_OUT_OF_DATE: "Filer er endret siden siste testkjøring",
  TESTS_FAILED: "Siste testkjøring feilet",
};

export const NEXT: Record<NextAction["id"], { text: string; button: string | null }> = {
  build: { text: "Bygg dist/srv.json fra spec-en.", button: "Bygg spec" },
  gen: { text: "Generer gen/ på nytt.", button: "Generer kode" },
  test: { text: "Kjør testene.", button: "Kjør tester" },
  fix_spec: { text: "Rett feilene i spec/service.spec.ts.", button: null },
  fix_policy: { text: "Rett tilgangsreglene i spec/service.spec.ts.", button: null },
  approve: { text: "Les sikkerhetsendringene og godkjenn dem.", button: "Se endringene" },
  write_handler: { text: "Skriv handleren som mangler.", button: null },
  fix_code: { text: "Rett feilene i koden.", button: null },
  commit: { text: "Alle faser er i orden. Se over og commit.", button: null },
};

export const SECTIONS: Record<ChangeSection, string> = {
  entity: "Entiteter",
  view: "Views",
  command: "Kommandoer",
  client: "Klienter",
  other: "Annet",
};

export const CHANGE_STATUS: Record<ObjectChange["status"], string> = {
  added: "ny",
  changed: "endret",
  removed: "fjernet",
};
