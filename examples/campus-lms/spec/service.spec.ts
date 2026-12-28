import {
  allow,
  command,
  defineService,
  e,
  entity,
  enumType,
  event,
  f,
  forbid,
  port,
  rel,
  view,
} from "@srv/spec";

const CourseStatus = enumType("CourseStatus", ["draft", "published", "archived"]);
const StaffRole = enumType("StaffRole", ["ta", "co_instructor"]);
const EnrollmentStatus = enumType("EnrollmentStatus", [
  "enrolled",
  "waitlisted",
  "dropped",
  "completed",
]);
const SubmissionType = enumType("SubmissionType", ["text", "link", "file"]);
const SubmissionStatus = enumType("SubmissionStatus", ["submitted", "graded", "returned"]);
const AppealStatus = enumType("AppealStatus", ["open", "under_review", "resolved", "rejected"]);

export default defineService({
  service: {
    id: "campus-lms",
    name: "Campus LMS & Grading Platform",
    version: "1.0.0",
  },

  clients: {
    campus_web: {
      label: "Campus Web Portal",
      auth: "session",
      actor_kind: "user",
      default_exposed: true,
    },
    student_mobile: {
      label: "Student Mobile App",
      auth: "bearer",
      actor_kind: "user",
      default_exposed: true,
    },
    registrar_service: {
      label: "Registrar Integration Service",
      auth: "api_key",
      actor_kind: "service",
      default_exposed: false,
    },
    study_agent: {
      label: "AI Study Assistant Agent",
      auth: "api_key",
      actor_kind: "agent",
      default_exposed: false,
    },
  },

  auth: {
    roles: ["student", "ta", "instructor", "registrar", "admin"],
    default_role: "student",
  },

  types: [
    CourseStatus,
    StaffRole,
    EnrollmentStatus,
    SubmissionType,
    SubmissionStatus,
    AppealStatus,
  ],

  ports: [
    port("NotificationPort", {
      methods: {
        sendEmail: {
          input: {
            to: f.email(),
            subject: f.string().length(1, 200),
            body: f.string().length(1, 4000),
          },
          output: {
            sent: f.bool(),
          },
        },
      },
    }),
  ],

  events: [
    event("CoursePublished", {
      payload: {
        course_id: f.uuid(),
        code: f.string(),
        published_by_id: f.uuid(),
      },
    }),
    event("StudentEnrolled", {
      payload: {
        enrollment_id: f.uuid(),
        course_id: f.uuid(),
        student_id: f.uuid(),
      },
    }),
    event("StudentWaitlisted", {
      payload: {
        enrollment_id: f.uuid(),
        course_id: f.uuid(),
        student_id: f.uuid(),
        waitlist_position: f.int(),
      },
    }),
    event("StudentDropped", {
      payload: {
        enrollment_id: f.uuid(),
        course_id: f.uuid(),
        student_id: f.uuid(),
      },
    }),
    event("WaitlistPromoted", {
      payload: {
        enrollment_id: f.uuid(),
        course_id: f.uuid(),
        student_id: f.uuid(),
      },
    }),
    event("SubmissionCreated", {
      payload: {
        submission_id: f.uuid(),
        assignment_id: f.uuid(),
        student_id: f.uuid(),
      },
    }),
    event("SubmissionGraded", {
      payload: {
        submission_id: f.uuid(),
        assignment_id: f.uuid(),
        student_id: f.uuid(),
        score: f.float(),
        graded_by_id: f.uuid(),
      },
    }),
    event("GradesPublished", {
      payload: {
        assignment_id: f.uuid(),
        course_id: f.uuid(),
        published_count: f.int(),
      },
    }),
    event("GradeAppealCreated", {
      payload: {
        appeal_id: f.uuid(),
        submission_id: f.uuid(),
        student_id: f.uuid(),
      },
    }),
    event("GradeAppealResolved", {
      payload: {
        appeal_id: f.uuid(),
        submission_id: f.uuid(),
        status: f.ref(AppealStatus),
        resolved_by_id: f.uuid(),
      },
    }),
    event("AnnouncementPosted", {
      payload: {
        announcement_id: f.uuid(),
        course_id: f.uuid(),
        author_id: f.uuid(),
        title: f.string(),
      },
    }),
  ],

  entities: [
    entity("Department", {
      fields: {
        code: f.string().length(2, 20).unique(),
        name: f.string().length(2, 120),
        parent_department_id: f.ref("Department").onDelete("set_null").nullable(),
        group_id: f
          .choice("department_group", {
            managed_by_roles: ["registrar", "admin"],
          })
          .nullable(),
        chair_id: f.ref("User").onDelete("set_null").nullable(),
        active: f.bool().default(true),
      },
      relations: {
        child_departments: rel.hasMany("Department", "parent_department_id"),
        courses: rel.hasMany("Course", "department_id"),
      },
      invariants: {
        no_self_parent: e.or(
          e.isNull("row.parent_department_id"),
          e.neq("row.parent_department_id", "row.id"),
        ),
      },
      visibility: {
        row: allow.authenticated(),
      },
    }),

    entity("Course", {
      fields: {
        code: f.string().length(2, 24).unique(),
        title: f.string().length(2, 160),
        description: f.string().length(0, 2000).nullable(),
        department_id: f.ref("Department").onDelete("restrict"),
        term_id: f.choice("academic_term", {
          managed_by_roles: ["registrar", "admin"],
        }),
        instructor_id: f.ref("User").onDelete("restrict"),
        prerequisite_course_id: f.ref("Course").onDelete("set_null").nullable(),
        status: f.ref(CourseStatus).default("draft"),
        capacity: f.int().min(1).max(500).default(30),
        credits: f.int().min(1).max(12).default(3),
      },
      relations: {
        modules: rel.hasMany("Module", "course_id"),
        enrollments: rel.hasMany("Enrollment", "course_id"),
        staff: rel.hasMany("CourseStaff", "course_id"),
        announcements: rel.hasMany("Announcement", "course_id"),
      },
      invariants: {
        no_self_prereq: e.or(
          e.isNull("row.prerequisite_course_id"),
          e.neq("row.prerequisite_course_id", "row.id"),
        ),
      },
      visibility: {
        row: allow.any(
          allow.where(e.eq("row.status", "published")),
          allow.owner("instructor_id"),
          allow.role("registrar", "admin"),
          allow.where(e.exists("staff", "s", (s) => e.eq(s.user_id!, "actor.id"))),
        ),
      },
    }),

    entity("CourseStaff", {
      fields: {
        course_id: f.ref("Course").onDelete("cascade"),
        user_id: f.ref("User").onDelete("cascade"),
        staff_role: f.ref(StaffRole),
      },
      indexes: [{ fields: ["course_id", "user_id"], unique: true }],
      visibility: {
        row: allow.authenticated(),
      },
    }),

    entity("Enrollment", {
      fields: {
        course_id: f.ref("Course").onDelete("cascade"),
        student_id: f.ref("User").onDelete("restrict"),
        status: f.ref(EnrollmentStatus).default("enrolled"),
        waitlist_position: f.int().min(1).nullable(),
        enrolled_at: f.timestamp().nullable(),
      },
      indexes: [{ fields: ["course_id", "student_id"], unique: true }],
      visibility: {
        row: allow.any(
          allow.owner("student_id"),
          allow.role("registrar", "admin"),
          allow.where(e.exists("course", "c", (c) => e.eq(c.instructor_id!, "actor.id"))),
          allow.where(e.exists("course.staff", "s", (s) => e.eq(s.user_id!, "actor.id"))),
        ),
      },
    }),

    entity("Module", {
      fields: {
        course_id: f.ref("Course").onDelete("cascade"),
        title: f.string().length(2, 160),
        position: f.int().min(1).default(1),
        topic_id: f
          .choice("module_topic", {
            managed_by_roles: ["instructor", "admin"],
          })
          .nullable(),
        published: f.bool().default(false),
      },
      relations: {
        assignments: rel.hasMany("Assignment", "module_id"),
      },
      visibility: {
        row: allow.any(
          allow.where(e.eq("row.published", true)),
          allow.role("registrar", "admin", "instructor", "ta"),
        ),
      },
    }),

    entity("Assignment", {
      fields: {
        module_id: f.ref("Module").onDelete("cascade"),
        title: f.string().length(2, 160),
        instructions: f.string().length(0, 4000).nullable(),
        max_points: f.int().min(1).max(1000).default(100),
        due_at: f.timestamp().nullable(),
        grades_published: f.bool().default(false),
        submission_type: f.ref(SubmissionType).default("text"),
      },
      relations: {
        submissions: rel.hasMany("Submission", "assignment_id"),
      },
      visibility: {
        row: allow.authenticated(),
      },
    }),

    entity("Submission", {
      fields: {
        assignment_id: f.ref("Assignment").onDelete("cascade"),
        student_id: f.ref("User").onDelete("restrict"),
        content: f.string().length(1, 10000),
        status: f.ref(SubmissionStatus).default("submitted"),
        submitted_at: f.timestamp(),
        score: f.float().min(0).max(1000).nullable(),
        feedback: f.string().length(0, 4000).nullable(),
        grade_published: f.bool().default(false),
        graded_by_id: f.ref("User").onDelete("set_null").nullable(),
        graded_at: f.timestamp().nullable(),
      },
      indexes: [{ fields: ["assignment_id", "student_id"], unique: true }],
      visibility: {
        row: allow.any(
          allow.owner("student_id"),
          allow.role("registrar", "admin", "instructor"),
          allow.where(
            e.exists("assignment.module.course.staff", "s", (s) => e.eq(s.user_id!, "actor.id")),
          ),
        ),
        fields: {
          score: {
            permit: [
              allow.role("instructor", "ta", "registrar", "admin"),
              allow.all(allow.owner("student_id"), allow.where(e.eq("row.grade_published", true))),
            ],
            forbid: [
              forbid.all(forbid.role("student"), forbid.where(e.eq("row.grade_published", false))),
            ],
          },
          feedback: {
            permit: [
              allow.role("instructor", "ta", "registrar", "admin"),
              allow.all(allow.owner("student_id"), allow.where(e.eq("row.grade_published", true))),
            ],
            forbid: [
              forbid.all(forbid.role("student"), forbid.where(e.eq("row.grade_published", false))),
            ],
          },
          graded_at: {
            permit: [
              allow.role("instructor", "ta", "registrar", "admin"),
              allow.all(allow.owner("student_id"), allow.where(e.eq("row.grade_published", true))),
            ],
            forbid: [
              forbid.all(forbid.role("student"), forbid.where(e.eq("row.grade_published", false))),
            ],
          },
          graded_by_id: {
            permit: [
              allow.role("instructor", "ta", "registrar", "admin"),
              allow.all(allow.owner("student_id"), allow.where(e.eq("row.grade_published", true))),
            ],
            forbid: [
              forbid.all(forbid.role("student"), forbid.where(e.eq("row.grade_published", false))),
            ],
          },
        },
      },
    }),

    entity("Announcement", {
      fields: {
        course_id: f.ref("Course").onDelete("cascade"),
        author_id: f.ref("User").onDelete("restrict"),
        title: f.string().length(2, 160),
        body: f.string().length(1, 4000),
        pinned: f.bool().default(false),
        published_at: f.timestamp().nullable(),
      },
      visibility: {
        row: allow.authenticated(),
      },
    }),

    entity("GradeAppeal", {
      fields: {
        submission_id: f.ref("Submission").onDelete("cascade"),
        student_id: f.ref("User").onDelete("restrict"),
        reason: f.string().length(5, 2000),
        status: f.ref(AppealStatus).default("open"),
        resolution_note: f.string().length(0, 2000).nullable(),
        resolved_by_id: f.ref("User").onDelete("set_null").nullable(),
      },
      visibility: {
        row: allow.any(allow.owner("student_id"), allow.role("instructor", "registrar", "admin")),
      },
    }),

    entity("AuditLog", {
      fields: {
        entity_type: f.string().length(1, 80),
        entity_id: f.uuid(),
        action: f.string().length(1, 80),
        actor_id: f.ref("User").onDelete("set_null").nullable(),
        summary: f.string().length(1, 500),
        metadata: f.json().nullable(),
      },
      visibility: {
        row: allow.role("registrar", "admin"),
      },
    }),
  ],

  views: [
    view("departmentHierarchy", {
      from: "Department",
      fields: [
        "id",
        "code",
        "name",
        "parent_department_id",
        "group_id",
        "chair_id",
        "active",
        "created_at",
      ],
      clients: ["campus_web", "student_mobile", "registrar_service", "study_agent"],
      access: allow.authenticated(),
      query_limits: { max_depth: 3, default_limit: 20, max_limit: 100 },
      params: {
        active: f.bool().optional(),
        parent_department_id: f.uuid().optional(),
      },
      where: [
        { field: "active", param: "active", op: "eq", optional: true },
        {
          field: "parent_department_id",
          param: "parent_department_id",
          op: "eq",
          optional: true,
        },
      ],
      sort_by: ["code", "name", "created_at"],
      include: {
        parent_department: {
          fields: ["id", "code", "name"],
        },
        courses: {
          fields: ["id", "code", "title", "status", "capacity", "credits"],
          limit: 20,
          sort_by: [{ field: "code", dir: "asc" }],
          include: {
            modules: {
              fields: ["id", "title", "position", "published"],
              limit: 20,
              sort_by: [{ field: "position", dir: "asc" }],
              include: {
                assignments: {
                  fields: ["id", "title", "max_points", "due_at", "grades_published"],
                  limit: 20,
                  sort_by: [{ field: "due_at", dir: "asc" }],
                },
              },
            },
          },
        },
      },
    }),

    view("courseCatalog", {
      from: "Course",
      fields: [
        "id",
        "code",
        "title",
        "description",
        "department_id",
        "term_id",
        "instructor_id",
        "prerequisite_course_id",
        "status",
        "capacity",
        "credits",
        "version",
        "created_at",
      ],
      clients: ["campus_web", "student_mobile", "registrar_service", "study_agent"],
      access: allow.authenticated(),
      query_limits: { max_depth: 3, default_limit: 25, max_limit: 100 },
      params: {
        search: f.string().optional(),
        department_id: f.uuid().optional(),
        term_id: f.uuid().optional(),
        statuses: f.array(f.ref(CourseStatus)).optional(),
      },
      where: [
        { field: "title", param: "search", op: "contains", optional: true },
        {
          field: "department_id",
          param: "department_id",
          op: "eq",
          optional: true,
        },
        { field: "term_id", param: "term_id", op: "eq", optional: true },
        { field: "status", param: "statuses", op: "in", optional: true },
      ],
      sort_by: ["code", "title", "credits", "created_at"],
      include: {
        department: {
          fields: ["id", "code", "name", "parent_department_id"],
        },
        term: {
          fields: ["id", "label", "active"],
        },
        instructor: {
          fields: ["id", "name"],
        },
        prerequisite_course: {
          fields: ["id", "code", "title"],
        },
      },
    }),

    view("courseDeepOutline", {
      from: "Course",
      fields: ["id", "code", "title", "status", "capacity", "credits", "version"],
      clients: ["campus_web", "student_mobile", "study_agent"],
      access: allow.authenticated(),
      query_limits: { max_depth: 3, default_limit: 20, max_limit: 50 },
      params: {
        code: f.string().optional(),
      },
      where: [{ field: "code", param: "code", op: "eq", optional: true }],
      sort_by: ["code", "title"],
      include: {
        department: {
          fields: ["id", "code", "name"],
        },
        instructor: {
          fields: ["id", "name"],
        },
        modules: {
          fields: ["id", "title", "position", "published"],
          limit: 30,
          sort_by: [{ field: "position", dir: "asc" }],
          include: {
            assignments: {
              fields: ["id", "title", "max_points", "due_at", "grades_published"],
              limit: 30,
              sort_by: [{ field: "due_at", dir: "asc" }],
              include: {
                submissions: {
                  fields: [
                    "id",
                    "student_id",
                    "status",
                    "submitted_at",
                    "score",
                    "feedback",
                    "grade_published",
                    "graded_at",
                    "graded_by_id",
                  ],
                  limit: 50,
                  sort_by: [{ field: "submitted_at", dir: "desc" }],
                },
              },
            },
          },
        },
      },
    }),

    view("assignmentSubmissions", {
      from: "Submission",
      fields: [
        "id",
        "assignment_id",
        "student_id",
        "content",
        "status",
        "submitted_at",
        "score",
        "feedback",
        "grade_published",
        "graded_by_id",
        "graded_at",
        "version",
      ],
      clients: ["campus_web", "student_mobile", "registrar_service"],
      access: allow.authenticated(),
      params: {
        assignment_id: f.uuid().optional(),
        status: f.ref(SubmissionStatus).optional(),
        grade_published: f.bool().optional(),
        min_score: f.float().optional(),
      },
      where: [
        {
          field: "assignment_id",
          param: "assignment_id",
          op: "eq",
          optional: true,
        },
        { field: "status", param: "status", op: "eq", optional: true },
        {
          field: "grade_published",
          param: "grade_published",
          op: "eq",
          optional: true,
        },
        { field: "score", param: "min_score", op: "gte", optional: true },
      ],
      sort_by: ["submitted_at", "score", "status"],
      include: {
        assignment: {
          fields: ["id", "title", "max_points", "grades_published"],
        },
        student: {
          fields: ["id", "name"],
        },
        graded_by: {
          fields: ["id", "name"],
        },
      },
    }),

    view("myEnrollments", {
      from: "Enrollment",
      fields: [
        "id",
        "course_id",
        "student_id",
        "status",
        "waitlist_position",
        "enrolled_at",
        "version",
        "created_at",
      ],
      clients: ["campus_web", "student_mobile", "registrar_service", "study_agent"],
      access: allow.authenticated(),
      params: {
        course_id: f.uuid().optional(),
        status: f.ref(EnrollmentStatus).optional(),
      },
      where: [
        { field: "course_id", param: "course_id", op: "eq", optional: true },
        { field: "status", param: "status", op: "eq", optional: true },
      ],
      sort_by: ["created_at", "waitlist_position"],
      include: {
        course: {
          fields: ["id", "code", "title", "status", "capacity"],
        },
        student: {
          fields: ["id", "name"],
        },
      },
    }),

    view("courseWaitlist", {
      from: "Enrollment",
      fields: ["id", "course_id", "student_id", "status", "waitlist_position", "created_at"],
      clients: ["campus_web", "registrar_service"],
      access: {
        permit: [allow.role("instructor", "registrar", "admin")],
        forbid: [forbid.role("student", "ta"), forbid.actorKind("agent")],
      },
      row_scope: allow.where(e.eq("row.status", "waitlisted")),
      params: {
        course_id: f.uuid().optional(),
      },
      where: [{ field: "course_id", param: "course_id", op: "eq", optional: true }],
      sort_by: ["waitlist_position", "created_at"],
      include: {
        course: {
          fields: ["id", "code", "title", "capacity"],
        },
        student: {
          fields: ["id", "name"],
        },
      },
    }),

    view("gradeAppealsQueue", {
      from: "GradeAppeal",
      fields: [
        "id",
        "submission_id",
        "student_id",
        "reason",
        "status",
        "resolution_note",
        "resolved_by_id",
        "version",
        "created_at",
      ],
      clients: ["campus_web", "student_mobile"],
      access: {
        permit: [allow.role("student", "ta", "instructor", "registrar", "admin")],
        forbid: [forbid.actorKind("agent")],
      },
      params: {
        status: f.ref(AppealStatus).optional(),
      },
      where: [{ field: "status", param: "status", op: "eq", optional: true }],
      sort_by: ["created_at", "status"],
      include: {
        submission: {
          fields: ["id", "assignment_id", "score", "status", "grade_published"],
        },
        student: {
          fields: ["id", "name"],
        },
        resolved_by: {
          fields: ["id", "name"],
        },
      },
    }),

    view("auditLogList", {
      from: "AuditLog",
      fields: [
        "id",
        "entity_type",
        "entity_id",
        "action",
        "actor_id",
        "summary",
        "metadata",
        "created_at",
      ],
      clients: ["campus_web", "registrar_service"],
      access: {
        permit: [allow.role("registrar", "admin")],
        forbid: [forbid.role("student", "ta", "instructor"), forbid.actorKind("agent")],
      },
      params: {
        entity_type: f.string().optional(),
        action_prefix: f.string().optional(),
      },
      where: [
        {
          field: "entity_type",
          param: "entity_type",
          op: "eq",
          optional: true,
        },
        {
          field: "action",
          param: "action_prefix",
          op: "starts_with",
          optional: true,
        },
      ],
      sort_by: ["created_at", "action"],
      include: {
        actor: {
          fields: ["id", "name"],
        },
      },
    }),
  ],

  commands: [
    command("createDepartment", {
      clients: ["campus_web", "registrar_service"],
      access: {
        permit: [allow.role("registrar", "admin")],
        forbid: [forbid.actorKind("agent")],
      },
      input: {
        code: f.string().length(2, 20),
        name: f.string().length(2, 120),
        parent_department_id: f.uuid().nullable().optional(),
        group_id: f.uuid().nullable().optional(),
        chair_id: f.uuid().nullable().optional(),
      },
      output: {
        id: f.uuid(),
        code: f.string(),
        name: f.string(),
      },
      reads: ["Department"],
      writes: ["Department", "AuditLog"],
      errors: {
        DuplicateDepartmentCode: 409,
        ParentDepartmentNotFound: 404,
      },
    }),

    command("createCourse", {
      clients: ["campus_web", "registrar_service"],
      idempotency: "optional",
      access: {
        permit: [allow.role("registrar", "admin")],
        forbid: [forbid.actorKind("agent")],
      },
      input: {
        code: f.string().length(2, 24),
        title: f.string().length(2, 160),
        description: f.string().length(0, 2000).nullable().optional(),
        department_id: f.uuid(),
        term_id: f.uuid(),
        instructor_id: f.uuid(),
        prerequisite_course_id: f.uuid().nullable().optional(),
        capacity: f.int().min(1).max(500).default(30),
        credits: f.int().min(1).max(12).default(3),
      },
      output: {
        id: f.uuid(),
        code: f.string(),
        status: f.ref(CourseStatus),
        version: f.int(),
      },
      reads: ["Department", "Course"],
      writes: ["Course", "AuditLog"],
      errors: {
        DuplicateCourseCode: 409,
        DepartmentNotFound: 404,
        PrerequisiteNotFound: 404,
      },
    }),

    command("publishCourse", {
      clients: ["campus_web", "registrar_service"],
      target: {
        name: "course",
        entity: "Course",
        by: "course_id",
        lock: "for_update",
        optimistic_lock_param: "expected_version",
        not_found_error: "CourseNotFound",
        conflict_error: "VersionConflict",
      },
      access: {
        permit: [allow.owner("instructor_id"), allow.role("registrar", "admin")],
        forbid: [forbid.role("student", "ta"), forbid.actorKind("agent")],
      },
      input: {
        course_id: f.uuid(),
        expected_version: f.int().min(1),
      },
      output: {
        id: f.uuid(),
        status: f.ref(CourseStatus),
        version: f.int(),
      },
      writes: ["Course", "AuditLog"],
      emits: ["CoursePublished"],
      errors: {
        CourseNotFound: 404,
        VersionConflict: 409,
        CourseAlreadyPublished: 409,
      },
    }),

    command("assignCourseStaff", {
      clients: ["campus_web", "registrar_service"],
      target: {
        name: "course",
        entity: "Course",
        by: "course_code",
        field: "code",
        not_found_error: "CourseNotFound",
      },
      access: {
        permit: [allow.owner("instructor_id"), allow.role("registrar", "admin")],
        forbid: [forbid.role("student", "ta"), forbid.actorKind("agent")],
      },
      input: {
        course_code: f.string().length(2, 24),
        user_id: f.uuid(),
        staff_role: f.ref(StaffRole),
      },
      output: {
        id: f.uuid(),
        course_id: f.uuid(),
        user_id: f.uuid(),
        staff_role: f.ref(StaffRole),
      },
      reads: ["User", "CourseStaff"],
      writes: ["CourseStaff", "AuditLog"],
      errors: {
        CourseNotFound: 404,
        UserNotFound: 404,
        AlreadyAssigned: 409,
      },
    }),

    command("enrollStudent", {
      clients: ["campus_web", "student_mobile", "registrar_service"],
      idempotency: "required",
      cache_domain_errors: true,
      target: {
        name: "course",
        entity: "Course",
        by: "course_id",
        lock: "for_update",
        not_found_error: "CourseNotFound",
      },
      access: {
        permit: [allow.role("student", "ta", "registrar", "admin")],
        forbid: [forbid.actorKind("agent")],
      },
      input: {
        course_id: f.uuid(),
        student_id: f.uuid().optional(),
      },
      output: {
        enrollment_id: f.uuid(),
        status: f.ref(EnrollmentStatus),
        waitlist_position: f.int().nullable(),
      },
      reads: ["Course", "Enrollment"],
      writes: ["Enrollment", "AuditLog"],
      emits: ["StudentEnrolled", "StudentWaitlisted"],
      errors: {
        CourseNotFound: 404,
        CourseNotPublished: 409,
        AlreadyEnrolled: 409,
        ForbiddenStudentTarget: 403,
      },
    }),

    command("dropEnrollment", {
      clients: ["campus_web", "student_mobile", "registrar_service"],
      target: {
        name: "enrollment",
        entity: "Enrollment",
        by: "enrollment_id",
        lock: "for_update",
        optimistic_lock_param: "expected_version",
        not_found_error: "EnrollmentNotFound",
        conflict_error: "VersionConflict",
      },
      access: {
        permit: [allow.owner("student_id"), allow.role("registrar", "admin")],
        forbid: [forbid.actorKind("agent")],
      },
      input: {
        enrollment_id: f.uuid(),
        expected_version: f.int().min(1),
      },
      output: {
        enrollment_id: f.uuid(),
        status: f.ref(EnrollmentStatus),
        promoted_enrollment_id: f.uuid().nullable(),
      },
      reads: ["Course", "Enrollment"],
      writes: ["Enrollment", "AuditLog"],
      emits: ["StudentDropped", "WaitlistPromoted"],
      errors: {
        EnrollmentNotFound: 404,
        VersionConflict: 409,
        AlreadyDropped: 409,
      },
    }),

    command("submitAssignment", {
      clients: ["campus_web", "student_mobile"],
      idempotency: "required",
      access: {
        permit: [allow.role("student", "ta")],
        forbid: [forbid.actorKind("agent"), forbid.actorKind("service")],
      },
      input: {
        assignment_id: f.uuid(),
        content: f.string().length(1, 10000),
      },
      output: {
        submission_id: f.uuid(),
        status: f.ref(SubmissionStatus),
        submitted_at: f.timestamp(),
      },
      reads: ["Assignment", "Module", "Enrollment", "Submission"],
      writes: ["Submission", "AuditLog"],
      emits: ["SubmissionCreated"],
      errors: {
        AssignmentNotFound: 404,
        NotEnrolled: 403,
        AlreadySubmitted: 409,
      },
    }),

    command("gradeSubmission", {
      clients: ["campus_web"],
      idempotency: "optional",
      target: {
        name: "submission",
        entity: "Submission",
        by: "submission_id",
        lock: "for_update",
        optimistic_lock_param: "expected_version",
        not_found_error: "SubmissionNotFound",
        conflict_error: "VersionConflict",
        on_not_found: "forbid",
      },
      access: {
        permit: [allow.role("instructor", "ta", "admin")],
        forbid: [
          forbid.owner("student_id"),
          forbid.role("student", "registrar"),
          forbid.actorKind("agent"),
        ],
      },
      input: {
        submission_id: f.uuid(),
        expected_version: f.int().min(1),
        score: f.float().min(0).max(1000),
        feedback: f.string().length(0, 4000).nullable().optional(),
      },
      output: {
        submission_id: f.uuid(),
        status: f.ref(SubmissionStatus),
        score: f.float(),
        version: f.int(),
      },
      reads: ["Assignment", "Module", "Course", "CourseStaff"],
      writes: ["Submission", "AuditLog"],
      emits: ["SubmissionGraded"],
      errors: {
        SubmissionNotFound: 404,
        VersionConflict: 409,
        ScoreExceedsMax: 422,
        NotCourseStaff: 403,
      },
    }),

    command("publishAssignmentGrades", {
      clients: ["campus_web"],
      target: {
        name: "assignment",
        entity: "Assignment",
        by: "assignment_id",
        lock: "for_update",
        optimistic_lock_param: "expected_version",
        not_found_error: "AssignmentNotFound",
        conflict_error: "VersionConflict",
      },
      access: {
        permit: [allow.role("instructor", "admin")],
        forbid: [forbid.role("student", "ta", "registrar"), forbid.actorKind("agent")],
      },
      input: {
        assignment_id: f.uuid(),
        expected_version: f.int().min(1),
      },
      output: {
        assignment_id: f.uuid(),
        published_count: f.int(),
        version: f.int(),
      },
      reads: ["Module", "Course", "Submission", "User"],
      writes: ["Assignment", "Submission", "AuditLog"],
      emits: ["GradesPublished"],
      uses_ports: ["NotificationPort"],
      errors: {
        AssignmentNotFound: 404,
        VersionConflict: 409,
        NotCourseInstructor: 403,
      },
    }),

    command("fileGradeAppeal", {
      clients: ["campus_web", "student_mobile"],
      access: {
        permit: [allow.role("student", "ta")],
        forbid: [forbid.actorKind("agent"), forbid.actorKind("service")],
      },
      input: {
        submission_id: f.uuid(),
        reason: f.string().length(5, 2000),
      },
      output: {
        appeal_id: f.uuid(),
        status: f.ref(AppealStatus),
      },
      reads: ["Submission", "GradeAppeal"],
      writes: ["GradeAppeal", "AuditLog"],
      emits: ["GradeAppealCreated"],
      errors: {
        SubmissionNotFound: 404,
        NotSubmissionOwner: 403,
        GradeNotPublished: 409,
        AppealAlreadyOpen: 409,
      },
    }),

    command("resolveGradeAppeal", {
      clients: ["campus_web"],
      target: {
        name: "appeal",
        entity: "GradeAppeal",
        by: "appeal_id",
        lock: "for_update",
        optimistic_lock_param: "expected_version",
        not_found_error: "AppealNotFound",
        conflict_error: "VersionConflict",
      },
      access: {
        permit: [allow.role("instructor", "admin")],
        forbid: [
          forbid.owner("student_id"),
          forbid.role("student", "ta", "registrar"),
          forbid.actorKind("agent"),
        ],
      },
      input: {
        appeal_id: f.uuid(),
        expected_version: f.int().min(1),
        status: f.ref(AppealStatus),
        resolution_note: f.string().length(2, 2000),
      },
      output: {
        appeal_id: f.uuid(),
        status: f.ref(AppealStatus),
        version: f.int(),
      },
      reads: ["Submission", "Assignment", "Module", "Course"],
      writes: ["GradeAppeal", "AuditLog"],
      emits: ["GradeAppealResolved"],
      errors: {
        AppealNotFound: 404,
        VersionConflict: 409,
        InvalidAppealStatus: 422,
        NotCourseInstructor: 403,
      },
    }),

    command("postAnnouncement", {
      clients: ["campus_web", "student_mobile"],
      target: {
        name: "course",
        entity: "Course",
        by: "course_id",
        not_found_error: "CourseNotFound",
      },
      access: {
        permit: [allow.role("instructor", "ta", "admin")],
        forbid: [forbid.role("student"), forbid.actorKind("agent")],
      },
      input: {
        course_id: f.uuid(),
        title: f.string().length(2, 160),
        body: f.string().length(1, 4000),
        pinned: f.bool().default(false),
      },
      output: {
        announcement_id: f.uuid(),
        course_id: f.uuid(),
        published_at: f.timestamp(),
      },
      reads: ["CourseStaff"],
      writes: ["Announcement", "AuditLog"],
      emits: ["AnnouncementPosted"],
      uses_ports: ["NotificationPort"],
      errors: {
        CourseNotFound: 404,
        NotCourseStaff: 403,
      },
    }),
  ],
});
