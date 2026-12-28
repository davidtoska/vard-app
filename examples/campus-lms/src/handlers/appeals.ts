import type { FileGradeAppealHandler, ResolveGradeAppealHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const fileGradeAppeal: FileGradeAppealHandler = async (input, ctx) => {
  const submission = await ctx.tx.Submission.findById(input.submission_id);
  if (!submission) {
    throw new SrvDomainError(
      "SubmissionNotFound",
      404,
      `Submission "${input.submission_id}" was not found.`,
    );
  }

  if (submission.student_id !== ctx.actor.id) {
    throw new SrvDomainError("NotSubmissionOwner", 403, "You may only appeal your own submission.");
  }

  if (!submission.grade_published) {
    throw new SrvDomainError(
      "GradeNotPublished",
      409,
      "Grades must be published before filing an appeal.",
    );
  }

  const openExists = await ctx.tx.GradeAppeal.exists({
    submission_id: submission.id,
    status: "open",
  });
  if (openExists) {
    throw new SrvDomainError(
      "AppealAlreadyOpen",
      409,
      "An open grade appeal already exists for this submission.",
    );
  }

  const appeal = await ctx.tx.GradeAppeal.insert({
    submission_id: submission.id,
    student_id: submission.student_id,
    reason: input.reason,
    status: "open",
  });

  await ctx.tx.AuditLog.insert({
    entity_type: "GradeAppeal",
    entity_id: appeal.id,
    action: "appeal.filed",
    actor_id: ctx.actor.id,
    summary: `Filed grade appeal for submission ${submission.id}`,
    metadata: { submission_id: submission.id },
  });

  await ctx.emit.GradeAppealCreated({
    appeal_id: appeal.id,
    submission_id: submission.id,
    student_id: submission.student_id,
  });

  return {
    appeal_id: appeal.id,
    status: appeal.status,
  };
};

export const resolveGradeAppeal: ResolveGradeAppealHandler = async (input, ctx) => {
  const appeal = ctx.target.appeal;
  if (input.status !== "resolved" && input.status !== "rejected") {
    throw new SrvDomainError(
      "InvalidAppealStatus",
      422,
      'Appeal resolution status must be "resolved" or "rejected".',
    );
  }

  const submission = await ctx.tx.Submission.findById(appeal.submission_id);
  const assignment = submission ? await ctx.tx.Assignment.findById(submission.assignment_id) : null;
  const mod = assignment ? await ctx.tx.Module.findById(assignment.module_id) : null;
  const course = mod ? await ctx.tx.Course.findById(mod.course_id) : null;

  if (ctx.actor.role !== "admin" && (!course || course.instructor_id !== ctx.actor.id)) {
    throw new SrvDomainError(
      "NotCourseInstructor",
      403,
      "Only the course instructor or an administrator may resolve this appeal.",
    );
  }

  const updated = await ctx.tx.GradeAppeal.update(appeal.id, {
    status: input.status,
    resolution_note: input.resolution_note,
    resolved_by_id: ctx.actor.id,
  });

  await ctx.tx.AuditLog.insert({
    entity_type: "GradeAppeal",
    entity_id: updated.id,
    action: `appeal.${input.status}`,
    actor_id: ctx.actor.id,
    summary: `Marked appeal ${updated.id} as ${input.status}`,
    metadata: { submission_id: appeal.submission_id },
  });

  await ctx.emit.GradeAppealResolved({
    appeal_id: updated.id,
    submission_id: appeal.submission_id,
    status: updated.status,
    resolved_by_id: ctx.actor.id ?? course?.instructor_id ?? "",
  });

  return {
    appeal_id: updated.id,
    status: updated.status,
    version: updated.version,
  };
};
