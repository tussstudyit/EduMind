import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddLessonStatusColumn1780000000000 implements MigrationInterface {
  name = 'AddLessonStatusColumn1780000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "lessons"
        ADD COLUMN IF NOT EXISTS "status" varchar(16) NOT NULL DEFAULT 'published';
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "lessons" DROP COLUMN IF EXISTS "status";`);
  }
}
