import type { DropEnrollmentHandler, EnrollStudentHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const enrollStudent: EnrollStudentHandler = async (input, ctx) => {
  const course = ctx.target.course;
  if (course.status !== "published") {
    throw new SrvDomainError(
      "CourseNotPublished",
      409,
      `Course "${course.code}" is not open for enrollment.`,
    );
  }

  const isPrivileged = ctx.actor.role === "registrar" || ctx.actor.role === "admin";
  const targetStudentId = input.student_id ?? ctx.actor.id;

  if (!targetStudentId) {
    throw new SrvDomainError(
      "ForbiddenStudentTarget",
      403,
      "Student ID is required for enrollment.",
    );
  }

  if (!isPrivileged && targetStudentId !== ctx.actor.id) {
    throw new SrvDomainError(
      "ForbiddenStudentTarget",
      403,
      "Students and TAs may only enroll themselves.",
    );
  }

  const existing = await ctx.tx.Enrollment.findOne({
    course_id: course.id,
    student_id: targetStudentId,
  });
  if (
    existing &&
    (existing.status === "enrolled" ||
      existing.status === "waitlisted" ||
      existing.status === "completed")
  ) {
    throw new SrvDomainError(
      "AlreadyEnrolled",
      409,
      `Student is already ${existing.status} in course "${course.code}".`,
    );
  }

  const enrolledCount = await ctx.tx.Enrollment.count({
    course_id: course.id,
    status: "enrolled",
  });

  const now = new Date().toISOString();
  let status: "enrolled" | "waitlisted" = "enrolled";
  let waitlistPosition: number | null = null;

  if (enrolledCount >= course.capacity) {
    status = "waitlisted";
    const lastWaitlisted = await ctx.tx.Enrollment.findMany(
      { course_id: course.id, status: "waitlisted" },
      { orderBy: [{ field: "waitlist_position", dir: "desc" }], limit: 1 },
    );
    const highestPos = lastWaitlisted[0]?.waitlist_position ?? 0;
    waitlistPosition = highestPos + 1;
  }

  const enrollment = existing
    ? await ctx.tx.Enrollment.update(existing.id, {
        status,
        waitlist_position: waitlistPosition,
        enrolled_at: status === "enrolled" ? now : null,
      })
    : await ctx.tx.Enrollment.insert({
        course_id: course.id,
        student_id: targetStudentId,
        status,
        waitlist_position: waitlistPosition,
        enrolled_at: status === "enrolled" ? now : null,
      });

  await ctx.tx.AuditLog.insert({
    entity_type: "Enrollment",
    entity_id: enrollment.id,
    action: status === "enrolled" ? "enrollment.created" : "enrollment.waitlisted",
    actor_id: ctx.actor.id,
    summary: `Student ${status} in ${course.code}`,
    metadata: {
      course_id: course.id,
      student_id: targetStudentId,
      enrolled_count: enrolledCount,
      capacity: course.capacity,
      waitlist_position: waitlistPosition,
    },
  });

  if (status === "enrolled") {
    await ctx.emit.StudentEnrolled({
      enrollment_id: enrollment.id,
      course_id: course.id,
      student_id: targetStudentId,
    });
  } else {
    await ctx.emit.StudentWaitlisted({
      enrollment_id: enrollment.id,
      course_id: course.id,
      student_id: targetStudentId,
      waitlist_position: waitlistPosition ?? 1,
    });
  }

  return {
    enrollment_id: enrollment.id,
    status: enrollment.status,
    waitlist_position: enrollment.waitlist_position,
  };
};

export const dropEnrollment: DropEnrollmentHandler = async (_input, ctx) => {
  const enrollment = ctx.target.enrollment;
  if (enrollment.status === "dropped") {
    throw new SrvDomainError("AlreadyDropped", 409, "Enrollment is already dropped.");
  }

  const wasEnrolled = enrollment.status === "enrolled";

  const dropped = await ctx.tx.Enrollment.update(enrollment.id, {
    status: "dropped",
    waitlist_position: null,
  });

  await ctx.tx.AuditLog.insert({
    entity_type: "Enrollment",
    entity_id: dropped.id,
    action: "enrollment.dropped",
    actor_id: ctx.actor.id,
    summary: `Dropped enrollment ${dropped.id}`,
    metadata: { course_id: dropped.course_id, student_id: dropped.student_id },
  });

  await ctx.emit.StudentDropped({
    enrollment_id: dropped.id,
    course_id: dropped.course_id,
    student_id: dropped.student_id,
  });

  let promotedId: string | null = null;
  if (wasEnrolled) {
    const nextInLine = await ctx.tx.Enrollment.findMany(
      { course_id: dropped.course_id, status: "waitlisted" },
      { orderBy: [{ field: "waitlist_position", dir: "asc" }], limit: 1 },
    );
    const candidate = nextInLine[0];
    if (candidate) {
      const promoted = await ctx.tx.Enrollment.update(candidate.id, {
        status: "enrolled",
        waitlist_position: null,
        enrolled_at: new Date().toISOString(),
      });
      promotedId = promoted.id;

      await ctx.tx.AuditLog.insert({
        entity_type: "Enrollment",
        entity_id: promoted.id,
        action: "enrollment.promoted",
        actor_id: ctx.actor.id,
        summary: `Promoted waitlisted enrollment ${promoted.id}`,
        metadata: {
          course_id: promoted.course_id,
          student_id: promoted.student_id,
        },
      });

      await ctx.emit.WaitlistPromoted({
        enrollment_id: promoted.id,
        course_id: promoted.course_id,
        student_id: promoted.student_id,
      });
    }
  }

  return {
    enrollment_id: dropped.id,
    status: dropped.status,
    promoted_enrollment_id: promotedId,
  };
};
