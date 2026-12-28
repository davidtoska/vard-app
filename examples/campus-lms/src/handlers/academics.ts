import type {
  AssignCourseStaffHandler,
  CreateCourseHandler,
  CreateDepartmentHandler,
  PublishCourseHandler,
} from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const createDepartment: CreateDepartmentHandler = async (input, ctx) => {
  const duplicate = await ctx.tx.Department.exists({ code: input.code });
  if (duplicate) {
    throw new SrvDomainError(
      "DuplicateDepartmentCode",
      409,
      `Department code "${input.code}" already exists.`,
    );
  }

  if (input.parent_department_id) {
    const parentExists = await ctx.tx.Department.exists({
      id: input.parent_department_id,
    });
    if (!parentExists) {
      throw new SrvDomainError(
        "ParentDepartmentNotFound",
        404,
        `Parent department "${input.parent_department_id}" was not found.`,
      );
    }
  }

  const dept = await ctx.tx.Department.insert({
    code: input.code,
    name: input.name,
    parent_department_id: input.parent_department_id ?? null,
    group_id: input.group_id ?? null,
    chair_id: input.chair_id ?? null,
    active: true,
  });

  await ctx.tx.AuditLog.insert({
    entity_type: "Department",
    entity_id: dept.id,
    action: "department.created",
    actor_id: ctx.actor.id,
    summary: `Created department ${dept.code} (${dept.name})`,
    metadata: { parent_department_id: dept.parent_department_id },
  });

  return {
    id: dept.id,
    code: dept.code,
    name: dept.name,
  };
};

export const createCourse: CreateCourseHandler = async (input, ctx) => {
  const duplicate = await ctx.tx.Course.exists({ code: input.code });
  if (duplicate) {
    throw new SrvDomainError(
      "DuplicateCourseCode",
      409,
      `Course code "${input.code}" already exists.`,
    );
  }

  const deptExists = await ctx.tx.Department.exists({
    id: input.department_id,
  });
  if (!deptExists) {
    throw new SrvDomainError(
      "DepartmentNotFound",
      404,
      `Department "${input.department_id}" was not found.`,
    );
  }

  if (input.prerequisite_course_id) {
    const prereqExists = await ctx.tx.Course.exists({
      id: input.prerequisite_course_id,
    });
    if (!prereqExists) {
      throw new SrvDomainError(
        "PrerequisiteNotFound",
        404,
        `Prerequisite course "${input.prerequisite_course_id}" was not found.`,
      );
    }
  }

  const course = await ctx.tx.Course.insert({
    code: input.code,
    title: input.title,
    description: input.description ?? null,
    department_id: input.department_id,
    term_id: input.term_id,
    instructor_id: input.instructor_id,
    prerequisite_course_id: input.prerequisite_course_id ?? null,
    status: "draft",
    capacity: input.capacity ?? 30,
    credits: input.credits ?? 3,
  });

  await ctx.tx.AuditLog.insert({
    entity_type: "Course",
    entity_id: course.id,
    action: "course.created",
    actor_id: ctx.actor.id,
    summary: `Created course ${course.code} (${course.title})`,
    metadata: { department_id: course.department_id, capacity: course.capacity },
  });

  return {
    id: course.id,
    code: course.code,
    status: course.status,
    version: course.version,
  };
};

export const publishCourse: PublishCourseHandler = async (_input, ctx) => {
  const course = ctx.target.course;
  if (course.status === "published") {
    throw new SrvDomainError(
      "CourseAlreadyPublished",
      409,
      `Course "${course.code}" is already published.`,
    );
  }

  const updated = await ctx.tx.Course.update(course.id, {
    status: "published",
  });

  await ctx.tx.AuditLog.insert({
    entity_type: "Course",
    entity_id: updated.id,
    action: "course.published",
    actor_id: ctx.actor.id,
    summary: `Published course ${updated.code}`,
    metadata: { previous_status: course.status },
  });

  await ctx.emit.CoursePublished({
    course_id: updated.id,
    code: updated.code,
    published_by_id: ctx.actor.id ?? updated.instructor_id,
  });

  return {
    id: updated.id,
    status: updated.status,
    version: updated.version,
  };
};

export const assignCourseStaff: AssignCourseStaffHandler = async (input, ctx) => {
  const course = ctx.target.course;

  const user = await ctx.tx.User.findById(input.user_id);
  if (!user) {
    throw new SrvDomainError("UserNotFound", 404, `User "${input.user_id}" was not found.`);
  }

  const alreadyAssigned = await ctx.tx.CourseStaff.exists({
    course_id: course.id,
    user_id: input.user_id,
  });
  if (alreadyAssigned) {
    throw new SrvDomainError(
      "AlreadyAssigned",
      409,
      `User "${input.user_id}" is already assigned to course "${course.code}".`,
    );
  }

  const assignment = await ctx.tx.CourseStaff.insert({
    course_id: course.id,
    user_id: input.user_id,
    staff_role: input.staff_role,
  });

  await ctx.tx.AuditLog.insert({
    entity_type: "CourseStaff",
    entity_id: assignment.id,
    action: "course.staff_assigned",
    actor_id: ctx.actor.id,
    summary: `Assigned ${input.staff_role} to course ${course.code}`,
    metadata: { course_id: course.id, user_id: input.user_id },
  });

  return {
    id: assignment.id,
    course_id: assignment.course_id,
    user_id: assignment.user_id,
    staff_role: assignment.staff_role,
  };
};
