import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1700000000000 implements MigrationInterface {
  name = 'InitialSchema1700000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE "contest_status_enum" AS ENUM ('draft', 'active', 'checking', 'finished');
      CREATE TYPE "participant_status_enum" AS ENUM ('new', 'pending', 'confirmed', 'cancelled');
      CREATE TYPE "broadcast_status_enum" AS ENUM ('draft', 'processing', 'completed', 'failed', 'cancelled');
      CREATE TYPE "broadcast_recipient_status_enum" AS ENUM ('pending', 'sent', 'failed', 'blocked');
    `);

    await queryRunner.query(`
      CREATE TABLE "users" (
        "id" bigint NOT NULL,
        "username" character varying(255),
        "full_name" character varying(255) NOT NULL,
        "is_blocked" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_users" PRIMARY KEY ("id")
      );
    `);

    await queryRunner.query(`
      CREATE TABLE "admins" (
        "user_id" bigint NOT NULL,
        "added_by" bigint NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_admins" PRIMARY KEY ("user_id")
      );
    `);

    await queryRunner.query(`
      CREATE TABLE "channels" (
        "id" SERIAL NOT NULL,
        "chat_id" bigint NOT NULL,
        "title" character varying(255) NOT NULL,
        "invite_link" character varying(512) NOT NULL,
        "is_active" boolean NOT NULL DEFAULT true,
        CONSTRAINT "pk_channels" PRIMARY KEY ("id"),
        CONSTRAINT "uq_channels_chat_id" UNIQUE ("chat_id")
      );
      CREATE INDEX "idx_channels_is_active" ON "channels" ("is_active");
    `);

    await queryRunner.query(`
      CREATE TABLE "contests" (
        "id" SERIAL NOT NULL,
        "status" "contest_status_enum" NOT NULL DEFAULT 'draft',
        "starts_at" timestamptz NOT NULL,
        "ends_at" timestamptz NOT NULL,
        "min_for_money" integer NOT NULL DEFAULT 0,
        "min_for_book" integer NOT NULL DEFAULT 0,
        CONSTRAINT "pk_contests" PRIMARY KEY ("id")
      );
      CREATE UNIQUE INDEX "uq_contests_single_active" ON "contests" ("status") WHERE "status" = 'active';
    `);

    await queryRunner.query(`
      CREATE TABLE "participants" (
        "contest_id" integer NOT NULL,
        "user_id" bigint NOT NULL,
        "referrer_id" bigint,
        "status" "participant_status_enum" NOT NULL DEFAULT 'new',
        "captcha_passed" boolean NOT NULL DEFAULT false,
        "was_member_before" boolean NOT NULL DEFAULT false,
        "is_banned" boolean NOT NULL DEFAULT false,
        "confirm_after" timestamptz,
        "confirmed_at" timestamptz,
        CONSTRAINT "pk_participants" PRIMARY KEY ("contest_id", "user_id"),
        CONSTRAINT "chk_participants_no_self_referral" CHECK ("referrer_id" <> "user_id"),
        CONSTRAINT "fk_participants_contest" FOREIGN KEY ("contest_id") REFERENCES "contests"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_participants_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
      );
      CREATE INDEX "idx_participants_contest_referrer_status" ON "participants" ("contest_id", "referrer_id", "status");
      CREATE INDEX "idx_participants_contest_status_confirm" ON "participants" ("contest_id", "status", "confirm_after");
      CREATE INDEX "idx_participants_user_id" ON "participants" ("user_id");
    `);

    await queryRunner.query(`
      CREATE TABLE "broadcasts" (
        "id" SERIAL NOT NULL,
        "admin_id" bigint NOT NULL,
        "from_chat_id" bigint NOT NULL,
        "message_id" bigint NOT NULL,
        "status" "broadcast_status_enum" NOT NULL DEFAULT 'draft',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_broadcasts" PRIMARY KEY ("id")
      );
      CREATE INDEX "idx_broadcasts_status" ON "broadcasts" ("status");
    `);

    await queryRunner.query(`
      CREATE TABLE "broadcast_recipients" (
        "broadcast_id" integer NOT NULL,
        "user_id" bigint NOT NULL,
        "status" "broadcast_recipient_status_enum" NOT NULL DEFAULT 'pending',
        CONSTRAINT "pk_broadcast_recipients" PRIMARY KEY ("broadcast_id", "user_id"),
        CONSTRAINT "fk_broadcast_recipients_broadcast" FOREIGN KEY ("broadcast_id") REFERENCES "broadcasts"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_broadcast_recipients_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
      );
      CREATE INDEX "idx_broadcast_recipients_broadcast_status" ON "broadcast_recipients" ("broadcast_id", "status");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "broadcast_recipients";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "broadcasts";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "participants";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "contests";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "channels";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "admins";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "users";`);

    await queryRunner.query(`DROP TYPE IF EXISTS "broadcast_recipient_status_enum";`);
    await queryRunner.query(`DROP TYPE IF EXISTS "broadcast_status_enum";`);
    await queryRunner.query(`DROP TYPE IF EXISTS "participant_status_enum";`);
    await queryRunner.query(`DROP TYPE IF EXISTS "contest_status_enum";`);
  }
}
