import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddConversationContextMode1770000000000 implements MigrationInterface {
  name = 'AddConversationContextMode1770000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "conversations"
        ADD COLUMN IF NOT EXISTS "contextMode" varchar(32) NOT NULL DEFAULT 'general';
      UPDATE "conversations"
      SET "contextMode" = CASE WHEN "courseId" IS NOT NULL THEN 'course_plus_general' ELSE 'general' END
      WHERE "contextMode" = 'general';
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "conversations" DROP COLUMN IF EXISTS "contextMode";`);
  }
}
