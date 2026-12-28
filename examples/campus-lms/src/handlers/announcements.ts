import type { PostAnnouncementHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const postAnnouncement: PostAnnouncementHandler = async (input, ctx) => {
  const course = ctx.target.course;
  const isOwner = course.instructor_id === ctx.actor.id;
  const isStaff = ctx.actor.id
    ? await ctx.tx.CourseStaff.exists({
        course_id: course.id,
        user_id: ctx.actor.id,
      })
    : false;

  if (ctx.actor.role !== "admin" && !isOwner && !isStaff) {
    throw new SrvDomainError(
      "NotCourseStaff",
      403,
      "Only course staff or administrators may post announcements.",
    );
  }

  const publishedAt = new Date().toISOString();
  const announcement = await ctx.tx.Announcement.insert({
    course_id: course.id,
    author_id: ctx.actor.id ?? course.instructor_id,
    title: input.title,
    body: input.body,
    pinned: input.pinned ?? false,
    published_at: publishedAt,
  });

  await ctx.ports.NotificationPort.sendEmail({
    to: `roster+${course.code.toLowerCase()}@campus.edu`,
    subject: `[${course.code}] ${announcement.title}`,
    body: announcement.body,
  });

  await ctx.tx.AuditLog.insert({
    entity_type: "Announcement",
    entity_id: announcement.id,
    action: "announcement.posted",
    actor_id: ctx.actor.id,
    summary: `Posted announcement "${announcement.title}" in ${course.code}`,
    metadata: { course_id: course.id, pinned: announcement.pinned },
  });

  await ctx.emit.AnnouncementPosted({
    announcement_id: announcement.id,
    course_id: course.id,
    author_id: announcement.author_id,
    title: announcement.title,
  });

  return {
    announcement_id: announcement.id,
    course_id: announcement.course_id,
    published_at: publishedAt,
  };
};
