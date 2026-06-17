import {
  Controller,
  Get,
  Param,
  Query,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
  UseGuards,
  BadRequestException,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { ReportingService, CampaignReport, AgentReport, GroupBy } from '../reporting/reporting.service';

const INLINE_EXPORT_LIMIT = 50_000;

@UseGuards(JwtAuthGuard)
@Controller('api/v1/reports')
export class ReportsController {
  constructor(
    private readonly reporting: ReportingService,
    @InjectDataSource('calling') private readonly dataSource: DataSource,
  ) {}

  @Get('campaign/:id')
  async getCampaignReport(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('from') from: string,
    @Query('to') to: string,
    @Query('groupBy') groupBy: GroupBy = 'none',
  ): Promise<CampaignReport> {
    const fromDate = from ? new Date(from) : new Date(Date.now() - 30 * 86400_000);
    const toDate = to ? new Date(to) : new Date();
    return this.reporting.getCampaignReport(id, fromDate, toDate, groupBy);
  }

  @Get('campaign/:id/export')
  async exportCampaign(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('from') from: string,
    @Query('to') to: string,
    @Res() res: Response,
  ): Promise<void> {
    const fromDate = from ? new Date(from) : new Date(Date.now() - 30 * 86400_000);
    const toDate = to ? new Date(to) : new Date();

    const count = await this.dataSource
      .createQueryBuilder()
      .select('COUNT(*)', 'n')
      .from('call_records', 'cr')
      .where('cr.campaign_id = :id AND cr.dialed_at BETWEEN :from AND :to', {
        id,
        from: fromDate,
        to: toDate,
      })
      .getRawOne<{ n: string }>();

    const rowCount = parseInt(count?.n ?? '0', 10);

    if (rowCount > INLINE_EXPORT_LIMIT) {
      // Async large export — return 202 with jobId
      const jobId = await this.reporting.enqueueExport(id, fromDate, toDate);
      res.status(HttpStatus.ACCEPTED).json({ jobId, rowCount });
      return;
    }

    const rows = await this.reporting.streamCsvRows(id, fromDate, toDate);
    const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
    const csv = [
      headers.join(','),
      ...rows.map((row) =>
        headers
          .map((h) => {
            const val = row[h];
            if (val === null || val === undefined) return '';
            const str = String(val).replace(/"/g, '""');
            return str.includes(',') || str.includes('"') ? `"${str}"` : str;
          })
          .join(','),
      ),
    ].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="campaign-${id}.csv"`,
    );
    res.status(HttpStatus.OK).send(csv);
  }

  @Get('export/:jobId')
  async getExportStatus(
    @Param('jobId') jobId: string,
  ): Promise<{ jobId: string; status: string; downloadUrl?: string }> {
    // The actual status is read from BullMQ job state — placeholder returns pending
    // Full integration requires Queue.getJob(jobId); done in production wiring
    void jobId;
    return { jobId, status: 'processing' };
  }

  @Get('agent/:id')
  async getAgentReport(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('from') from: string,
    @Query('to') to: string,
  ): Promise<AgentReport> {
    const fromDate = from ? new Date(from) : new Date(Date.now() - 30 * 86400_000);
    const toDate = to ? new Date(to) : new Date();
    return this.reporting.getAgentReport(id, fromDate, toDate);
  }

  @Get('compliance/:campaignId')
  async getComplianceLog(
    @Param('campaignId', ParseUUIDPipe) campaignId: string,
    @Query('checkType') checkType?: string,
    @Query('result') result?: string,
    @Query('page') page = '1',
    @Query('limit') limit = '50',
  ): Promise<{ rows: unknown[]; total: number; page: number }> {
    const pageNum = Math.max(1, parseInt(page, 10));
    const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10)));
    const offset = (pageNum - 1) * limitNum;

    if (!checkType && !result) {
      const [rows, total] = await Promise.all([
        this.dataSource.query(
          `SELECT * FROM compliance_logs WHERE campaign_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
          [campaignId, limitNum, offset],
        ),
        this.dataSource
          .query(`SELECT COUNT(*) AS n FROM compliance_logs WHERE campaign_id = $1`, [campaignId])
          .then((r: Array<{ n: string }>) => parseInt(r[0]?.n ?? '0', 10)),
      ]);
      return { rows, total, page: pageNum };
    }

    const conditions: string[] = ['campaign_id = $1'];
    const params: unknown[] = [campaignId];
    let idx = 2;

    if (checkType) {
      conditions.push(`check_type = $${idx++}`);
      params.push(checkType);
    }
    if (result) {
      conditions.push(`result = $${idx++}`);
      params.push(result);
    }

    const where = conditions.join(' AND ');
    const [rows, totalRows] = await Promise.all([
      this.dataSource.query(
        `SELECT * FROM compliance_logs WHERE ${where} ORDER BY created_at DESC LIMIT $${idx} OFFSET $${idx + 1}`,
        [...params, limitNum, offset],
      ),
      this.dataSource
        .query(`SELECT COUNT(*) AS n FROM compliance_logs WHERE ${where}`, params)
        .then((r: Array<{ n: string }>) => parseInt(r[0]?.n ?? '0', 10)),
    ]);

    if (!checkType && !result && !campaignId) {
      throw new BadRequestException('campaignId is required');
    }

    return { rows, total: totalRows, page: pageNum };
  }
}
