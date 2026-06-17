import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCallingSchema1749513600000 implements MigrationInterface {
  name = 'CreateCallingSchema1749513600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "organisations" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "name" character varying(200) NOT NULL,
        "timezone" character varying(50) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_organisations" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "lead_lists" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "name" character varying(200) NOT NULL,
        "imported_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "total_rows" integer NOT NULL,
        "accepted_rows" integer NOT NULL,
        "rejected_rows" integer NOT NULL,
        "duplicate_rows" integer NOT NULL,
        "organisation_id" uuid NOT NULL,
        "imported_by" uuid,
        CONSTRAINT "PK_lead_lists" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "leads" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "phone" character varying(20) NOT NULL,
        "first_name" character varying(100),
        "last_name" character varying(100),
        "email" character varying(255),
        "status" character varying NOT NULL DEFAULT 'new',
        "call_attempt_count" integer NOT NULL DEFAULT 0,
        "last_disposition" character varying(50),
        "last_called_at" TIMESTAMPTZ,
        "opt_out_flag" boolean NOT NULL DEFAULT false,
        "opt_out_at" TIMESTAMPTZ,
        "custom_fields" jsonb,
        "organisation_id" uuid NOT NULL,
        "lead_list_id" uuid NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_leads" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_leads_phone_org" ON "leads" ("phone", "organisation_id")
    `);

    await queryRunner.query(`
      CREATE TABLE "dispositions" (
        "code" character varying(50) NOT NULL,
        "label" character varying(200) NOT NULL,
        "category" character varying NOT NULL,
        "is_terminal" boolean NOT NULL,
        "requires_callback" boolean NOT NULL,
        "organisation_id" uuid,
        CONSTRAINT "PK_dispositions" PRIMARY KEY ("code")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "campaigns" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "name" character varying(200) NOT NULL,
        "status" character varying NOT NULL DEFAULT 'draft',
        "dialing_mode" character varying NOT NULL,
        "caller_id" character varying(20) NOT NULL,
        "permitted_hours_start" TIME NOT NULL,
        "permitted_hours_end" TIME NOT NULL,
        "timezone" character varying(50) NOT NULL,
        "max_attempts_per_lead" integer NOT NULL DEFAULT 3,
        "dial_ratio" decimal(3,1) NOT NULL DEFAULT 1.5,
        "abandon_rate_cap" decimal(4,3) NOT NULL DEFAULT 0.025,
        "vapi_config" jsonb NOT NULL,
        "amd_action" character varying NOT NULL DEFAULT 'hangup',
        "organisation_id" uuid NOT NULL,
        "created_by" uuid,
        "started_at" TIMESTAMPTZ,
        "paused_at" TIMESTAMPTZ,
        "completed_at" TIMESTAMPTZ,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_campaigns" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "call_records" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "lead_id" uuid NOT NULL,
        "campaign_id" uuid NOT NULL,
        "agent_id" uuid,
        "direction" character varying NOT NULL DEFAULT 'outbound',
        "dialed_at" TIMESTAMPTZ NOT NULL,
        "connected_at" TIMESTAMPTZ,
        "ended_at" TIMESTAMPTZ,
        "duration_seconds" integer,
        "sip_result_code" character varying(10),
        "disposition_code" character varying(50),
        "ai_session_id" character varying(200),
        "recording_ref" character varying(500),
        "amd_result" character varying,
        "taken_over_by" uuid,
        "taken_over_at" TIMESTAMPTZ,
        "notes" text,
        "ai_first_byte_ms" integer,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_call_records" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_call_records_campaign_dialed" ON "call_records" ("campaign_id", "dialed_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_call_records_lead_dialed" ON "call_records" ("lead_id", "dialed_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_call_records_disposition" ON "call_records" ("disposition_code")`,
    );

    await queryRunner.query(`
      CREATE TABLE "call_events" (
        "id" BIGSERIAL NOT NULL,
        "call_id" uuid NOT NULL,
        "campaign_id" uuid NOT NULL,
        "event_type" character varying(50) NOT NULL,
        "timestamp" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "metadata" jsonb,
        CONSTRAINT "PK_call_events" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_call_events_call_id" ON "call_events" ("call_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_call_events_campaign_ts" ON "call_events" ("campaign_id", "timestamp")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_call_events_type_ts" ON "call_events" ("event_type", "timestamp")`,
    );

    await queryRunner.query(`
      CREATE TABLE "compliance_logs" (
        "id" BIGSERIAL NOT NULL,
        "lead_id" uuid NOT NULL,
        "campaign_id" uuid NOT NULL,
        "call_record_id" uuid,
        "check_type" character varying NOT NULL,
        "result" character varying NOT NULL,
        "reason" character varying(500),
        "checked_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_compliance_logs" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_compliance_lead_ts" ON "compliance_logs" ("lead_id", "checked_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_compliance_campaign_ts" ON "compliance_logs" ("campaign_id", "checked_at")`,
    );

    await queryRunner.query(`
      CREATE TABLE "agents_calling" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "email" character varying(255) NOT NULL,
        "password_hash" character varying(255) NOT NULL,
        "first_name" character varying(100) NOT NULL,
        "last_name" character varying(100) NOT NULL,
        "role" character varying NOT NULL DEFAULT 'agent',
        "state" character varying NOT NULL DEFAULT 'offline',
        "active_call_id" uuid,
        "organisation_id" uuid NOT NULL,
        "last_login_at" TIMESTAMPTZ,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_agents_calling" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_agents_calling_email" UNIQUE ("email")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "agent_state_logs" (
        "id" BIGSERIAL NOT NULL,
        "agent_id" uuid NOT NULL,
        "from_state" character varying NOT NULL,
        "to_state" character varying NOT NULL,
        "transition_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "call_record_id" uuid,
        CONSTRAINT "PK_agent_state_logs" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_agent_state_logs_agent_ts" ON "agent_state_logs" ("agent_id", "transition_at")`,
    );

    await queryRunner.query(`
      CREATE TABLE "callbacks" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "lead_id" uuid NOT NULL,
        "campaign_id" uuid NOT NULL,
        "scheduled_for" TIMESTAMPTZ NOT NULL,
        "created_by" uuid,
        "source_call_id" uuid,
        "status" character varying NOT NULL DEFAULT 'pending',
        "completed_call_id" uuid,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_callbacks" PRIMARY KEY ("id")
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "callbacks"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "agent_state_logs"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "agents_calling"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "compliance_logs"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "call_events"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "call_records"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "campaigns"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "dispositions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "leads"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "lead_lists"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "organisations"`);
  }
}
