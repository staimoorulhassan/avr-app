import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Enforces append-only constraint on compliance_logs and call_events.
 * Creates a dedicated application role and REVOKEs UPDATE/DELETE.
 * Constitution Principle IV + NFR-10: audit log immutability.
 */
export class ComplianceAppendOnly1749513700000 implements MigrationInterface {
  name = 'ComplianceAppendOnly1749513700000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // Create application role if it does not exist
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'calling_app_role') THEN
          CREATE ROLE calling_app_role;
        END IF;
      END
      $$
    `);

    // Grant standard SELECT/INSERT to the role on audit tables
    await queryRunner.query(
      `GRANT SELECT, INSERT ON "compliance_logs" TO calling_app_role`,
    );
    await queryRunner.query(
      `GRANT SELECT, INSERT ON "call_events" TO calling_app_role`,
    );

    // Explicitly REVOKE UPDATE and DELETE — enforce append-only
    await queryRunner.query(
      `REVOKE UPDATE, DELETE ON "compliance_logs" FROM calling_app_role`,
    );
    await queryRunner.query(
      `REVOKE UPDATE, DELETE ON "call_events" FROM calling_app_role`,
    );

    // Sequence grants for BIGSERIAL PKs
    await queryRunner.query(
      `GRANT USAGE, SELECT ON SEQUENCE "compliance_logs_id_seq" TO calling_app_role`,
    );
    await queryRunner.query(
      `GRANT USAGE, SELECT ON SEQUENCE "call_events_id_seq" TO calling_app_role`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Restore UPDATE/DELETE on rollback (compliance teams must approve this)
    await queryRunner.query(
      `GRANT UPDATE, DELETE ON "compliance_logs" TO calling_app_role`,
    );
    await queryRunner.query(
      `GRANT UPDATE, DELETE ON "call_events" TO calling_app_role`,
    );
  }
}
