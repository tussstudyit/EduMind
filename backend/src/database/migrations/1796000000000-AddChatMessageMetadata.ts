import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddChatMessageMetadata1796000000000 implements MigrationInterface {
  name = 'AddChatMessageMetadata1796000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "chat_messages"
        ADD COLUMN IF NOT EXISTS "modelUsed" varchar(120) NULL,
        ADD COLUMN IF NOT EXISTS "sources" jsonb NULL;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "chat_messages"
        DROP COLUMN IF EXISTS "sources",
        DROP COLUMN IF EXISTS "modelUsed";
    `);
  }
}
