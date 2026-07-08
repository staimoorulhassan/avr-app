import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
  HttpCode,
  HttpStatus,
  Res,
  NotFoundException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import * as fs from 'fs';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { extractRequestMeta } from '../common/request-meta';
import { AuditService } from '../audit/audit.service';
import { ActivityEventType } from '../audit/activity-log.entity';
import {
  VicidialService,
  VicidialCampaign,
  VicidialAgent,
  VicidialUser,
  VicidialLead,
  VicidialList,
  VicidialRealtimeStats,
  VicidialRecording,
  VicidialCallRecord,
  DispositionStat,
  ManualDialResult,
} from './vicidial.service';

interface ManualDialDto {
  phone: string;
  campaignId?: string;
  callerId?: string;
  agentExtension?: string;
  leadId?: string;
}

@UseGuards(JwtAuthGuard)
@Controller('api/v1/vicidial')
export class VicidialController {
  constructor(
    private readonly vicidial: VicidialService,
    private readonly audit: AuditService,
  ) {}

  @Get('campaigns')
  async getCampaigns(): Promise<VicidialCampaign[]> {
    return this.vicidial.getCampaigns();
  }

  @Get('agents')
  async getAgents(): Promise<VicidialAgent[]> {
    return this.vicidial.getAgents();
  }

  @Get('users')
  async getUsers(): Promise<VicidialUser[]> {
    return this.vicidial.getUsers();
  }

  @Get('status')
  async getStatus() {
    return this.vicidial.getSystemStatus();
  }

  @Post('dial')
  @HttpCode(HttpStatus.OK)
  async manualDial(@Body() dto: ManualDialDto): Promise<ManualDialResult> {
    const { phone, campaignId, callerId, agentExtension, leadId } = dto;

    if (!phone) {
      return { success: false, message: 'phone is required' };
    }

    // Route manual dial through the proven AMI Originate path (same pattern as the
    // ViciDial auto-dialer). The preview_dial_action API path requires a live
    // preview/agent session that does not exist in this AI-headless setup, so it is
    // not used for routing. campaignId/leadId are accepted for compatibility but
    // ignored here — AMI Originate dials the carrier directly. See ADR-0002.
    void campaignId;
    void leadId;
    return this.vicidial.manualDialViaAmi(phone, callerId ?? '', agentExtension ?? '');
  }

  @Get('autodial')
  async getAutodial(): Promise<{ enabled: boolean }> {
    return this.vicidial.getAutodialState();
  }

  @Post('autodial')
  @HttpCode(HttpStatus.OK)
  async setAutodial(@Body() body: { enabled: boolean }): Promise<{ enabled: boolean }> {
    return this.vicidial.setAutodialState(Boolean(body?.enabled));
  }

  @Get('live-calls')
  async getLiveCalls() {
    return this.vicidial.getLiveCalls();
  }

  @Get('stats')
  async getCallStats() {
    return this.vicidial.getCallStats();
  }

  @Post('campaigns/:id/toggle')
  @HttpCode(HttpStatus.OK)
  async toggleCampaign(
    @Param('id') id: string,
    @Body() body: { active: boolean },
  ): Promise<{ success: boolean }> {
    return this.vicidial.toggleCampaign(id, body.active);
  }

  @Post('campaigns/:id/pause')
  @HttpCode(HttpStatus.OK)
  async pause(@Param('id') id: string): Promise<{ success: boolean }> {
    return this.vicidial.toggleCampaign(id, false);
  }

  @Post('campaigns/:id/resume')
  @HttpCode(HttpStatus.OK)
  async resume(@Param('id') id: string): Promise<{ success: boolean }> {
    return this.vicidial.toggleCampaign(id, true);
  }

  @Post('users')
  @HttpCode(HttpStatus.CREATED)
  async addUser(
    @Body() body: { user: string; pass: string; fullName: string; userLevel?: string; campaignId?: string; email?: string },
  ) {
    return this.vicidial.addVicidialUser(body);
  }

  @Delete('users/:user')
  @HttpCode(HttpStatus.OK)
  async removeUser(@Param('user') user: string): Promise<{ success: boolean }> {
    return this.vicidial.removeVicidialUser(user);
  }

  @Post('users/:user/toggle')
  @HttpCode(HttpStatus.OK)
  async toggleUser(
    @Param('user') user: string,
    @Body() body: { active: boolean },
  ): Promise<{ success: boolean }> {
    return this.vicidial.toggleVicidialUser(user, body.active);
  }

  @Get('leads')
  async getLeads(
    @Query() query: { campaignId?: string; listId?: string; search?: string; page?: string; limit?: string; status?: string },
  ): Promise<{ data: VicidialLead[]; total: number }> {
    return this.vicidial.getLeads({
      campaignId: query.campaignId,
      listId: query.listId,
      search: query.search,
      page: Math.max(1, parseInt(query.page ?? '1', 10)),
      limit: Math.min(200, Math.max(1, parseInt(query.limit ?? '50', 10))),
      status: query.status,
    });
  }

  @Post('leads/:id/suppress')
  @HttpCode(HttpStatus.OK)
  async suppressLead(
    @Param('id') id: string,
    @Body() body: { suppress: boolean },
  ): Promise<{ success: boolean }> {
    return this.vicidial.suppressLead(parseInt(id, 10), body.suppress ?? true);
  }

  @Get('lists')
  async getLists(): Promise<VicidialList[]> {
    return this.vicidial.getLists();
  }

  @Post('lists')
  @HttpCode(HttpStatus.CREATED)
  async addList(
    @Body() body: { listId: number; listName: string; campaignId: string; description?: string },
  ): Promise<{ success: boolean; message?: string }> {
    return this.vicidial.addList(body);
  }

  @Post('lists/:id/toggle')
  @HttpCode(HttpStatus.OK)
  async toggleList(
    @Param('id') id: string,
    @Body() body: { active: boolean },
  ): Promise<{ success: boolean }> {
    return this.vicidial.toggleList(parseInt(id, 10), body.active);
  }

  // ─── Phase 13: Real-Time Monitor ─────────────────────────────────────────

  @Get('realtime')
  async getRealtime(
    @Query('campaignId') campaignId?: string,
  ): Promise<VicidialRealtimeStats> {
    return this.vicidial.getRealtimeStats(campaignId);
  }

  @Get('stats/dispositions')
  async getDispositions(
    @Query() query: { from: string; to: string; campaignId?: string },
  ): Promise<DispositionStat[]> {
    return this.vicidial.getDispositionStats(
      query.from ?? new Date().toISOString().slice(0, 10),
      query.to ?? new Date().toISOString().slice(0, 10),
      query.campaignId,
    );
  }

  @Post('campaigns/:id/ratio')
  @HttpCode(HttpStatus.OK)
  async setDialRatio(
    @Param('id') id: string,
    @Body() body: { ratio: number },
  ): Promise<{ success: boolean }> {
    return this.vicidial.updateDialRatio(id, body.ratio);
  }

  @Post('campaigns/:id/amd-mode')
  @HttpCode(HttpStatus.OK)
  async setAmdMode(
    @Param('id') id: string,
    @Body() body: { mode: string },
  ): Promise<{ success: boolean }> {
    const valid = ['ACTIVE', 'DISABLED', 'CUSTOM'];
    const mode = (body.mode ?? 'ACTIVE').toUpperCase();
    if (!valid.includes(mode)) return { success: false };
    return this.vicidial.setAmdMode(id, mode as 'ACTIVE' | 'DISABLED' | 'CUSTOM');
  }

  @Post('calls/:channel/drop')
  @HttpCode(HttpStatus.OK)
  async dropCall(
    @Param('channel') channel: string,
  ): Promise<{ success: boolean; message: string }> {
    return this.vicidial.dropCall(decodeURIComponent(channel));
  }

  @Post('calls/:channel/barge')
  @HttpCode(HttpStatus.OK)
  async bargeCall(
    @Param('channel') channel: string,
    @Body() body: { extension: string },
  ): Promise<{ success: boolean; message: string }> {
    return this.vicidial.bargeCall(decodeURIComponent(channel), body.extension ?? '');
  }

  @Post('leads/:id/decompose')
  @HttpCode(HttpStatus.OK)
  async decomposeLead(
    @Param('id') id: string,
    @Body() body: { status: string; channel?: string },
  ): Promise<{ success: boolean }> {
    // Drop the active channel first if provided, then set disposition
    if (body.channel) {
      await this.vicidial.dropCall(decodeURIComponent(body.channel)).catch(() => null);
    }
    return this.vicidial.decomposeLeadStatus(parseInt(id, 10), body.status ?? '');
  }

  // ─── Call History ────────────────────────────────────────────────────────

  @Get('call-history')
  async getCallHistory(
    @Query() q: { campaignId?: string; page?: string; limit?: string },
  ): Promise<{ calls: VicidialCallRecord[]; total: number }> {
    return this.vicidial.getCallHistory(
      q.campaignId,
      Math.max(1, parseInt(q.page ?? '1', 10)),
      Math.min(200, Math.max(1, parseInt(q.limit ?? '100', 10))),
    );
  }

  // ─── Recordings ──────────────────────────────────────────────────────────

  @Get('recordings')
  async getRecordings(
    @Query() q: { campaignId?: string; page?: string; limit?: string; category?: string },
  ): Promise<{ recordings: VicidialRecording[]; total: number }> {
    return this.vicidial.getVicidialRecordings(
      q.campaignId,
      Math.max(1, parseInt(q.page ?? '1', 10)),
      Math.min(100, Math.max(1, parseInt(q.limit ?? '50', 10))),
      q.category,
    );
  }

  @Get('recordings/:filename/stream')
  async streamRecording(
    @Param('filename') filename: string,
    @Res() res: Response,
    @Req() req: Request,
  ): Promise<void> {
    const result = await this.vicidial.streamRecordingFile(filename);
    if (!result) throw new NotFoundException('Recording not found');

    const listener = (req as Request & { user?: JwtPayload }).user;
    const meta = extractRequestMeta(req);
    void this.audit.record({
      actorId: listener?.sub ?? null,
      actorUsername: listener?.username ?? null,
      actorRole: listener?.role ?? null,
      eventType: ActivityEventType.RECORDING_LISTENED,
      description: 'Played recording',
      ipAddress: meta.ipAddress,
      device: meta.device,
      resourceType: 'recording',
      resourceRef: decodeURIComponent(filename),
    });

    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Length', result.size);
    res.setHeader('Accept-Ranges', 'bytes');
    fs.createReadStream(result.filePath).pipe(res);
  }

  // ─── Live Listen ─────────────────────────────────────────────────────────

  @Post('calls/:channel/listen')
  @HttpCode(HttpStatus.OK)
  async listenCall(
    @Param('channel') channel: string,
    @Body() body: { extension: string },
    @Req() req: Request,
  ): Promise<{ success: boolean; message: string }> {
    const listener = (req as Request & { user?: JwtPayload }).user;
    const meta = extractRequestMeta(req);
    void this.audit.record({
      actorId: listener?.sub ?? null,
      actorUsername: listener?.username ?? null,
      actorRole: listener?.role ?? null,
      eventType: ActivityEventType.RECORDING_LISTENED,
      description: 'Live-listened to call',
      ipAddress: meta.ipAddress,
      device: meta.device,
      resourceType: 'call',
      resourceRef: decodeURIComponent(channel),
    });

    return this.vicidial.listenCall(decodeURIComponent(channel), body.extension ?? '');
  }

  @Post('calls/stop-listen')
  @HttpCode(HttpStatus.OK)
  async stopListen(
    @Body() body: { extension: string },
  ): Promise<{ success: boolean; message: string }> {
    return this.vicidial.stopListenCall(body.extension ?? '');
  }
}
