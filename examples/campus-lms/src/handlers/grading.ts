import type {
  GradeSubmissionHandler,
  PublishAssignmentGradesHandler,
  SubmitAssignmentHandler,
} from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const submitAssignment: SubmitAssignmentHandler = async (input, ctx) => {
  const assignment = await ctx.tx.Assignment.findById(input.assignment_id);
  if (!assignment) {
    throw new SrvDomainError(
      "AssignmentNotFound",
      404,
      `Assignment "${input.assignment_id}" was not found.`,
    );
  }

  const mod = await ctx.tx.Module.findById(assignment.module_id);
  if (!mod) {
    throw new SrvDomainError(
      "AssignmentNotFound",
      404,
      "Parent module for assignment was not found.",
    );
  }

  const studentId = ctx.actor.id;
  if (!studentId) {
    throw new SrvDomainError("NotEnrolled", 403, "Authenticated student required.");
  }

  const isEnrolled = await ctx.tx.Enrollment.exists({
    course_id: mod.course_id,
    student_id: studentId,
    status: "enrolled",
  });
  if (!isEnrolled) {
    throw new SrvDomainError(
      "NotEnrolled",
      403,
      "Student must be enrolled in the course to submit this assignment.",
    );
  }

  const alreadySubmitted = await ctx.tx.Submission.exists({
    assignment_id: assignment.id,
    student_id: studentId,
  });
  if (alreadySubmitted) {
    throw new SrvDomainError(
      "AlreadySubmitted",
      409,
      "A submission already exists for this assignment.",
    );
  }

  const submission = await ctx.tx.Submission.insert({
    assignment_id: assignment.id,
    student_id: studentId,
    content: input.content,
    status: "submitted",
    submitted_at: new Date().toISOString(),
    grade_published: false,
  });

  await ctx.tx.AuditLog.insert({
    entity_type: "Submission",
    entity_id: submission.id,
    action: "submission.created",
    actor_id: studentId,
    summary: `Submitted assignment ${assignment.title}`,
    metadata: { assignment_id: assignment.id },
  });

  await ctx.emit.SubmissionCreated({
    submission_id: submission.id,
    assignment_id: assignment.id,
    student_id: studentId,
  });

  return {
    submission_id: submission.id,
    status: submission.status,
    submitted_at: submission.submitted_at,
  };
};

export const gradeSubmission: GradeSubmissionHandler = async (input, ctx) => {
  const submission = ctx.target.submission;

  const assignment = await ctx.tx.Assignment.findById(submission.assignment_id);
  if (!assignment) {
    throw new SrvDomainError("SubmissionNotFound", 404, "Assignment for submission was not found.");
  }

  if (input.score > assignment.max_points) {
    throw new SrvDomainError(
      "ScoreExceedsMax",
      422,
      `Score ${input.score} exceeds assignment maximum of ${assignment.max_points}.`,
    );
  }

  const mod = await ctx.tx.Module.findById(assignment.module_id);
  const course = mod ? await ctx.tx.Course.findById(mod.course_id) : null;
  if (!course) {
    throw new SrvDomainError("SubmissionNotFound", 404, "Course for submission was not found.");
  }

  const isCourseOwner = course.instructor_id === ctx.actor.id;
  const isStaff = ctx.actor.id
    ? await ctx.tx.CourseStaff.exists({
        course_id: course.id,
        user_id: ctx.actor.id,
      })
    : false;

  if (ctx.actor.role !== "admin" && !isCourseOwner && !isStaff) {
    throw new SrvDomainError(
      "NotCourseStaff",
      403,
      "Only assigned course staff or administrators may grade this submission.",
    );
  }

  const graded = await ctx.tx.Submission.update(submission.id, {
    score: input.score,
    feedback: input.feedback ?? null,
    status: "graded",
    graded_by_id: ctx.actor.id,
    graded_at: new Date().toISOString(),
  });

  await ctx.tx.AuditLog.insert({
    entity_type: "Submission",
    entity_id: graded.id,
    action: "submission.graded",
    actor_id: ctx.actor.id,
    summary: `Graded submission ${graded.id} (${input.score}/${assignment.max_points})`,
    metadata: { assignment_id: assignment.id, score: input.score },
  });

  await ctx.emit.SubmissionGraded({
    submission_id: graded.id,
    assignment_id: assignment.id,
    student_id: graded.student_id,
    score: input.score,
    graded_by_id: ctx.actor.id ?? course.instructor_id,
  });

  return {
    submission_id: graded.id,
    status: graded.status,
    score: graded.score ?? input.score,
    version: graded.version,
  };
};

export const publishAssignmentGrades: PublishAssignmentGradesHandler = async (_input, ctx) => {
  const assignment = ctx.target.assignment;
  const mod = await ctx.tx.Module.findById(assignment.module_id);
  const course = mod ? await ctx.tx.Course.findById(mod.course_id) : null;
  if (!course) {
    throw new SrvDomainError("AssignmentNotFound", 404, "Course for assignment was not found.");
  }

  if (ctx.actor.role !== "admin" && course.instructor_id !== ctx.actor.id) {
    throw new SrvDomainError(
      "NotCourseInstructor",
      403,
      "Only the course instructor or an administrator may publish grades.",
    );
  }

  const gradedSubmissions = await ctx.tx.Submission.findMany(
    { assignment_id: assignment.id, status: "graded" },
    { orderBy: [{ field: "submitted_at", dir: "asc" }], limit: 500 },
  );

  for (const sub of gradedSubmissions) {
    await ctx.tx.Submission.update(sub.id, {
      grade_published: true,
      status: "returned",
    });
    const student = await ctx.tx.User.findById(sub.student_id);
    if (student) {
      await ctx.ports.NotificationPort.sendEmail({
        to: student.email,
        subject: `Grades published: ${assignment.title}`,
        body: `Your grade for "${assignment.title}" in ${course.code} is now available.`,
      });
    }
  }

  const updatedAssignment = await ctx.tx.Assignment.update(assignment.id, {
    grades_published: true,
  });

  await ctx.tx.AuditLog.insert({
    entity_type: "Assignment",
    entity_id: assignment.id,
    action: "assignment.grades_published",
    actor_id: ctx.actor.id,
    summary: `Published ${gradedSubmissions.length} grade(s) for ${assignment.title}`,
    metadata: { published_count: gradedSubmissions.length },
  });

  await ctx.emit.GradesPublished({
    assignment_id: assignment.id,
    course_id: course.id,
    published_count: gradedSubmissions.length,
  });

  return {
    assignment_id: updatedAssignment.id,
    published_count: gradedSubmissions.length,
    version: updatedAssignment.version,
  };
};
