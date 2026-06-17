import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { InjectDataSource } from '@nestjs/typeorm';
import { parse } from 'csv-parse';
import { Lead, LeadStatus } from '../entities/lead.entity';
import { LeadList } from '../entities/lead-list.entity';
import { Organisation } from '../entities/organisation.entity';
import { PhoneValidatorService } from './phone-validator.service';
import { DncGateService } from '../compliance/dnc-gate.service';

const DEFAULT_ORG_ID = '00000000-0000-0000-0000-000000000001';

export interface ImportResult {
  leadListId: string;
  totalRows: number;
  acceptedRows: number;
  rejectedRows: number;
  duplicateRows: number;
  dncSuppressedRows: number;
}

@Injectable()
export class CsvImporterService {
  private readonly logger = new Logger(CsvImporterService.name);
  private static readonly BATCH_SIZE = 500;

  constructor(
    @InjectDataSource('calling') private readonly dataSource: DataSource,
    @InjectRepository(Lead, 'calling')
    private readonly leadRepo: Repository<Lead>,
    @InjectRepository(LeadList, 'calling')
    private readonly leadListRepo: Repository<LeadList>,
    @InjectRepository(Organisation, 'calling')
    private readonly orgRepo: Repository<Organisation>,
    private readonly phoneValidator: PhoneValidatorService,
    private readonly dncGate: DncGateService,
  ) {}

  private async ensureDefaultOrg(organisationId: string): Promise<void> {
    const existing = await this.orgRepo.findOne({ where: { id: organisationId } });
    if (!existing) {
      await this.orgRepo.save({
        id: organisationId,
        name: 'Default Organisation',
        timezone: 'America/New_York',
      });
      this.logger.log(`Created default organisation ${organisationId}`);
    }
  }

  async importCsv(
    csvBuffer: Buffer,
    listName: string,
    organisationId: string,
    importedBy?: string,
  ): Promise<ImportResult> {
    const orgId = organisationId || DEFAULT_ORG_ID;
    await this.ensureDefaultOrg(orgId);

    const leadList = await this.leadListRepo.save({
      name: listName,
      organisationId: orgId,
      importedBy: importedBy ?? null,
      totalRows: 0,
      acceptedRows: 0,
      rejectedRows: 0,
      duplicateRows: 0,
    });

    let totalRows = 0;
    let acceptedRows = 0;
    let rejectedRows = 0;
    let duplicateRows = 0;
    let dncSuppressedRows = 0;
    const batch: Partial<Lead>[] = [];

    const parser = parse(csvBuffer, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    });

    for await (const record of parser) {
      totalRows++;
      const rawPhone: string =
        record['phone'] ?? record['Phone'] ?? record['PHONE'] ?? '';
      if (!rawPhone) {
        rejectedRows++;
        continue;
      }
      const e164 = this.phoneValidator.validate(rawPhone);
      if (!e164) {
        rejectedRows++;
        continue;
      }

      // DNC check
      const isDnc = await this.dncGate.isDnc(e164);
      if (isDnc) {
        dncSuppressedRows++;
        continue;
      }

      // Dedup check
      const existing = await this.leadRepo.findOne({
        where: { phone: e164, organisationId: orgId },
      });
      if (existing) {
        duplicateRows++;
        continue;
      }

      batch.push({
        phone: e164,
        firstName: record['firstName'] ?? record['first_name'] ?? null,
        lastName: record['lastName'] ?? record['last_name'] ?? null,
        email: record['email'] ?? null,
        status: LeadStatus.NEW,
        callAttemptCount: 0,
        optOutFlag: false,
        organisationId: orgId,
        leadListId: leadList.id,
        customFields: null,
      });

      if (batch.length >= CsvImporterService.BATCH_SIZE) {
        await this.leadRepo.save(batch);
        acceptedRows += batch.length;
        batch.length = 0;
      }
    }

    if (batch.length > 0) {
      await this.leadRepo.save(batch);
      acceptedRows += batch.length;
    }

    // Update lead list counts
    await this.leadListRepo.update(leadList.id, {
      totalRows,
      acceptedRows,
      rejectedRows,
      duplicateRows,
    });

    this.logger.log(
      `Import complete for list ${leadList.id}: total=${totalRows} accepted=${acceptedRows} rejected=${rejectedRows} dup=${duplicateRows} dnc=${dncSuppressedRows}`,
    );

    return {
      leadListId: leadList.id,
      totalRows,
      acceptedRows,
      rejectedRows,
      duplicateRows,
      dncSuppressedRows,
    };
  }
}
