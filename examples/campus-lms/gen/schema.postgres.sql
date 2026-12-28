-- AUTO-GENERATED srv/1 PostgreSQL 18 DDL for Campus LMS & Grading Platform (campus-lms v1.0.0)

CREATE TABLE IF NOT EXISTS "_srv_options" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "set_key" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "color" TEXT,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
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
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY ("actor_id", "command", "idem_key")
);

CREATE TABLE IF NOT EXISTS "_srv_outbox" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "event_name" TEXT NOT NULL,
  "payload_json" JSONB NOT NULL,
  "actor_id" TEXT,
  "command" TEXT NOT NULL,
  "idempotency_key" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "processed_at" TIMESTAMPTZ(3)
);

CREATE INDEX IF NOT EXISTS "idx_srv_idempotency_expires_at" ON "_srv_idempotency" ("expires_at");
CREATE INDEX IF NOT EXISTS "idx_srv_outbox_processed_at" ON "_srv_outbox" ("processed_at");

CREATE TABLE IF NOT EXISTS "user" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "email" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'student',
  CHECK ("role" IN ('student', 'ta', 'instructor', 'registrar', 'admin'))
);

CREATE TABLE IF NOT EXISTS "department" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "parent_department_id" UUID,
  "group_id" UUID,
  "chair_id" UUID,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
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
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "code" TEXT NOT NULL UNIQUE,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "department_id" UUID NOT NULL,
  "term_id" UUID NOT NULL,
  "instructor_id" UUID NOT NULL,
  "prerequisite_course_id" UUID,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "capacity" BIGINT NOT NULL DEFAULT 30,
  "credits" BIGINT NOT NULL DEFAULT 3,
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
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "course_id" UUID NOT NULL,
  "author_id" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "pinned" BOOLEAN NOT NULL DEFAULT FALSE,
  "published_at" TIMESTAMPTZ(3),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("course_id") REFERENCES "course"("id") ON DELETE CASCADE,
  FOREIGN KEY ("author_id") REFERENCES "user"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_announcement_created_by_id" ON "announcement" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_announcement_course_id" ON "announcement" ("course_id");
CREATE INDEX IF NOT EXISTS "idx_announcement_author_id" ON "announcement" ("author_id");

CREATE TABLE IF NOT EXISTS "module" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "course_id" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "position" BIGINT NOT NULL DEFAULT 1,
  "topic_id" UUID,
  "published" BOOLEAN NOT NULL DEFAULT FALSE,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("course_id") REFERENCES "course"("id") ON DELETE CASCADE,
  FOREIGN KEY ("topic_id") REFERENCES "_srv_options"("id")
);

CREATE INDEX IF NOT EXISTS "idx_module_created_by_id" ON "module" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_module_course_id" ON "module" ("course_id");
CREATE INDEX IF NOT EXISTS "idx_module_topic_id" ON "module" ("topic_id");

CREATE TABLE IF NOT EXISTS "assignment" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "module_id" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "instructions" TEXT,
  "max_points" BIGINT NOT NULL DEFAULT 100,
  "due_at" TIMESTAMPTZ(3),
  "grades_published" BOOLEAN NOT NULL DEFAULT FALSE,
  "submission_type" TEXT NOT NULL DEFAULT 'text',
  CHECK ("submission_type" IN ('text', 'link', 'file')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("module_id") REFERENCES "module"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_assignment_created_by_id" ON "assignment" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_assignment_module_id" ON "assignment" ("module_id");

CREATE TABLE IF NOT EXISTS "audit_log" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "entity_type" TEXT NOT NULL,
  "entity_id" UUID NOT NULL,
  "action" TEXT NOT NULL,
  "actor_id" UUID,
  "summary" TEXT NOT NULL,
  "metadata" JSONB,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("actor_id") REFERENCES "user"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_audit_log_created_by_id" ON "audit_log" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_audit_log_actor_id" ON "audit_log" ("actor_id");

CREATE TABLE IF NOT EXISTS "course_staff" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "course_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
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
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "course_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'enrolled',
  "waitlist_position" BIGINT,
  "enrolled_at" TIMESTAMPTZ(3),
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
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "assignment_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "content" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'submitted',
  "submitted_at" TIMESTAMPTZ(3) NOT NULL,
  "score" DOUBLE PRECISION,
  "feedback" TEXT,
  "grade_published" BOOLEAN NOT NULL DEFAULT FALSE,
  "graded_by_id" UUID,
  "graded_at" TIMESTAMPTZ(3),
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
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "submission_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "resolution_note" TEXT,
  "resolved_by_id" UUID,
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
