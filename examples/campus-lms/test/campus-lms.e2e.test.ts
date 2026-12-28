import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runTestAuth } from "@srv/cli";
import { generateUuidV7 } from "@srv/sql";
import { afterEach, describe, expect, it } from "vitest";
import { createCampusWebClient } from "../gen/clients/campus_web.js";
import { createStudyAgentClient } from "../gen/clients/study_agent.js";
import { createTestHarness } from "../gen/testing.js";
import type {
  AssignmentSubmissionsResponse,
  AuditLogListResponse,
  CourseCatalogResponse,
  CourseDeepOutlineResponse,
  CourseWaitlistResponse,
  CreateCourseResponse,
  CreateDepartmentResponse,
  DepartmentHierarchyResponse,
  DropEnrollmentResponse,
  EnrollStudentResponse,
  FileGradeAppealResponse,
  GradeSubmissionResponse,
  PostAnnouncementResponse,
  PublishAssignmentGradesResponse,
  PublishCourseResponse,
  ResolveGradeAppealResponse,
  SubmitAssignmentResponse,
} from "../gen/types.js";
import { handlers } from "../src/handlers/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const specPath = resolve(here, "../dist/srv.json");
const snapshotPath = resolve(here, "../srv.auth-matrix.snap.json");

interface SentEmail {
  to: string;
  subject: string;
  body: string;
}

async function setupWorld() {
  const sentEmails: SentEmail[] = [];
  const harness = await createTestHarness({
    handlers,
    ports: {
      NotificationPort: {
        async sendEmail(input) {
          sentEmails.push(input);
          return { sent: true };
        },
      },
    },
  });

  const admin = await harness.seedUser({
    email: "admin@campus.edu",
    name: "Campus Admin",
    role: "admin",
  });
  const registrar = await harness.seedUser({
    email: "registrar@campus.edu",
    name: "University Registrar",
    role: "registrar",
  });
  const instructor = await harness.seedUser({
    email: "prof.ada@campus.edu",
    name: "Prof. Ada",
    role: "instructor",
  });
  const otherInstructor = await harness.seedUser({
    email: "prof.grace@campus.edu",
    name: "Prof. Grace",
    role: "instructor",
  });
  const ta = await harness.seedUser({
    email: "ta.lin@campus.edu",
    name: "TA Lin",
    role: "ta",
  });
  const student1 = await harness.seedUser({
    email: "alice@campus.edu",
    name: "Alice Student",
    role: "student",
  });
  const student2 = await harness.seedUser({
    email: "bob@campus.edu",
    name: "Bob Student",
    role: "student",
  });
  const student3 = await harness.seedUser({
    email: "carol@campus.edu",
    name: "Carol Student",
    role: "student",
  });
  const student4 = await harness.seedUser({
    email: "dave@campus.edu",
    name: "Dave Student",
    role: "student",
  });

  const fallTerm = await harness.seedOption({
    set_key: "academic_term",
    key: "fall_2026",
    label: "Fall 2026",
    sort_order: 1,
  });
  const sciGroup = await harness.seedOption({
    set_key: "department_group",
    key: "sciences",
    label: "Sciences",
    sort_order: 1,
  });
  const topicOption = await harness.seedOption({
    set_key: "module_topic",
    key: "algorithms",
    label: "Algorithms",
    sort_order: 1,
  });

  const asAdmin = harness.asActor({
    id: admin.id,
    role: "admin",
    clientId: "campus_web",
  });
  const asRegistrar = harness.asActor({
    id: registrar.id,
    role: "registrar",
    clientId: "registrar_service",
  });
  const asInstructor = harness.asActor({
    id: instructor.id,
    role: "instructor",
    clientId: "campus_web",
  });
  const asOtherInstructor = harness.asActor({
    id: otherInstructor.id,
    role: "instructor",
    clientId: "campus_web",
  });
  const asTa = harness.asActor({
    id: ta.id,
    role: "ta",
    clientId: "campus_web",
  });
  const asStudent1 = harness.asActor({
    id: student1.id,
    role: "student",
    clientId: "campus_web",
  });
  const asStudent2 = harness.asActor({
    id: student2.id,
    role: "student",
    clientId: "student_mobile",
  });
  const asStudent3 = harness.asActor({
    id: student3.id,
    role: "student",
    clientId: "campus_web",
  });
  const asStudent4 = harness.asActor({
    id: student4.id,
    role: "student",
    clientId: "campus_web",
  });
  const asAgent = harness.asActor({
    id: "agent-study-01",
    role: "student",
    clientId: "study_agent",
    kind: "agent",
    authMethod: "api_key",
  });

  // Create parent & child department (self-referencing FK)
  const parentDeptRes = await asRegistrar.command<CreateDepartmentResponse>("createDepartment", {
    code: "SCI",
    name: "College of Science",
    group_id: sciGroup.id,
  });
  expect(parentDeptRes.status).toBe(200);
  const parentDeptId = parentDeptRes.body.data.id;

  const csDeptRes = await asRegistrar.command<CreateDepartmentResponse>("createDepartment", {
    code: "CS",
    name: "Computer Science",
    parent_department_id: parentDeptId,
    group_id: sciGroup.id,
    chair_id: instructor.id,
  });
  expect(csDeptRes.status).toBe(200);
  const csDeptId = csDeptRes.body.data.id;

  // Create CS101 (capacity 2) and CS201 (prerequisite CS101)
  const cs101Res = await asRegistrar.command<CreateCourseResponse>("createCourse", {
    code: "CS101",
    title: "Introduction to Computer Science",
    description: "Core programming and problem solving",
    department_id: csDeptId,
    term_id: fallTerm.id,
    instructor_id: instructor.id,
    capacity: 2,
    credits: 4,
  });
  expect(cs101Res.status).toBe(200);
  const cs101Id = cs101Res.body.data.id;

  const cs201Res = await asRegistrar.command<CreateCourseResponse>("createCourse", {
    code: "CS201",
    title: "Data Structures and Algorithms",
    department_id: csDeptId,
    term_id: fallTerm.id,
    instructor_id: otherInstructor.id,
    prerequisite_course_id: cs101Id,
    capacity: 10,
    credits: 4,
  });
  expect(cs201Res.status).toBe(200);
  const cs201Id = cs201Res.body.data.id;

  // Seed Module & Assignment rows directly via db adapter for curriculum setup
  const now = new Date().toISOString();
  const mod1Id = generateUuidV7();
  await harness.db.execute(
    'INSERT INTO "module" ("id","created_at","updated_at","version","created_by_id","course_id","title","position","topic_id","published") VALUES (?,?,?,?,?,?,?,?,?,?)',
    [mod1Id, now, now, 1, instructor.id, cs101Id, "Week 1: Foundations", 1, topicOption.id, 1],
  );
  const assignment1Id = generateUuidV7();
  await harness.db.execute(
    'INSERT INTO "assignment" ("id","created_at","updated_at","version","created_by_id","module_id","title","instructions","max_points","due_at","grades_published","submission_type") VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    [
      assignment1Id,
      now,
      now,
      1,
      instructor.id,
      mod1Id,
      "Homework 1",
      "Implement binary search",
      100,
      "2026-10-01T23:59:59.000Z",
      0,
      "text",
    ],
  );

  // Assign TA to CS101 using natural-key target.field lookup ("code")
  const staffRes = await asInstructor.command("assignCourseStaff", {
    course_code: "CS101",
    user_id: ta.id,
    staff_role: "ta",
  });
  expect(staffRes.status).toBe(200);

  return {
    harness,
    sentEmails,
    users: {
      admin,
      registrar,
      instructor,
      otherInstructor,
      ta,
      student1,
      student2,
      student3,
      student4,
    },
    options: { fallTerm, sciGroup, topicOption },
    ids: { parentDeptId, csDeptId, cs101Id, cs201Id, mod1Id, assignment1Id },
    callers: {
      asAdmin,
      asRegistrar,
      asInstructor,
      asOtherInstructor,
      asTa,
      asStudent1,
      asStudent2,
      asStudent3,
      asStudent4,
      asAgent,
    },
  };
}

describe("campus-lms E2E", () => {
  let closeFn: (() => Promise<void>) | undefined;

  afterEach(async () => {
    if (closeFn) {
      await closeFn();
      closeFn = undefined;
    }
  });

  it("enforces AuthZ before optimistic locking and publishes courses with outbox + invalidation headers", async () => {
    const world = await setupWorld();
    closeFn = () => world.harness.close();

    // Unauthorized student with stale version gets 403 Forbidden (NOT 409 VersionConflict!)
    const studentAttempt = await world.callers.asStudent1.command("publishCourse", {
      course_id: world.ids.cs101Id,
      expected_version: 999,
    });
    expect(studentAttempt.status).toBe(403);

    // Other instructor who does not own CS101 gets 403
    const otherAttempt = await world.callers.asOtherInstructor.command("publishCourse", {
      course_id: world.ids.cs101Id,
      expected_version: 1,
    });
    expect(otherAttempt.status).toBe(403);

    // Authorized owner with stale version gets 409 VersionConflict
    const staleAttempt = await world.callers.asInstructor.command("publishCourse", {
      course_id: world.ids.cs101Id,
      expected_version: 99,
    });
    expect(staleAttempt.status).toBe(409);

    // Authorized owner with valid version succeeds, emits CoursePublished, sets X-Srv-Invalidates
    const publishRes = await world.callers.asInstructor.command<PublishCourseResponse>(
      "publishCourse",
      { course_id: world.ids.cs101Id, expected_version: 1 },
    );
    expect(publishRes.status).toBe(200);
    expect(publishRes.body.data.status).toBe("published");
    expect(publishRes.body.data.version).toBe(2);

    const invalidates = JSON.parse(publishRes.headers.get("X-Srv-Invalidates") ?? "[]") as string[];
    expect(invalidates).toContain("courseCatalog");
    expect(invalidates).toContain("departmentHierarchy");

    const outbox = await world.harness.getOutbox();
    expect(outbox.some((e) => e.event_name === "CoursePublished")).toBe(true);
  });

  it("handles enrollment caps, waitlist ordering, idempotency, cached domain errors, and auto-promotion on drop", async () => {
    const world = await setupWorld();
    closeFn = () => world.harness.close();

    // Publish CS101 (capacity 2)
    await world.callers.asInstructor.command("publishCourse", {
      course_id: world.ids.cs101Id,
      expected_version: 1,
    });

    // Required idempotency key missing -> 400
    const missingKey = await world.callers.asStudent1.command("enrollStudent", {
      course_id: world.ids.cs101Id,
    });
    expect(missingKey.status).toBe(400);

    // Enroll student1 (seat 1/2)
    const e1 = await world.callers.asStudent1.command<EnrollStudentResponse>(
      "enrollStudent",
      { course_id: world.ids.cs101Id },
      { idempotencyKey: "enroll-s1" },
    );
    expect(e1.status).toBe(200);
    expect(e1.body.data.status).toBe("enrolled");
    expect(e1.body.data.waitlist_position).toBeNull();

    // Idempotent replay returns exact same response with Idempotent-Replayed header
    const e1Replay = await world.callers.asStudent1.command<EnrollStudentResponse>(
      "enrollStudent",
      { course_id: world.ids.cs101Id },
      { idempotencyKey: "enroll-s1" },
    );
    expect(e1Replay.status).toBe(200);
    expect(e1Replay.headers.get("Idempotent-Replayed")).toBe("true");
    expect(e1Replay.body.data.enrollment_id).toBe(e1.body.data.enrollment_id);

    // Duplicate enrollment with new key fails 409 and caches domain error
    const dupErr = await world.callers.asStudent1.command(
      "enrollStudent",
      { course_id: world.ids.cs101Id },
      { idempotencyKey: "enroll-s1-dup" },
    );
    expect(dupErr.status).toBe(409);
    const dupReplay = await world.callers.asStudent1.command(
      "enrollStudent",
      { course_id: world.ids.cs101Id },
      { idempotencyKey: "enroll-s1-dup" },
    );
    expect(dupReplay.status).toBe(409);
    expect(dupReplay.headers.get("Idempotent-Replayed")).toBe("true");

    // Enroll student2 (seat 2/2)
    const e2 = await world.callers.asStudent2.command<EnrollStudentResponse>(
      "enrollStudent",
      { course_id: world.ids.cs101Id },
      { idempotencyKey: "enroll-s2" },
    );
    expect(e2.status).toBe(200);
    expect(e2.body.data.status).toBe("enrolled");

    // Enroll student3 -> waitlisted #1
    const e3 = await world.callers.asStudent3.command<EnrollStudentResponse>(
      "enrollStudent",
      { course_id: world.ids.cs101Id },
      { idempotencyKey: "enroll-s3" },
    );
    expect(e3.status).toBe(200);
    expect(e3.body.data.status).toBe("waitlisted");
    expect(e3.body.data.waitlist_position).toBe(1);

    // Enroll student4 -> waitlisted #2
    const e4 = await world.callers.asStudent4.command<EnrollStudentResponse>(
      "enrollStudent",
      { course_id: world.ids.cs101Id },
      { idempotencyKey: "enroll-s4" },
    );
    expect(e4.status).toBe(200);
    expect(e4.body.data.status).toBe("waitlisted");
    expect(e4.body.data.waitlist_position).toBe(2);

    // Student cannot view courseWaitlist (Cedar forbid + permit role restriction)
    const studentWaitlist = await world.callers.asStudent1.view("courseWaitlist");
    expect(studentWaitlist.status).toBe(403);

    // Instructor sees ordered waitlist: student3 (#1), student4 (#2)
    const waitlistView = await world.callers.asInstructor.view<CourseWaitlistResponse>(
      "courseWaitlist",
      {
        params: { course_id: world.ids.cs101Id },
        sort_by: [{ field: "waitlist_position", dir: "asc" }],
      },
    );
    expect(waitlistView.status).toBe(200);
    expect(waitlistView.body.items).toHaveLength(2);
    expect(waitlistView.body.items[0]?.student_id).toBe(world.users.student3.id);
    expect(waitlistView.body.items[1]?.student_id).toBe(world.users.student4.id);

    // Student1 drops -> student3 automatically promoted from waitlist
    const dropRes = await world.callers.asStudent1.command<DropEnrollmentResponse>(
      "dropEnrollment",
      { enrollment_id: e1.body.data.enrollment_id, expected_version: 1 },
    );
    expect(dropRes.status).toBe(200);
    expect(dropRes.body.data.status).toBe("dropped");
    expect(dropRes.body.data.promoted_enrollment_id).toBe(e3.body.data.enrollment_id);

    const outbox = await world.harness.getOutbox();
    expect(outbox.some((e) => e.event_name === "StudentEnrolled")).toBe(true);
    expect(outbox.some((e) => e.event_name === "StudentWaitlisted")).toBe(true);
    expect(outbox.some((e) => e.event_name === "StudentDropped")).toBe(true);
    expect(outbox.some((e) => e.event_name === "WaitlistPromoted")).toBe(true);
  });

  it("enforces deep max_depth: 3 views, peer isolation, unpublished grade key omission, and TA self-grading forbid", async () => {
    const world = await setupWorld();
    closeFn = () => world.harness.close();

    // Publish CS101 and enroll student1 & TA (as a student in the course!)
    await world.callers.asInstructor.command("publishCourse", {
      course_id: world.ids.cs101Id,
      expected_version: 1,
    });
    await world.callers.asStudent1.command(
      "enrollStudent",
      { course_id: world.ids.cs101Id },
      { idempotencyKey: "s1-enr" },
    );
    await world.callers.asTa.command(
      "enrollStudent",
      { course_id: world.ids.cs101Id },
      { idempotencyKey: "ta-enr" },
    );

    const s1Sub = await world.callers.asStudent1.command<SubmitAssignmentResponse>(
      "submitAssignment",
      { assignment_id: world.ids.assignment1Id, content: "Alice binary search" },
      { idempotencyKey: "s1-sub" },
    );
    expect(s1Sub.status).toBe(200);

    const taSub = await world.callers.asTa.command<SubmitAssignmentResponse>(
      "submitAssignment",
      { assignment_id: world.ids.assignment1Id, content: "TA Lin binary search" },
      { idempotencyKey: "ta-sub" },
    );
    expect(taSub.status).toBe(200);

    // CEDAR FORBID: TA cannot grade their own submission!
    const taSelfGrade = await world.callers.asTa.command("gradeSubmission", {
      submission_id: taSub.body.data.submission_id,
      expected_version: 1,
      score: 100,
      feedback: "Great job me!",
    });
    expect(taSelfGrade.status).toBe(403);

    // TA CAN grade student1's submission
    const taGradePeer = await world.callers.asTa.command<GradeSubmissionResponse>(
      "gradeSubmission",
      {
        submission_id: s1Sub.body.data.submission_id,
        expected_version: 1,
        score: 94,
        feedback: "Clean recursion and edge cases",
      },
    );
    expect(taGradePeer.status).toBe(200);
    expect(taGradePeer.body.data.score).toBe(94);

    // Instructor grades TA's submission
    const instGradeTa = await world.callers.asInstructor.command<GradeSubmissionResponse>(
      "gradeSubmission",
      {
        submission_id: taSub.body.data.submission_id,
        expected_version: 1,
        score: 88,
        feedback: "Good work",
      },
    );
    expect(instGradeTa.status).toBe(200);

    // BEFORE publishing: Student1 sees ONLY own submission, and score/feedback/graded_at/graded_by_id are OMITTED (not null!)
    const studentSubsBefore = await world.callers.asStudent1.view<AssignmentSubmissionsResponse>(
      "assignmentSubmissions",
      { params: { assignment_id: world.ids.assignment1Id } },
    );
    expect(studentSubsBefore.status).toBe(200);
    expect(studentSubsBefore.body.items).toHaveLength(1);
    const s1Item = studentSubsBefore.body.items[0]!;
    expect(s1Item.student_id).toBe(world.users.student1.id);
    expect("score" in s1Item).toBe(false);
    expect("feedback" in s1Item).toBe(false);
    expect("graded_at" in s1Item).toBe(false);
    expect("graded_by_id" in s1Item).toBe(false);

    // Deep max_depth: 3 view: Department -> courses -> modules -> assignments
    const deptTree = await world.callers.asStudent1.view<DepartmentHierarchyResponse>(
      "departmentHierarchy",
      { params: { parent_department_id: world.ids.parentDeptId } },
    );
    expect(deptTree.status).toBe(200);
    expect(deptTree.body.items).toHaveLength(1);
    const csDept = deptTree.body.items[0]!;
    expect(csDept.parent_department?.code).toBe("SCI");
    expect(csDept.courses).toHaveLength(1); // Only published CS101 visible to student!
    expect(csDept.courses[0]?.modules[0]?.assignments[0]?.title).toBe("Homework 1");

    // Deep max_depth: 3 view: Course -> modules -> assignments -> submissions (student1 sees only own, redacted!)
    const outlineStudent = await world.callers.asStudent1.view<CourseDeepOutlineResponse>(
      "courseDeepOutline",
      { params: { code: "CS101" } },
    );
    expect(outlineStudent.status).toBe(200);
    const nestedSubs = outlineStudent.body.items[0]?.modules[0]?.assignments[0]?.submissions ?? [];
    expect(nestedSubs).toHaveLength(1);
    expect(nestedSubs[0]?.student_id).toBe(world.users.student1.id);
    expect("score" in (nestedSubs[0] ?? {})).toBe(false);

    // Publish grades via instructor -> triggers NotificationPort emails & GradesPublished outbox event
    const pubGrades = await world.callers.asInstructor.command<PublishAssignmentGradesResponse>(
      "publishAssignmentGrades",
      { assignment_id: world.ids.assignment1Id, expected_version: 1 },
    );
    expect(pubGrades.status).toBe(200);
    expect(pubGrades.body.data.published_count).toBe(2);
    expect(world.sentEmails).toHaveLength(2);

    // AFTER publishing: Student1 NOW sees score & feedback!
    const studentSubsAfter = await world.callers.asStudent1.view<AssignmentSubmissionsResponse>(
      "assignmentSubmissions",
      { params: { assignment_id: world.ids.assignment1Id } },
    );
    expect(studentSubsAfter.body.items[0]?.score).toBe(94);
    expect(studentSubsAfter.body.items[0]?.feedback).toBe("Clean recursion and edge cases");

    // Student1 files a grade appeal and instructor resolves it
    const appealRes = await world.callers.asStudent1.command<FileGradeAppealResponse>(
      "fileGradeAppeal",
      {
        submission_id: s1Sub.body.data.submission_id,
        reason: "Question 2 test case should earn partial credit.",
      },
    );
    expect(appealRes.status).toBe(200);

    const resolveRes = await world.callers.asInstructor.command<ResolveGradeAppealResponse>(
      "resolveGradeAppeal",
      {
        appeal_id: appealRes.body.data.appeal_id,
        expected_version: 1,
        status: "resolved",
        resolution_note: "Reviewed and confirmed rubric scoring.",
      },
    );
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.data.status).toBe("resolved");

    // Post announcement using NotificationPort
    const annRes = await world.callers.asTa.command<PostAnnouncementResponse>("postAnnouncement", {
      course_id: world.ids.cs101Id,
      title: "Midterm Review Session",
      body: "Friday at 3pm in Room 204.",
      pinned: true,
    });
    expect(annRes.status).toBe(200);
    expect(world.sentEmails).toHaveLength(3);

    // Audit log starts_with filter accessible by registrar, forbidden to student
    const auditForbidden = await world.callers.asStudent1.view("auditLogList");
    expect(auditForbidden.status).toBe(403);
    const auditRes = await world.callers.asRegistrar.view<AuditLogListResponse>("auditLogList", {
      params: { action_prefix: "submission." },
    });
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.items.length).toBeGreaterThanOrEqual(4);
  });

  it("shows submissions, grades and appeals only to the staff of that course", async () => {
    const world = await setupWorld();
    closeFn = () => world.harness.close();
    const { asInstructor, asOtherInstructor, asTa, asStudent1 } = world.callers;
    await asInstructor.command("publishCourse", {
      course_id: world.ids.cs101Id,
      expected_version: 1,
    });
    const assignment_id = world.ids.assignment1Id;
    const submissions: string[] = [];
    for (const [caller, key] of [
      [asStudent1, "s1"],
      [asTa, "ta"],
    ] as const) {
      await caller.command(
        "enrollStudent",
        { course_id: world.ids.cs101Id },
        { idempotencyKey: `enroll-${key}` },
      );
      const sub = await caller.command<SubmitAssignmentResponse>(
        "submitAssignment",
        { assignment_id, content: "Answer" },
        { idempotencyKey: `submit-${key}` },
      );
      expect(sub.status).toBe(200);
      submissions.push(sub.body.data.submission_id);
      const graded = await asInstructor.command("gradeSubmission", {
        submission_id: sub.body.data.submission_id,
        score: 41,
        expected_version: 1,
      });
      expect(graded.status).toBe(200);
    }
    type Row = { id: string; score?: number };
    const list = async (caller: typeof asInstructor) => {
      const res = await caller.view<{ items: Row[] }>("assignmentSubmissions", {
        params: { assignment_id },
      });
      expect(res.status).toBe(200);
      return new Map(res.body.items.map((r) => [r.id, r.score]));
    };
    expect([...(await list(asInstructor)).values()]).toEqual([41, 41]);
    expect((await list(asOtherInstructor)).size).toBe(0);
    // The TA grades others in this course, but does not see their own unpublished grade.
    const seenByTa = await list(asTa);
    expect(seenByTa.get(submissions[0]!)).toBe(41);
    expect(seenByTa.has(submissions[1]!)).toBe(true);
    expect(seenByTa.get(submissions[1]!)).toBeUndefined();

    const published = await asInstructor.command("publishAssignmentGrades", {
      assignment_id,
      expected_version: 1,
    });
    expect(published.status).toBe(200);
    expect((await list(asTa)).get(submissions[1]!)).toBe(41);
    const appeal = await asStudent1.command<FileGradeAppealResponse>("fileGradeAppeal", {
      submission_id: submissions[0],
      reason: "Please look again",
    });
    expect(appeal.status).toBe(200);
    const appeals = async (caller: typeof asInstructor) =>
      (await caller.view<{ items: unknown[] }>("gradeAppealsQueue", {})).body.items?.length;
    expect(await appeals(asInstructor)).toBe(1);
    expect(await appeals(asOtherInstructor)).toBe(0);
    expect(await appeals(asTa)).toBe(0);
  });

  it("supports client SDKs, search filters (contains/in), and enforces agent client restrictions", async () => {
    const world = await setupWorld();
    closeFn = () => world.harness.close();

    await world.callers.asInstructor.command("publishCourse", {
      course_id: world.ids.cs101Id,
      expected_version: 1,
    });

    // Generated campus_web SDK talks directly to createTestHarness.fetch
    const webClient = createCampusWebClient({
      baseUrl: "http://srv.test",
      fetch: world.harness.fetch,
      getHeaders: () => ({
        "x-srv-test-auth": JSON.stringify({
          actor: { id: world.users.registrar.id, role: "registrar", kind: "user" },
          clientId: "campus_web",
          authMethod: "session",
        }),
      }),
    });

    const catalog = await webClient.views.courseCatalog({
      params: {
        search: "computer",
        statuses: ["published"],
      },
    });
    expect(catalog.items).toHaveLength(1);
    expect(catalog.items[0]?.code).toBe("CS101");
    expect(catalog.items[0]?.term?.label).toBe("Fall 2026");

    // Generated study_agent SDK can read courseCatalog (published only)
    const agentClient = createStudyAgentClient({
      baseUrl: "http://srv.test",
      fetch: world.harness.fetch,
      getHeaders: () => ({
        "x-srv-test-auth": JSON.stringify({
          actor: { id: "agent-study-01", role: "student", kind: "agent" },
          clientId: "study_agent",
          authMethod: "api_key",
        }),
      }),
    });
    const agentCatalog: CourseCatalogResponse = await agentClient.views.courseCatalog();
    expect(agentCatalog.items.every((c) => c.status === "published")).toBe(true);

    // study_agent is blocked from assignmentSubmissions & enrollStudent
    const agentSubRes = await world.callers.asAgent.view("assignmentSubmissions");
    expect(agentSubRes.status).toBe(403);
    const agentEnrollRes = await world.callers.asAgent.command(
      "enrollStudent",
      { course_id: world.ids.cs101Id },
      { idempotencyKey: "agent-nope" },
    );
    expect(agentEnrollRes.status).toBe(403);
  });

  it("enforces SQLite CHECK self-reference invariants and all three ON DELETE behaviors (restrict, set_null, cascade)", async () => {
    const world = await setupWorld();
    closeFn = () => world.harness.close();

    // 1. Self-referencing CHECK constraint rejects department being its own parent
    await expect(
      world.harness.db.execute(
        'UPDATE "department" SET "parent_department_id" = "id" WHERE "id" = ?',
        [world.ids.parentDeptId],
      ),
    ).rejects.toThrow(/CHECK constraint failed/i);

    // 2. ON DELETE RESTRICT: cannot delete CS department while courses reference it
    await expect(
      world.harness.db.execute('DELETE FROM "department" WHERE "id" = ?', [world.ids.csDeptId]),
    ).rejects.toThrow(/FOREIGN KEY constraint failed/i);

    // 3. ON DELETE SET NULL: deleting SCI parent dept sets CS.parent_department_id to NULL
    await world.harness.db.execute('DELETE FROM "department" WHERE "id" = ?', [
      world.ids.parentDeptId,
    ]);
    const deptRows = await world.harness.db.query<{ parent_department_id: string | null }>(
      'SELECT "parent_department_id" FROM "department" WHERE "id" = ?',
      [world.ids.csDeptId],
    );
    expect(deptRows[0]?.parent_department_id).toBeNull();

    // 4. ON DELETE CASCADE: deleting CS101 cascades to its modules and assignments
    await world.harness.db.execute('DELETE FROM "course" WHERE "id" = ?', [world.ids.cs101Id]);
    const modRows = await world.harness.db.query<{ id: string }>(
      'SELECT "id" FROM "module" WHERE "id" = ?',
      [world.ids.mod1Id],
    );
    const assignRows = await world.harness.db.query<{ id: string }>(
      'SELECT "id" FROM "assignment" WHERE "id" = ?',
      [world.ids.assignment1Id],
    );
    expect(modRows).toHaveLength(0);
    expect(assignRows).toHaveLength(0);
  });

  it("matches srv.auth-matrix.snap.json via runTestAuth", async () => {
    const { result, report } = await runTestAuth(specPath, {
      snapshotPath,
      updateSnapshot: false,
    });
    expect(result.ok).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(report.valid).toBe(true);
    expect(report.snapshotStatus).toBe("matched");
    expect(report.invariants.length).toBeGreaterThanOrEqual(100);
    expect(report.invariants.every((inv) => inv.ok)).toBe(true);
  });
});
