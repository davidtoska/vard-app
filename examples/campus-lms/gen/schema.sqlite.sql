-- AUTO-GENERATED srv/1 SQLite DDL for Campus LMS & Grading Platform (campus-lms v1.0.0)

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS "_srv_options" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "set_key" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "color" TEXT,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "active" INTEGER NOT NULL DEFAULT 1,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  UNIQUE ("set_key", "key")
);

CREATE TABLE IF NOT EXISTS "_srv_idempotency" (
  "actor_id" TEXT NOT NULL,
  "command" TEXT NOT NULL,
  "idem_key" TEXT NOT NULL,
  "request_hash" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "response_status" INTEGER,
  "response_body" TEXT,
  "invalidates_json" TEXT,
  "created_at" TEXT NOT NULL,
  "expires_at" TEXT NOT NULL,
  PRIMARY KEY ("actor_id", "command", "idem_key")
);

CREATE TABLE IF NOT EXISTS "_srv_outbox" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "event_name" TEXT NOT NULL,
  "payload_json" TEXT NOT NULL,
  "actor_id" TEXT,
  "command" TEXT NOT NULL,
  "idempotency_key" TEXT,
  "created_at" TEXT NOT NULL,
  "processed_at" TEXT
);

CREATE INDEX IF NOT EXISTS "idx_srv_idempotency_expires_at" ON "_srv_idempotency" ("expires_at");
CREATE INDEX IF NOT EXISTS "idx_srv_outbox_processed_at" ON "_srv_outbox" ("processed_at");

CREATE TABLE IF NOT EXISTS "user" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "email" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'student',
  CHECK ("role" IN ('student', 'ta', 'instructor', 'registrar', 'admin'))
);

CREATE TABLE IF NOT EXISTS "department" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "parent_department_id" TEXT,
  "group_id" TEXT,
  "chair_id" TEXT,
  "active" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "chk_department_no_self_parent" CHECK ((("parent_department_id" IS NULL) OR ("parent_department_id" <> "id"))),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("parent_department_id") REFERENCES "department"("id") ON DELETE SET NULL,
  FOREIGN KEY ("group_id") REFERENCES "_srv_options"("id"),
  FOREIGN KEY ("chair_id") REFERENCES "user"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_department_created_by_id" ON "department" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_department_parent_department_id" ON "department" ("parent_department_id");
CREATE INDEX IF NOT EXISTS "idx_department_group_id" ON "department" ("group_id");
CREATE INDEX IF NOT EXISTS "idx_department_chair_id" ON "department" ("chair_id");

CREATE TABLE IF NOT EXISTS "course" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "code" TEXT NOT NULL UNIQUE,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "department_id" TEXT NOT NULL,
  "term_id" TEXT NOT NULL,
  "instructor_id" TEXT NOT NULL,
  "prerequisite_course_id" TEXT,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "capacity" INTEGER NOT NULL DEFAULT 30,
  "credits" INTEGER NOT NULL DEFAULT 3,
  CHECK ("status" IN ('draft', 'published', 'archived')),
  CONSTRAINT "chk_course_no_self_prereq" CHECK ((("prerequisite_course_id" IS NULL) OR ("prerequisite_course_id" <> "id"))),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("department_id") REFERENCES "department"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("term_id") REFERENCES "_srv_options"("id"),
  FOREIGN KEY ("instructor_id") REFERENCES "user"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("prerequisite_course_id") REFERENCES "course"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_course_created_by_id" ON "course" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_course_department_id" ON "course" ("department_id");
CREATE INDEX IF NOT EXISTS "idx_course_term_id" ON "course" ("term_id");
CREATE INDEX IF NOT EXISTS "idx_course_instructor_id" ON "course" ("instructor_id");
CREATE INDEX IF NOT EXISTS "idx_course_prerequisite_course_id" ON "course" ("prerequisite_course_id");

CREATE TABLE IF NOT EXISTS "announcement" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "course_id" TEXT NOT NULL,
  "author_id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "pinned" INTEGER NOT NULL DEFAULT 0,
  "published_at" TEXT,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("course_id") REFERENCES "course"("id") ON DELETE CASCADE,
  FOREIGN KEY ("author_id") REFERENCES "user"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_announcement_created_by_id" ON "announcement" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_announcement_course_id" ON "announcement" ("course_id");
CREATE INDEX IF NOT EXISTS "idx_announcement_author_id" ON "announcement" ("author_id");

CREATE TABLE IF NOT EXISTS "module" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "course_id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 1,
  "topic_id" TEXT,
  "published" INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("course_id") REFERENCES "course"("id") ON DELETE CASCADE,
  FOREIGN KEY ("topic_id") REFERENCES "_srv_options"("id")
);

CREATE INDEX IF NOT EXISTS "idx_module_created_by_id" ON "module" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_module_course_id" ON "module" ("course_id");
CREATE INDEX IF NOT EXISTS "idx_module_topic_id" ON "module" ("topic_id");

CREATE TABLE IF NOT EXISTS "assignment" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "module_id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "instructions" TEXT,
  "max_points" INTEGER NOT NULL DEFAULT 100,
  "due_at" TEXT,
  "grades_published" INTEGER NOT NULL DEFAULT 0,
  "submission_type" TEXT NOT NULL DEFAULT 'text',
  CHECK ("submission_type" IN ('text', 'link', 'file')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("module_id") REFERENCES "module"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_assignment_created_by_id" ON "assignment" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_assignment_module_id" ON "assignment" ("module_id");

CREATE TABLE IF NOT EXISTS "audit_log" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "entity_type" TEXT NOT NULL,
  "entity_id" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "actor_id" TEXT,
  "summary" TEXT NOT NULL,
  "metadata" TEXT,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("actor_id") REFERENCES "user"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_audit_log_created_by_id" ON "audit_log" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_audit_log_actor_id" ON "audit_log" ("actor_id");

CREATE TABLE IF NOT EXISTS "course_staff" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "course_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "staff_role" TEXT NOT NULL,
  CHECK ("staff_role" IN ('ta', 'co_instructor')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("course_id") REFERENCES "course"("id") ON DELETE CASCADE,
  FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_course_staff_created_by_id" ON "course_staff" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_course_staff_course_id" ON "course_staff" ("course_id");
CREATE INDEX IF NOT EXISTS "idx_course_staff_user_id" ON "course_staff" ("user_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_course_staff_course_id_user_id" ON "course_staff" ("course_id", "user_id");

CREATE TABLE IF NOT EXISTS "enrollment" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "course_id" TEXT NOT NULL,
  "student_id" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'enrolled',
  "waitlist_position" INTEGER,
  "enrolled_at" TEXT,
  CHECK ("status" IN ('enrolled', 'waitlisted', 'dropped', 'completed')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("course_id") REFERENCES "course"("id") ON DELETE CASCADE,
  FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_enrollment_created_by_id" ON "enrollment" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_enrollment_course_id" ON "enrollment" ("course_id");
CREATE INDEX IF NOT EXISTS "idx_enrollment_student_id" ON "enrollment" ("student_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_enrollment_course_id_student_id" ON "enrollment" ("course_id", "student_id");

CREATE TABLE IF NOT EXISTS "submission" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "assignment_id" TEXT NOT NULL,
  "student_id" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'submitted',
  "submitted_at" TEXT NOT NULL,
  "score" REAL,
  "feedback" TEXT,
  "grade_published" INTEGER NOT NULL DEFAULT 0,
  "graded_by_id" TEXT,
  "graded_at" TEXT,
  CHECK ("status" IN ('submitted', 'graded', 'returned')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("assignment_id") REFERENCES "assignment"("id") ON DELETE CASCADE,
  FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("graded_by_id") REFERENCES "user"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_submission_created_by_id" ON "submission" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_submission_assignment_id" ON "submission" ("assignment_id");
CREATE INDEX IF NOT EXISTS "idx_submission_student_id" ON "submission" ("student_id");
CREATE INDEX IF NOT EXISTS "idx_submission_graded_by_id" ON "submission" ("graded_by_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_submission_assignment_id_student_id" ON "submission" ("assignment_id", "student_id");

CREATE TABLE IF NOT EXISTS "grade_appeal" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "submission_id" TEXT NOT NULL,
  "student_id" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "resolution_note" TEXT,
  "resolved_by_id" TEXT,
  CHECK ("status" IN ('open', 'under_review', 'resolved', 'rejected')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("submission_id") REFERENCES "submission"("id") ON DELETE CASCADE,
  FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("resolved_by_id") REFERENCES "user"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_grade_appeal_created_by_id" ON "grade_appeal" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_grade_appeal_submission_id" ON "grade_appeal" ("submission_id");
CREATE INDEX IF NOT EXISTS "idx_grade_appeal_student_id" ON "grade_appeal" ("student_id");
CREATE INDEX IF NOT EXISTS "idx_grade_appeal_resolved_by_id" ON "grade_appeal" ("resolved_by_id");
