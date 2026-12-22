import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTeacherReviewsTable1790000000000 implements MigrationInterface {
  name = 'CreateTeacherReviewsTable1790000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "teacher_reviews" (
        "id" varchar(64) PRIMARY KEY,
        "teacherId" varchar(64) NOT NULL,
        "teacherName" varchar(160) NOT NULL DEFAULT '',
        "courseId" varchar(64) NOT NULL,
        "courseTitle" varchar(200) NOT NULL DEFAULT '',
        "studentId" varchar(64) NOT NULL,
        "studentName" varchar(160) NOT NULL DEFAULT '',
        "studentAvatar" varchar(16) NOT NULL DEFAULT 'SV',
        "rating" integer NOT NULL DEFAULT 5,
        "comment" text NOT NULL DEFAULT '',
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "IDX_teacher_reviews_teacher" ON "teacher_reviews" ("teacherId");
      CREATE INDEX IF NOT EXISTS "IDX_teacher_reviews_course" ON "teacher_reviews" ("courseId");
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "teacher_reviews";`);
  }
}
