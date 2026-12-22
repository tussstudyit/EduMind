import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPasswordResetFrontendOrigin1780000000000 implements MigrationInterface {
  name = 'AddPasswordResetFrontendOrigin1780000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "password_reset_requests" ADD COLUMN IF NOT EXISTS "frontendOrigin" varchar(512) NULL');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "password_reset_requests" DROP COLUMN IF EXISTS "frontendOrigin"');
  }
}
