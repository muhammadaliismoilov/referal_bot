import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddContestPrizes1700000000001 implements MigrationInterface {
  name = 'AddContestPrizes1700000000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "contests"
      ADD COLUMN IF NOT EXISTS "prizes" jsonb NOT NULL DEFAULT '[]'::jsonb;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "contests"
      DROP COLUMN IF EXISTS "prizes";
    `);
  }
}
