import type { CommandHandlers } from "../../gen/handlers.js";
import { assignCourseStaff, createCourse, createDepartment, publishCourse } from "./academics.js";
import { postAnnouncement } from "./announcements.js";
import { fileGradeAppeal, resolveGradeAppeal } from "./appeals.js";
import { dropEnrollment, enrollStudent } from "./enrollment.js";
import { gradeSubmission, publishAssignmentGrades, submitAssignment } from "./grading.js";

export const handlers: CommandHandlers = {
  assignCourseStaff,
  createCourse,
  createDepartment,
  dropEnrollment,
  enrollStudent,
  fileGradeAppeal,
  gradeSubmission,
  postAnnouncement,
  publishAssignmentGrades,
  publishCourse,
  resolveGradeAppeal,
  submitAssignment,
};
