import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCourseReportsTable1795000000000 implements MigrationInterface {
  name = 'CreateCourseReportsTable1795000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "course_reports" (
        "id" varchar(64) PRIMARY KEY,
        "courseId" varchar(64) NOT NULL,
        "courseTitle" varchar(200) NOT NULL DEFAULT '',
        "teacherId" varchar(64) NOT NULL DEFAULT '',
        "teacherName" varchar(160) NOT NULL DEFAULT '',
        "reporterId" varchar(64) NOT NULL,
        "reporterName" varchar(160) NOT NULL DEFAULT '',
        "reporterEmail" varchar(180) NOT NULL DEFAULT '',
        "reason" varchar(160) NOT NULL DEFAULT '',
        "details" text NOT NULL DEFAULT '',
        "status" varchar(32) NOT NULL DEFAULT 'pending',
        "adminActionNote" text NOT NULL DEFAULT '',
        "n8nSynced" boolean NOT NULL DEFAULT true,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "resolvedAt" timestamptz NULL
      );
      CREATE INDEX IF NOT EXISTS "IDX_course_reports_course" ON "course_reports" ("courseId");
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "course_reports";`);
  }
}
