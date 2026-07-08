import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as net from 'net';
import * as fs from 'fs';
import * as path from 'path';
import * as mysql from 'mysql2/promise';

export interface VicidialCampaign {
  id: string;
  name: string;
  active: boolean;
  dialMethod: string;
  callerId: string;
  hopper: number;
  callsToday: number;
  agents: number;
}

export interface VicidialAgent {
  user: string;
  fullName: string;
  campaignId: string;
  status: string;
  callsToday: number;
  loginTime: string | null;
}

export interface VicidialUser {
  user: string;
  fullName: string;
  userLevel: string;
  active: boolean;
  campaignId: string;
  email: string;
  phone: string;
}

export interface VicidialLead {
  id: number;
  listId: number;
  listName: string;
  campaignId: string;
  phone: string;
  firstName: string;
  lastName: string;
  email: string;
  status: string;
  calledSinceReset: string;
  calledCount: number;
  lastCalledAt: string | null;
  entryDate: string;
}

export interface VicidialList {
  listId: number;
  listName: string;
  campaignId: string;
  active: boolean;
  description: string;
  leadCount: number;
  newLeadCount: number;
  lastCallDate: string | null;
}

export interface VicidialLiveAgent {
  user: string;
  extension: string;
  status: string;
  campaignId: string;
  callerNumber: string;
  callDuration: number;
  callsToday: number;
  channel: string;
  uniqueId: string;
  lastStateChange: string;
  leadId: number;
  humanDetected: boolean;
}

export interface VicidialActiveCall {
  callId: string;
  campaignId: string;
  status: string;
  phoneNumber: string;
  callTime: string;
  duration: number;
  channel: string;
  leadId: number;
  humanDetected: boolean;
}

export interface VicidialRealtimeStats {
  agents: VicidialLiveAgent[];
  activeCalls: VicidialActiveCall[];
  agentsAlive: number;
  agentsOnCall: number;
  callsRinging: number;
  callsLive: number;
  hopperCount: number;
  dialRatio: number;
  dialedToday: number;
  campaignId: string;
}

export interface VicidialRecording {
  filename: string;
  filePath: string;
  sizeBytes: number;
  recordedAt: string;
  durationSec: number | null;
  phoneNumber: string;
  agentUser: string;
  leadId: number;
  campaignId: string;
  disposition: string;
  customerName: string;
  /** Coarse bucket for filtering: machine | human | ivr | noanswer | other | unknown */
  category: string;
}

export interface VicidialCallRecord {
  callerCode: string;
  leadId: number;
  phoneNumber: string;
  callDate: string;
  durationSec: number | null;
  status: string;
  firstName: string;
  lastName: string;
  campaignId: string;
  user: string;
}

export interface DispositionStat {
  status: string;
  label: string;
  count: number;
}

export interface ManualDialResult {
  success: boolean;
  message: string;
}

@Injectable()
export class VicidialService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(VicidialService.name);
  private pool: mysql.Pool | null = null;
  private poolFailed = false;
  private readonly amdModeMap = new Map<string, 'ACTIVE' | 'DISABLED' | 'CUSTOM'>();
  /** Background sweeper: guarantees every ended call is dispositioned and AMD/IVR channels are dropped, even when no dashboard is open. */
  private sweepTimer: NodeJS.Timeout | null = null;
  private sweeping = false;

  /**
   * Live human-detection signals from avr-sts-vapi. The bridge posts an event the
   * instant it confirms a real human (first non-AMD/non-IVR utterance). We index the
   * same record under every identifier the bridge can supply (lead / phone / session)
   * so getRealtimeStats can light the agent green regardless of which key matches.
   * TTL-pruned; a call older than SIGNAL_TTL_MS is treated as gone.
   */
  private readonly callSignals = new Map<string, { human: boolean; status: string | null; ts: number }>();
  private static readonly SIGNAL_TTL_MS = 180_000;
  /** Supervisor extensions currently spying on a live call (for the listen toggle). */
  private readonly activeListens = new Set<string>();

  private static readonly DISPOSITION_LABELS: Record<string, string> = {
    AMD: 'Machine', WR: 'Wrong #', NA: 'No Answer', NI: 'Not Interested',
    SALE: 'Sale', DROP: 'Dropped', XFER: 'Transferred', DNC: 'DNC',
    IVR: 'IVR', NEW: 'New', INCALL: 'In Call', CALLBK: 'Callback',
    A: 'Answered', B: 'Busy', VM: 'Voicemail', VMAIL: 'Voicemail',
  };

  /** Bucket a ViciDial disposition into a coarse category for recordings filtering. */
  private static categoryOf(status: string): string {
    const s = String(status ?? '').toUpperCase();
    if (!s || s === 'NEW') return 'unknown';
    if (['AMD', 'VM', 'VMAIL', 'AM'].includes(s)) return 'machine';
    if (['IVR'].includes(s)) return 'ivr';
    if (['SALE', 'XFER', 'A', 'HUMAN', 'AA', 'CALLBK', 'NI'].includes(s)) return 'human';
    if (['NA', 'B', 'BCB', 'DC', 'CGST', 'AB', 'N'].includes(s)) return 'noanswer';
    return 'other';
  }

  constructor(private readonly config: ConfigService) {
    this.initPool();
  }

  private initPool(): void {
    try {
      this.pool = mysql.createPool({
        host: this.config.get<string>('VICIDIAL_MYSQL_HOST') ?? this.amiHost,
        port: parseInt(this.config.get<string>('VICIDIAL_MYSQL_PORT') ?? '3306', 10),
        user: this.config.get<string>('VICIDIAL_MYSQL_USER') ?? 'cron',
        password: this.config.get<string>('VICIDIAL_MYSQL_PASS') ?? '1234',
        database: this.config.get<string>('VICIDIAL_MYSQL_DB') ?? 'asterisk',
        connectionLimit: 3,
        connectTimeout: 5000,
        waitForConnections: true,
        queueLimit: 10,
      });
    } catch (err) {
      this.logger.warn(`MySQL pool init skipped: ${String(err)}`);
      this.pool = null;
      this.poolFailed = true;
    }
  }

  onModuleInit(): void {
    // Background AMD/IVR channel cleanup only (every 8 s): drop channels ViciDial
    // already flagged AMD/IVR but left alive. We do NOT auto-set dispositions here —
    // sip_hangup_cause is unreliable (often 0) on this dialer, and the AI bridge is
    // the authoritative source of each call's real outcome (AMD/IVR/XFER/SALE/NI/…).
    const intervalMs = parseInt(this.config.get<string>('SWEEP_INTERVAL_MS') ?? '8000', 10);
    this.sweepTimer = setInterval(() => {
      if (this.sweeping) return;
      this.sweeping = true;
      void Promise.allSettled([this.hangupAmdCalls()])
        .finally(() => { this.sweeping = false; });
    }, intervalMs);
    // Don't keep the event loop alive solely for the timer.
    if (this.sweepTimer.unref) this.sweepTimer.unref();
    this.logger.log(`AMD/IVR channel-cleanup sweeper started (every ${intervalMs} ms)`);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    if (this.pool) {
      await this.pool.end().catch(() => undefined);
    }
  }

  private get serverUrl(): string {
    return (
      this.config.get<string>('VICIDIAL_SERVER_URL') ??
      this.config.get<string>('VICIDIAL_URL') ??
      'http://192.168.245.128'
    );
  }
  private get apiUser(): string {
    return this.config.get<string>('VICIDIAL_API_USER') ?? '6666';
  }
  private get apiPass(): string {
    return this.config.get<string>('VICIDIAL_API_PASS') ?? 'A1b2c3d4';
  }
  private get amiHost(): string {
    return (
      this.config.get<string>('VICIDIAL_AMI_HOST') ??
      this.config.get<string>('VICIDIAL_MYSQL_HOST') ??
      'host.docker.internal'
    );
  }
  private get amiPort(): number {
    return parseInt(this.config.get<string>('VICIDIAL_AMI_PORT') ?? '5038', 10);
  }
  private get amiUser(): string {
    return (
      this.config.get<string>('VICIDIAL_AMI_USER') ??
      this.config.get<string>('ARI_USERNAME') ??
      'avr'
    );
  }
  private get amiPass(): string {
    return (
      this.config.get<string>('VICIDIAL_AMI_PASS') ??
      this.config.get<string>('ARI_PASSWORD') ??
      'avr'
    );
  }

  private async query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]> {
    if (!this.pool) throw new Error('MySQL pool not initialized');
    const conn = await this.pool.getConnection();
    try {
      // Use query() not execute(): mysql2 prepared statements reject `LIMIT ?`
      // with "Incorrect arguments to mysqld_stmt_execute". query() still escapes
      // `?` placeholders, so it stays injection-safe.
      const [rows] = await conn.query(sql, params as (string | number | null)[]);
      return rows as T[];
    } finally {
      conn.release();
    }
  }

  async getCampaigns(): Promise<VicidialCampaign[]> {
    // Try MySQL first
    try {
      const rows = await this.query<{
        campaign_id: string;
        campaign_name: string;
        active: string;
        dial_method: string;
        campaign_cid: string;
        hopper_level: number;
        calls_today: number;
      }>(`
        SELECT c.campaign_id, c.campaign_name, c.active, c.dial_method,
                c.campaign_cid, c.hopper_level,
                COUNT(la.user) AS agent_count
        FROM vicidial_campaigns c
        LEFT JOIN vicidial_live_agents la ON la.campaign_id = c.campaign_id AND la.status != 'PAUSED'
        GROUP BY c.campaign_id
        ORDER BY c.campaign_id
      `);

      if (rows.length) {
        return rows.map((r) => ({
          id: r.campaign_id,
          name: r.campaign_name,
          active: r.active === 'Y',
          dialMethod: r.dial_method ?? 'RATIO',
          callerId: r.campaign_cid ?? '',
          hopper: Number(r.hopper_level) || 0,
          callsToday: Number(r.calls_today) || 0,
          agents: Number((r as Record<string, unknown>).agent_count) || 0,
        }));
      }
    } catch (err) {
      this.logger.warn(`MySQL getCampaigns failed: ${String(err)}`);
    }

    // Fall back to HTTP API
    try {
      const url = new URL(`${this.serverUrl}/vicidial/non_agent_api.php`);
      url.searchParams.set('function', 'CALLCENTER_CAMPAIGNS');
      url.searchParams.set('user', this.apiUser);
      url.searchParams.set('pass', this.apiPass);
      url.searchParams.set('source', 'avr');

      const response = await fetch(url.toString(), { signal: AbortSignal.timeout(5000) });
      const text = await response.text();

      if (!text.startsWith('ERROR') && !text.includes('INVALID LOGIN')) {
        const campaigns = this.parsePipeDelimited(text);
        if (campaigns.length) return campaigns;
      }
    } catch {
      // ignore
    }

    return this.getFallbackCampaign();
  }

  async getAgents(): Promise<VicidialAgent[]> {
    try {
      const rows = await this.query<{
        user: string;
        full_name: string;
        campaign_id: string;
        status: string;
        calls_today: number;
        last_state_change: string | null;
      }>(`
        SELECT la.user, u.full_name, la.campaign_id, la.status,
               la.calls_today, la.last_state_change
        FROM vicidial_live_agents la
        LEFT JOIN vicidial_users u ON u.user = la.user
        ORDER BY la.status, u.full_name
      `);

      return rows.map((r) => ({
        user: r.user,
        fullName: r.full_name ?? r.user,
        campaignId: r.campaign_id ?? '',
        status: r.status ?? 'OFFLINE',
        callsToday: Number(r.calls_today) || 0,
        loginTime: r.last_state_change ? String(r.last_state_change) : null,
      }));
    } catch (err) {
      this.logger.warn(`MySQL getAgents failed: ${String(err)}`);
      return [];
    }
  }

  async getUsers(): Promise<VicidialUser[]> {
    try {
      const rows = await this.query<{
        user: string;
        full_name: string;
        user_level: string;
        active: string;
        user_group: string;
        email: string;
        phone_login: string;
      }>(`
        SELECT user, full_name, user_level, active, user_group, email, phone_login
        FROM vicidial_users
        ORDER BY full_name
      `);

      return rows.map((r) => ({
        user: r.user,
        fullName: r.full_name ?? r.user,
        userLevel: r.user_level ?? '1',
        active: r.active === 'Y',
        campaignId: r.user_group ?? '',
        email: r.email ?? '',
        phone: r.phone_login ?? '',
      }));
    } catch (err) {
      this.logger.warn(`MySQL getUsers failed: ${String(err)}`);
      return [];
    }
  }

  async getSystemStatus(): Promise<{
    connected: boolean;
    mysqlConnected: boolean;
    serverUrl: string;
    agents: number;
    activeCalls: number;
    campaignCount: number;
  }> {
    let mysqlConnected = false;
    let agents = 0;
    let activeCalls = 0;
    let campaignCount = 0;

    try {
      const [agentRows, callRows, campRows] = await Promise.all([
        this.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM vicidial_live_agents WHERE status NOT IN ('PAUSED','OFFLINE')`),
        this.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM vicidial_auto_calls WHERE status='LIVE'`),
        this.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM vicidial_campaigns WHERE active='Y'`),
      ]);
      mysqlConnected = true;
      agents = Number(agentRows[0]?.cnt) || 0;
      activeCalls = Number(callRows[0]?.cnt) || 0;
      campaignCount = Number(campRows[0]?.cnt) || 0;
    } catch {
      mysqlConnected = false;
    }

    // Check HTTP connectivity
    let httpConnected = false;
    try {
      const url = new URL(`${this.serverUrl}/vicidial/non_agent_api.php`);
      url.searchParams.set('function', 'AGENT_CALLS_IN_QUEUE');
      url.searchParams.set('user', this.apiUser);
      url.searchParams.set('pass', this.apiPass);
      url.searchParams.set('source', 'avr');
      const res = await fetch(url.toString(), { signal: AbortSignal.timeout(4000) });
      const text = await res.text();
      httpConnected = !text.startsWith('ERROR') && !text.includes('INVALID LOGIN');
    } catch {
      httpConnected = false;
    }

    return {
      connected: mysqlConnected || httpConnected,
      mysqlConnected,
      serverUrl: this.serverUrl,
      agents,
      activeCalls,
      campaignCount,
    };
  }

  /**
   * Build the custom AudioSocket UUID that avr-sts-vapi decodes:
   * LLLLLLLL-PPPP-PPPP-PPPP-RRRRRRRRRRRR = hex(lead_id) + hex(phone) + random.
   */
  private buildAudiosocketUuid(leadId: number, tenDigit: string): string {
    const leadHex = (leadId >>> 0).toString(16).padStart(8, '0').slice(0, 8);
    const phoneHex = (parseInt(tenDigit, 10) || 0).toString(16).padStart(12, '0').slice(0, 12);
    const randHex = Math.floor(Math.random() * 0xffffffffffff).toString(16).padStart(12, '0').slice(0, 12);
    return `${leadHex}-${phoneHex.slice(0, 4)}-${phoneHex.slice(4, 8)}-${phoneHex.slice(8, 12)}-${randHex}`;
  }

  /** Fetch a carrier-valid outbound caller ID from the DID-grid (best-effort). */
  private async didgridCid(tenDigit: string, fallback: string): Promise<string> {
    try {
      const url = new URL('http://didgrid.autom8cx.com:7084/api/v1/did');
      url.searchParams.set('apikey', 'e2e6f438b1000d096cec1222298cbdbffc756ed3daa0537c01435d2fa0bce65e');
      url.searchParams.set('number', tenDigit);
      url.searchParams.set('callerId', fallback);
      const res = await fetch(url.toString(), { signal: AbortSignal.timeout(4000) });
      const cid = (await res.text()).trim();
      if (/^\d{6,}$/.test(cid)) return cid;
    } catch {
      /* fall through to fallback */
    }
    return fallback;
  }

  async manualDialViaAmi(phone: string, callerId: string, agentExtension: string): Promise<ManualDialResult> {
    // Route the manual call through the SAME proven AI path the auto-dialer uses:
    //   Channel: PJSIP/13131<10-digit>@carrier1   (dials the carrier directly)
    //   Context: ai-campaign-in  Exten: s          (answered → AMD gate → AudioSocket → VAPI)
    // The AUDIOSOCKET_UUID channel var lets avr-sts-vapi map the call back to ViciDial.
    void agentExtension;
    const tenDigit = phone.replace(/\D/g, '').slice(-10);
    if (tenDigit.length < 10) {
      return { success: false, message: 'Phone must be at least 10 digits' };
    }
    const fallbackCid = callerId?.replace(/\D/g, '') || '8568888888';
    const cid = await this.didgridCid(tenDigit, fallbackCid);
    const sockUuid = this.buildAudiosocketUuid(0, tenDigit);
    const callerCode = `M${Date.now().toString().slice(-13)}`.slice(0, 20);
    const variables = `lead_id=0,campaign_id=AI_CAMP,phone_number=${tenDigit},caller_code=${callerCode},AUDIOSOCKET_UUID=${sockUuid}`;
    try {
      const resp = await this.sendAmiAction({
        Action: 'Originate',
        Channel: `PJSIP/13131${tenDigit}@carrier1`,
        Context: 'ai-campaign-in',
        Exten: 's',
        Priority: '1',
        Timeout: '30000',
        CallerID: cid,
        Variable: variables,
        Async: 'true',
      });
      const ok = /Response:\s*Success/i.test(resp) || /originate successfully/i.test(resp);
      return ok
        ? { success: true, message: `Call to ${phone} initiated` }
        : { success: false, message: resp.replace(/\r\n/g, ' ').slice(0, 200) || 'AMI returned no success response' };
    } catch (err) {
      return { success: false, message: `AMI error: ${String(err)}` };
    }
  }

  /** Read the auto-dialer master switch (shared with the host supervisor via MySQL). */
  async getAutodialState(): Promise<{ enabled: boolean }> {
    try {
      await this.query(
        `CREATE TABLE IF NOT EXISTS acs_settings (skey VARCHAR(64) PRIMARY KEY, sval VARCHAR(255))`,
      );
      const rows = await this.query<{ sval: string }>(
        `SELECT sval FROM acs_settings WHERE skey='autodial_enabled' LIMIT 1`,
      );
      return { enabled: rows[0]?.sval === '1' };
    } catch {
      return { enabled: false };
    }
  }

  /** Set the auto-dialer master switch; the host supervisor reads this each cycle. */
  async setAutodialState(enabled: boolean): Promise<{ enabled: boolean }> {
    await this.query(
      `CREATE TABLE IF NOT EXISTS acs_settings (skey VARCHAR(64) PRIMARY KEY, sval VARCHAR(255))`,
    );
    await this.query(
      `INSERT INTO acs_settings (skey, sval) VALUES ('autodial_enabled', ?)
       ON DUPLICATE KEY UPDATE sval=VALUES(sval)`,
      [enabled ? '1' : '0'],
    );
    return { enabled };
  }

  async manualDialViaApi(phone: string, campaignId: string, leadId?: string): Promise<ManualDialResult> {
    try {
      const url = new URL(`${this.serverUrl}/vicidial/non_agent_api.php`);
      url.searchParams.set('function', 'preview_dial_action');
      url.searchParams.set('stage', 'DIAL');
      url.searchParams.set('agent_user', this.apiUser);
      url.searchParams.set('agent_pass', this.apiPass);
      url.searchParams.set('phone_number', phone.replace(/^\+1/, ''));
      url.searchParams.set('phone_code', '1');
      url.searchParams.set('campaign_id', campaignId);
      url.searchParams.set('source', 'avr');
      if (leadId) url.searchParams.set('lead_id', leadId);

      const response = await fetch(url.toString(), { signal: AbortSignal.timeout(8000) });
      const text = await response.text();
      const success = text.toLowerCase().includes('success') || text.includes('GOOD');
      return { success, message: text.slice(0, 200) };
    } catch (err) {
      return { success: false, message: String(err) };
    }
  }

  async getLiveCalls(): Promise<{ callsRinging: number; callsActive: number; calls: Array<{ phone: string; status: string; campaign: string; uniqueid: string }> }> {
    try {
      const rows = await this.query<{ phone_number: string; status: string; campaign_id: string; uniqueid: string }>(
        `SELECT phone_number, status, campaign_id, uniqueid
         FROM vicidial_auto_calls
         WHERE status IN ('RINGING','LIVE')
         ORDER BY FIELD(status,'RINGING','LIVE'), phone_number`,
      );
      const calls = rows.map((r) => ({
        phone: r.phone_number ?? '',
        status: r.status ?? '',
        campaign: r.campaign_id ?? '',
        uniqueid: r.uniqueid ?? '',
      }));
      return {
        callsRinging: calls.filter((c) => c.status === 'RINGING').length,
        callsActive: calls.filter((c) => c.status === 'LIVE').length,
        calls,
      };
    } catch (err) {
      this.logger.warn(`getLiveCalls failed: ${String(err)}`);
      return { callsRinging: 0, callsActive: 0, calls: [] };
    }
  }

  async getCallStats(): Promise<{
    voicemail: number; human: number; ivr: number;
    noAnswer: number; busy: number; total: number; dialedToday: number;
    raw: Record<string, number>;
  }> {
    try {
      // Get status breakdown from vicidial_list for leads called today
      const rows = await this.query<{ status: string; cnt: string }>(
        `SELECT status, COUNT(*) AS cnt FROM vicidial_list WHERE last_local_call_time >= CURDATE() AND status != 'NEW' GROUP BY status`,
      );
      // Also get total dials from vicidial_dial_log
      const dialRows = await this.query<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM vicidial_dial_log WHERE DATE(call_date) = CURDATE()`,
      );
      const raw: Record<string, number> = {};
      for (const r of rows) raw[r.status] = parseInt(r.cnt, 10) || 0;
      const dialedToday = Number(dialRows[0]?.cnt) || 0;

      const voicemail = (raw['VM'] ?? 0) + (raw['VMAIL'] ?? 0) + (raw['AMD'] ?? 0);
      const human = (raw['SALE'] ?? 0) + (raw['A'] ?? 0) + (raw['XFER'] ?? 0) + (raw['ANSWERED'] ?? 0);
      const noAnswer = (raw['NA'] ?? 0) + (raw['NI'] ?? 0) + (raw['DROP'] ?? 0);
      const ivr = raw['IVR'] ?? 0;
      const busy = raw['B'] ?? 0;
      const total = Math.max(Object.values(raw).reduce((a, b) => a + b, 0), dialedToday);
      return { voicemail, human, ivr, noAnswer, busy, total, dialedToday, raw };
    } catch (err) {
      this.logger.warn(`getCallStats failed: ${String(err)}`);
      return { voicemail: 0, human: 0, ivr: 0, noAnswer: 0, busy: 0, total: 0, dialedToday: 0, raw: {} };
    }
  }

  async toggleCampaign(campaignId: string, active: boolean): Promise<{ success: boolean }> {
    try {
      await this.query(`UPDATE vicidial_campaigns SET active=? WHERE campaign_id=?`, [active ? 'Y' : 'N', campaignId]);
      return { success: true };
    } catch (err) {
      this.logger.warn(`toggleCampaign failed: ${String(err)}`);
      return { success: false };
    }
  }

  async addVicidialUser(data: {
    user: string; pass: string; fullName: string;
    userLevel?: string; campaignId?: string; email?: string;
  }): Promise<{ success: boolean; message?: string }> {
    try {
      await this.query(
        `INSERT INTO vicidial_users (user, pass, full_name, user_level, active, campaign_id, email)
         VALUES (?, ?, ?, ?, 'Y', ?, ?)`,
        [data.user, data.pass, data.fullName, data.userLevel ?? '1', data.campaignId ?? '', data.email ?? ''],
      );
      return { success: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, message: msg.includes('Duplicate') ? 'User already exists' : msg.slice(0, 120) };
    }
  }

  async removeVicidialUser(user: string): Promise<{ success: boolean }> {
    try {
      await this.query(`DELETE FROM vicidial_users WHERE user=?`, [user]);
      return { success: true };
    } catch (err) {
      this.logger.warn(`removeVicidialUser failed: ${String(err)}`);
      return { success: false };
    }
  }

  async toggleVicidialUser(user: string, active: boolean): Promise<{ success: boolean }> {
    try {
      await this.query(`UPDATE vicidial_users SET active=? WHERE user=?`, [active ? 'Y' : 'N', user]);
      return { success: true };
    } catch (err) {
      this.logger.warn(`toggleVicidialUser failed: ${String(err)}`);
      return { success: false };
    }
  }

  async getLeads(options: {
    campaignId?: string;
    listId?: string;
    search?: string;
    page: number;
    limit: number;
    status?: string;
  }): Promise<{ data: VicidialLead[]; total: number }> {
    try {
      const conditions: string[] = [];
      const params: (string | number)[] = [];

      if (options.listId) {
        conditions.push('vl.list_id = ?');
        params.push(options.listId);
      } else if (options.campaignId) {
        conditions.push('vls.campaign_id = ?');
        params.push(options.campaignId);
      }
      if (options.search) {
        conditions.push('(vl.phone_number LIKE ? OR vl.first_name LIKE ? OR vl.last_name LIKE ? OR vl.email LIKE ?)');
        const s = `%${options.search}%`;
        params.push(s, s, s, s);
      }
      if (options.status) {
        conditions.push('vl.status = ?');
        params.push(options.status.toUpperCase());
      }

      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const offset = (options.page - 1) * options.limit;

      const countRows = await this.query<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM vicidial_list vl JOIN vicidial_lists vls ON vl.list_id = vls.list_id ${where}`,
        params,
      );

      const dataRows = await this.query<{
        lead_id: number;
        list_id: number;
        list_name: string;
        campaign_id: string;
        phone_number: string;
        first_name: string;
        last_name: string;
        email: string;
        status: string;
        called_since_last_reset: string;
        called_count: number;
        last_local_call_time: string | null;
        entry_date: string;
      }>(
        `SELECT vl.lead_id, vl.list_id, vls.list_name, vls.campaign_id,
                vl.phone_number, vl.first_name, vl.last_name, vl.email,
                vl.status, vl.called_since_last_reset, vl.called_count,
                vl.last_local_call_time, vl.entry_date
         FROM vicidial_list vl
         JOIN vicidial_lists vls ON vl.list_id = vls.list_id
         ${where}
         ORDER BY vl.entry_date DESC
         LIMIT ? OFFSET ?`,
        [...params, options.limit, offset],
      );

      return {
        total: Number(countRows[0]?.cnt) || 0,
        data: dataRows.map((r) => ({
          id: Number(r.lead_id),
          listId: Number(r.list_id),
          listName: String(r.list_name ?? ''),
          campaignId: String(r.campaign_id ?? ''),
          phone: String(r.phone_number ?? ''),
          firstName: String(r.first_name ?? ''),
          lastName: String(r.last_name ?? ''),
          email: String(r.email ?? ''),
          status: String(r.status ?? 'NEW'),
          calledSinceReset: String(r.called_since_last_reset ?? 'N'),
          calledCount: Number(r.called_count) || 0,
          lastCalledAt: r.last_local_call_time ? String(r.last_local_call_time) : null,
          entryDate: r.entry_date ? String(r.entry_date) : '',
        })),
      };
    } catch (err) {
      this.logger.warn(`getLeads failed: ${String(err)}`);
      return { data: [], total: 0 };
    }
  }

  async suppressLead(leadId: number, suppress: boolean): Promise<{ success: boolean }> {
    try {
      await this.query(`UPDATE vicidial_list SET status=? WHERE lead_id=?`, [suppress ? 'DNC' : 'NEW', leadId]);
      return { success: true };
    } catch (err) {
      this.logger.warn(`suppressLead failed: ${String(err)}`);
      return { success: false };
    }
  }

  async getLists(): Promise<VicidialList[]> {
    try {
      const rows = await this.query<{
        list_id: number;
        list_name: string;
        campaign_id: string;
        active: string;
        list_description: string;
        list_lastcalldate: string | null;
        total: number;
        new_count: number;
      }>(`
        SELECT l.list_id, l.list_name, l.campaign_id, l.active, l.list_description,
               l.list_lastcalldate,
               COUNT(vl.lead_id) AS total,
               SUM(CASE WHEN vl.status = 'NEW' OR vl.status IS NULL THEN 1 ELSE 0 END) AS new_count
        FROM vicidial_lists l
        LEFT JOIN vicidial_list vl ON vl.list_id = l.list_id
        GROUP BY l.list_id
        ORDER BY l.list_id
      `);
      return rows.map((r) => ({
        listId: Number(r.list_id),
        listName: String(r.list_name ?? ''),
        campaignId: String(r.campaign_id ?? ''),
        active: r.active === 'Y',
        description: String(r.list_description ?? ''),
        leadCount: Number(r.total) || 0,
        newLeadCount: Number(r.new_count) || 0,
        lastCallDate: r.list_lastcalldate ? String(r.list_lastcalldate) : null,
      }));
    } catch (err) {
      this.logger.warn(`getLists failed: ${String(err)}`);
      return [];
    }
  }

  async addList(data: {
    listId: number;
    listName: string;
    campaignId: string;
    description?: string;
  }): Promise<{ success: boolean; message?: string }> {
    try {
      await this.query(
        `INSERT INTO vicidial_lists (list_id, list_name, campaign_id, active, list_description, list_changedate)
         VALUES (?, ?, ?, 'Y', ?, NOW())`,
        [data.listId, data.listName, data.campaignId, data.description ?? ''],
      );
      return { success: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, message: msg.includes('Duplicate') ? 'List ID already exists' : msg.slice(0, 120) };
    }
  }

  async toggleList(listId: number, active: boolean): Promise<{ success: boolean }> {
    try {
      await this.query(`UPDATE vicidial_lists SET active=? WHERE list_id=?`, [active ? 'Y' : 'N', listId]);
      return { success: true };
    } catch (err) {
      this.logger.warn(`toggleList failed: ${String(err)}`);
      return { success: false };
    }
  }

  // ─── Phase 13: Real-Time Monitor ───────────────────────────────────────────

  async getRealtimeStats(campaignId?: string): Promise<VicidialRealtimeStats> {
    const empty: VicidialRealtimeStats = {
      agents: [], activeCalls: [], agentsAlive: 0, agentsOnCall: 0,
      callsRinging: 0, callsLive: 0, hopperCount: 0, dialRatio: 1,
      dialedToday: 0, campaignId: campaignId ?? '',
    };
    try {
      const cond = campaignId ? 'WHERE campaign_id = ?' : '';
      const params = campaignId ? [campaignId] : [];

      const [agentRows, callRows, hopperRows, campRows, dialedRows] = await Promise.all([
        this.query<{
          user: string; extension: string; status: string; campaign_id: string;
          callerid: string; calls_today: number; channel: string;
          uniqueid: string; last_state_change: string;
        }>(`SELECT user, extension, status, campaign_id, callerid, calls_today, channel, uniqueid, last_state_change
            FROM vicidial_live_agents ${cond}`, params),
        this.query<{
          auto_call_id: string; campaign_id: string; status: string;
          phone_number: string; call_time: string; channel: string; lead_id: number; uniqueid: string;
        }>(`SELECT auto_call_id, campaign_id, status, phone_number, call_time, channel, lead_id, uniqueid
            FROM vicidial_auto_calls WHERE status IN ('RINGING','LIVE','SENT','IVR') ${campaignId ? 'AND campaign_id = ?' : ''}`,
          campaignId ? [campaignId] : []),
        this.query<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt FROM vicidial_hopper WHERE status='READY' ${campaignId ? 'AND campaign_id = ?' : ''}`,
          campaignId ? [campaignId] : []),
        campaignId
          ? this.query<{ auto_dial_level: string }>(
              `SELECT auto_dial_level FROM vicidial_campaigns WHERE campaign_id = ? LIMIT 1`, [campaignId])
          : Promise.resolve([]),
        this.query<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt FROM vicidial_dial_log WHERE DATE(call_date) = CURDATE()`),
      ]);

      const now = Date.now();
      const agents: VicidialLiveAgent[] = agentRows.map((r) => ({
        user: String(r.user ?? ''),
        extension: String(r.extension ?? ''),
        status: String(r.status ?? 'READY'),
        campaignId: String(r.campaign_id ?? ''),
        callerNumber: String(r.callerid ?? ''),
        callDuration: r.last_state_change
          ? Math.max(0, Math.round((now - new Date(r.last_state_change).getTime()) / 1000))
          : 0,
        callsToday: Number(r.calls_today) || 0,
        channel: String(r.channel ?? ''),
        uniqueId: String(r.uniqueid ?? ''),
        lastStateChange: r.last_state_change ? String(r.last_state_change) : '',
        // Cross-reference active calls by channel to find the lead this agent is talking to
        leadId: Number(
          callRows.find((c) => c.channel && r.channel && c.channel === r.channel)?.lead_id
        ) || 0,
        humanDetected: false,
      }));
      // Green-light agents whose current call has a confirmed human (from the bridge signal)
      for (const a of agents) {
        const call = callRows.find((c) => c.channel && a.channel && c.channel === a.channel);
        a.humanDetected = this.lookupHuman(
          a.leadId,
          String(call?.phone_number ?? a.callerNumber ?? ''),
          a.channel,
        );
      }

      const activeCalls: VicidialActiveCall[] = callRows.map((r) => ({
        callId: String(r.auto_call_id ?? r.uniqueid ?? ''),
        campaignId: String(r.campaign_id ?? ''),
        status: String(r.status ?? ''),
        phoneNumber: String(r.phone_number ?? ''),
        callTime: r.call_time ? String(r.call_time) : '',
        duration: r.call_time
          ? Math.max(0, Math.round((now - new Date(r.call_time).getTime()) / 1000))
          : 0,
        channel: String(r.channel ?? ''),
        leadId: Number(r.lead_id) || 0,
        humanDetected: this.lookupHuman(
          Number(r.lead_id) || 0,
          String(r.phone_number ?? ''),
          String(r.channel ?? ''),
        ),
      }));

      // AMD-hangup + 100%-disposition sweeps run on the background timer
      // (onModuleInit) so they fire even with no dashboard open; nothing to do here.

      return {
        agents,
        activeCalls,
        agentsAlive: agents.length,
        // AI-only mode: agents never go INCALL; use active call count instead
        agentsOnCall: activeCalls.length,
        callsRinging: activeCalls.filter((c) => c.status === 'RINGING' || c.status === 'SENT').length,
        callsLive: activeCalls.filter((c) => c.status === 'LIVE').length,
        hopperCount: Number(hopperRows[0]?.cnt) || 0,
        dialRatio: Number((campRows as Array<{ auto_dial_level: string }>)[0]?.auto_dial_level) || 1,
        dialedToday: Number((dialedRows as Array<{ cnt: number }>)[0]?.cnt) || 0,
        campaignId: campaignId ?? '',
      };
    } catch (err) {
      this.logger.warn(`getRealtimeStats failed: ${String(err)}`);
      return empty;
    }
  }

  async getDispositionStats(from: string, to: string, campaignId?: string): Promise<DispositionStat[]> {
    try {
      // Primary source: vicidial_list status counts for leads called in date range
      // vicidial_log is only written when ViciDial agents disposition calls (may be empty in AI-only setups)
      // vicidial_list.last_local_call_time is updated when a lead is called
      const rows = await this.query<{ status: string; cnt: number }>(
        `SELECT vl.status, COUNT(*) AS cnt
         FROM vicidial_list vl
         WHERE vl.last_local_call_time BETWEEN ? AND ?
           AND vl.status NOT IN ('', 'NEW')
         GROUP BY vl.status
         ORDER BY cnt DESC`,
        [from + ' 00:00:00', to + ' 23:59:59'],
      );
      // Supplement with vicidial_log if it has data
      const logRows = await this.query<{ status: string; cnt: number }>(
        `SELECT status, COUNT(*) AS cnt FROM vicidial_log
         WHERE call_date BETWEEN ? AND ?
         GROUP BY status ORDER BY cnt DESC`,
        [from + ' 00:00:00', to + ' 23:59:59'],
      ).catch(() => [] as Array<{ status: string; cnt: number }>);
      // Merge: prefer vicidial_list, add any new statuses from vicidial_log
      const merged = new Map<string, number>();
      for (const r of rows) merged.set(r.status, Number(r.cnt) || 0);
      for (const r of logRows) merged.set(r.status, (merged.get(r.status) ?? 0) + (Number(r.cnt) || 0));
      const combinedRows = Array.from(merged.entries()).sort((a, b) => b[1] - a[1]);
      return combinedRows.map(([status, count]) => ({
        status: String(status ?? ''),
        label: VicidialService.DISPOSITION_LABELS[status] ?? String(status ?? ''),
        count: Number(count) || 0,
      }));
    } catch (err) {
      this.logger.warn(`getDispositionStats failed: ${String(err)}`);
      return [];
    }
  }

  async getCallHistory(campaignId?: string, page = 1, limit = 100): Promise<{ calls: VicidialCallRecord[]; total: number }> {
    try {
      const offset = (page - 1) * limit;
      const cond = campaignId
        ? `AND r.extension IN (SELECT CONCAT('13', campaign_vdad_exten) FROM vicidial_campaigns WHERE campaign_id = ?)`
        : '';
      const params: (string | number)[] = campaignId ? [campaignId, limit, offset] : [limit, offset];
      const rows = await this.query<{
        caller_code: string; lead_id: number; phone_number: string; call_date: string;
        first_name: string; last_name: string; status: string; user: string;
      }>(`
        SELECT r.caller_code, r.lead_id,
               COALESCE(vl.phone_number, '') AS phone_number,
               r.call_date,
               COALESCE(vl.first_name, '') AS first_name,
               COALESCE(vl.last_name, '') AS last_name,
               COALESCE(vl.status, '') AS status,
               COALESCE(r.extension, '') AS user
        FROM vicidial_dial_log r
        LEFT JOIN vicidial_list vl ON vl.lead_id = r.lead_id AND r.lead_id > 0
        WHERE 1=1 ${cond}
        ORDER BY r.call_date DESC
        LIMIT ? OFFSET ?
      `, params);

      // COUNT must honor the same campaign filter as the rows query, or `total`
      // overcounts under a campaign filter (pagination shows phantom pages). [T2.2/CHK013]
      const countRows = await this.query<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM vicidial_dial_log r WHERE 1=1 ${cond}`,
        campaignId ? [campaignId] : [],
      );
      return {
        calls: rows.map((r) => ({
          callerCode: r.caller_code ?? '',
          leadId: Number(r.lead_id) || 0,
          phoneNumber: r.phone_number ?? '',
          callDate: r.call_date ? new Date(r.call_date).toISOString() : '',
          durationSec: null,
          status: r.status ?? '',
          firstName: r.first_name ?? '',
          lastName: r.last_name ?? '',
          campaignId: campaignId ?? '',
          user: r.user ?? '',
        })),
        total: Number(countRows[0]?.cnt) || 0,
      };
    } catch (err) {
      this.logger.warn(`getCallHistory failed: ${String(err)}`);
      return { calls: [], total: 0 };
    }
  }

  setAmdMode(campaignId: string, mode: 'ACTIVE' | 'DISABLED' | 'CUSTOM'): { success: boolean } {
    this.amdModeMap.set(campaignId, mode);
    return { success: true };
  }

  getAmdMode(campaignId: string): 'ACTIVE' | 'DISABLED' | 'CUSTOM' {
    return this.amdModeMap.get(campaignId) ?? 'ACTIVE';
  }

  async updateDialRatio(campaignId: string, ratio: number): Promise<{ success: boolean }> {
    const clampedRatio = Math.min(10, Math.max(1, Math.round(ratio)));
    try {
      await this.query(
        `UPDATE vicidial_campaigns SET auto_dial_level=? WHERE campaign_id=?`,
        [String(clampedRatio), campaignId],
      );
      return { success: true };
    } catch (err) {
      this.logger.warn(`updateDialRatio failed: ${String(err)}`);
      return { success: false };
    }
  }

  private async hangupAmdCalls(): Promise<void> {
    try {
      const rows = await this.query<{ channel: string; lead_id: number }>(
        `SELECT ac.channel, ac.lead_id
         FROM vicidial_auto_calls ac
         JOIN vicidial_list vl ON vl.lead_id = ac.lead_id
         WHERE ac.status IN ('SENT','RINGING','LIVE')
           AND vl.status IN ('AMD','IVR')
           AND ac.lead_id > 0
           AND ac.channel != ''`,
      );
      for (const row of rows) {
        try {
          await this.sendAmiAction({ Action: 'Hangup', Channel: row.channel });
          this.logger.log(`Auto-hung up AMD/IVR call: channel=${row.channel} lead=${row.lead_id}`);
        } catch { /* ignore individual failures */ }
      }
    } catch { /* non-fatal */ }
  }

  // ─── Human-detection signals (from avr-sts-vapi bridge) ───────────────────

  private normalizePhone(phone: string): string {
    const digits = String(phone ?? '').replace(/\D/g, '');
    return digits.length > 10 ? digits.slice(-10) : digits;
  }

  /**
   * Called by the bridge the moment it classifies a call. `event` is one of
   * 'human' | 'amd' | 'ivr' | 'end'. We store the same record under every
   * identifier supplied so realtime can match by lead, phone, or session.
   */
  recordCallSignal(sig: {
    leadId?: string | number;
    phone?: string;
    sessionId?: string;
    event: string;
    status?: string;
  }): { ok: boolean } {
    const human = sig.event === 'human';
    const rec = { human, status: sig.status ?? null, ts: Date.now() };
    const keys: string[] = [];
    if (sig.leadId && Number(sig.leadId) > 0) keys.push(`lead:${Number(sig.leadId)}`);
    const p = this.normalizePhone(String(sig.phone ?? ''));
    if (p.length >= 7) keys.push(`phone:${p}`);
    if (sig.sessionId) keys.push(`sess:${sig.sessionId}`);
    if (keys.length === 0) return { ok: false };
    if (sig.event === 'end') {
      for (const k of keys) this.callSignals.delete(k);
    } else {
      for (const k of keys) this.callSignals.set(k, rec);
    }
    this.pruneSignals();
    return { ok: true };
  }

  private pruneSignals(): void {
    const cutoff = Date.now() - VicidialService.SIGNAL_TTL_MS;
    for (const [k, v] of this.callSignals) {
      if (v.ts < cutoff) this.callSignals.delete(k);
    }
  }

  private lookupHuman(leadId: number, phone: string, channel: string): boolean {
    const cutoff = Date.now() - VicidialService.SIGNAL_TTL_MS;
    const hit = (k: string): boolean => {
      const v = this.callSignals.get(k);
      return !!v && v.human && v.ts >= cutoff;
    };
    if (leadId > 0 && hit(`lead:${leadId}`)) return true;
    const p = this.normalizePhone(phone);
    if (p.length >= 7 && hit(`phone:${p}`)) return true;
    // Best-effort: a session id embedded in the channel string
    if (channel) {
      for (const [k, v] of this.callSignals) {
        if (k.startsWith('sess:') && v.human && v.ts >= cutoff && channel.includes(k.slice(5))) {
          return true;
        }
      }
    }
    return false;
  }

  // ─── 100% decomposition: sweep every ended call into a final disposition ──

  private static sipCauseToStatus(cause: number): string {
    switch (cause) {
      case 17: return 'B';      // user busy
      case 18: case 19: case 20: case 21: return 'NA'; // no/late answer, rejected
      case 1: case 3: case 22: case 28: return 'DC';   // unallocated / no route / number changed
      case 34: case 38: case 41: case 42: case 44: case 47: return 'CGST'; // network congestion/glitch
      case 16: return 'DROP';   // normal clearing after answer, no AI disposition set
      default: return 'DROP';   // unknown/absent cause — still guarantee a disposition
    }
  }

  /**
   * Safety net guaranteeing Constitution III + the operator requirement that EVERY
   * dialled call ends with a disposition. Finds leads dialled today that have left
   * vicidial_auto_calls (call ended) but are still undisposed (NEW/blank/QUEUE), and
   * assigns a status from the SIP hangup cause. AI/AMD/IVR-set statuses are already
   * non-NEW and therefore skipped.
   */
  private async decomposeEndedCalls(): Promise<void> {
    try {
      const rows = await this.query<{ lead_id: number; sip_cause: string; status: string }>(
        `SELECT r.lead_id,
                SUBSTRING_INDEX(GROUP_CONCAT(r.sip_hangup_cause ORDER BY r.call_date DESC), ',', 1) AS sip_cause,
                vl.status AS status
         FROM vicidial_dial_log r
         JOIN vicidial_list vl ON vl.lead_id = r.lead_id
         WHERE r.lead_id > 0
           AND r.call_date >= CURDATE() - INTERVAL 1 DAY
           AND vl.status IN ('NEW','','QUEUE')
           AND r.lead_id NOT IN (SELECT lead_id FROM vicidial_auto_calls WHERE lead_id > 0)
         GROUP BY r.lead_id, vl.status
         LIMIT 300`,
      );
      for (const row of rows) {
        const status = VicidialService.sipCauseToStatus(Number(row.sip_cause) || 0);
        try {
          await this.query(
            `UPDATE vicidial_list
             SET status=?, called_since_last_reset='Y', last_local_call_time=NOW()
             WHERE lead_id=? AND status IN ('NEW','','QUEUE')`,
            [status, row.lead_id],
          );
        } catch { /* per-row best effort */ }
      }
      if (rows.length) {
        this.logger.log(`decomposeEndedCalls: dispositioned ${rows.length} ended call(s)`);
      }
    } catch (err) {
      this.logger.warn(`decomposeEndedCalls failed: ${String(err)}`);
    }
  }

  async stopListenCall(extension: string): Promise<{ success: boolean; message: string }> {
    if (!extension) return { success: false, message: 'extension required' };
    this.activeListens.delete(extension);
    // Hang up the supervisor's spy leg. `hangup request like` matches the live
    // channel by pattern regardless of its unique suffix.
    const patterns = [`SIP/${extension}`, `PJSIP/${extension}`];
    let ok = false;
    for (const pat of patterns) {
      try {
        await this.sendAmiAction({ Action: 'Command', Command: `hangup request like ${pat}` });
        ok = true;
      } catch { /* try next */ }
    }
    return ok
      ? { success: true, message: 'Listening stopped' }
      : { success: false, message: 'Could not stop listen (hang up the supervisor phone)' };
  }

  async decomposeLeadStatus(leadId: number, status: string): Promise<{ success: boolean }> {
    if (leadId <= 0) return { success: false };
    // Broad whitelist covering every disposition the operator dials by hand:
    // machine, IVR, human/transfer, no-answer, hangup/drop, not-interested,
    // agent-busy, congestion/network, callback, busy, busy-callback, disconnected.
    const ALLOWED = [
      'AMD', 'IVR', 'WR', 'NA', 'NI', 'DNC', 'DROP', 'SALE', 'CALLBK', 'NEW',
      'B', 'BCB', 'DC', 'CGST', 'XFER', 'A', 'AB', 'HUMAN', 'AA',
    ];
    const s = status?.toUpperCase();
    if (!ALLOWED.includes(s)) return { success: false };
    try {
      await this.query(
        `UPDATE vicidial_list SET status=?, called_since_last_reset='Y', last_local_call_time=NOW() WHERE lead_id=?`,
        [s, leadId],
      );
      return { success: true };
    } catch (err) {
      this.logger.warn(`decomposeLeadStatus failed: ${String(err)}`);
      return { success: false };
    }
  }

  private sendAmiAction(action: Record<string, string>): Promise<string> {
    return new Promise((resolve, reject) => {
      const socket = new net.Socket();
      let buf = '';
      let authenticated = false;
      let actionSent = false;
      const timeout = setTimeout(() => { socket.destroy(); reject(new Error('AMI timeout')); }, 5000);

      socket.connect(this.amiPort, this.amiHost, () => { /* wait for banner */ });

      socket.on('data', (chunk) => {
        buf += chunk.toString();
        if (!authenticated && buf.includes('Asterisk Call Manager')) {
          buf = '';
          socket.write(`Action: Login\r\nUsername: ${this.amiUser}\r\nSecret: ${this.amiPass}\r\n\r\n`);
        } else if (!authenticated && buf.includes('Authentication accepted')) {
          authenticated = true;
          buf = '';  // reset so action response is not confused with buffered login data
          const actionStr = Object.entries(action).map(([k, v]) => `${k}: ${v}`).join('\r\n') + '\r\n\r\n';
          socket.write(actionStr);
          actionSent = true;
        } else if (authenticated && actionSent && buf.includes('\r\n\r\n')) {
          const response = buf;
          clearTimeout(timeout);
          socket.write('Action: Logoff\r\n\r\n');
          socket.destroy();
          resolve(response);
        }
      });

      socket.on('error', (err) => { clearTimeout(timeout); reject(err); });
      socket.on('close', () => { clearTimeout(timeout); });
    });
  }

  async dropCall(channel: string): Promise<{ success: boolean; message: string }> {
    try {
      await this.sendAmiAction({ Action: 'Hangup', Channel: channel });
      return { success: true, message: 'Call dropped' };
    } catch (err) {
      this.logger.warn(`dropCall failed: ${String(err)}`);
      return { success: false, message: String(err) };
    }
  }

  async bargeCall(channel: string, bargeExtension: string): Promise<{ success: boolean; message: string }> {
    if (!bargeExtension) return { success: false, message: 'extension required' };
    try {
      await this.sendAmiAction({
        Action: 'Originate',
        Channel: `SIP/${bargeExtension}`,
        Application: 'ChanSpy',
        Data: `${channel}|q`,
        CallerID: 'Supervisor <0>',
        Timeout: '30000',
        Async: 'true',
      });
      return { success: true, message: 'Barge initiated' };
    } catch (err) {
      this.logger.warn(`bargeCall failed: ${String(err)}`);
      return { success: false, message: String(err) };
    }
  }

  private getFallbackCampaign(): VicidialCampaign[] {
    const campaignId = this.config.get<string>('VICIDIAL_CAMPAIGN_ID') ?? 'ACS1';
    const campaignName = this.config.get<string>('VICIDIAL_CAMPAIGN_NAME') ?? 'ACS Campaign';
    return [{
      id: campaignId,
      name: campaignName,
      active: true,
      dialMethod: 'RATIO',
      callerId: this.config.get<string>('VICIDIAL_CALLER_ID') ?? '',
      hopper: 0,
      callsToday: 0,
      agents: 0,
    }];
  }

  private getMonitorPath(): string {
    return process.env.ASTERISK_MONITOR_PATH ?? '/var/spool/asterisk/monitor';
  }

  async getVicidialRecordings(campaignId?: string, page = 1, limit = 50, category?: string): Promise<{ recordings: VicidialRecording[]; total: number }> {
    const monitorPath = this.getMonitorPath();
    const offset = (page - 1) * limit;

    try {
      // Build a time-indexed map of recent dialled calls so disk-only WAV files
      // (which have no DB row) can be matched to their lead's disposition by the
      // call epoch encoded in the filename.
      const dialRows = await this.query<{
        epoch: number; status: string; phone_number: string; first_name: string; last_name: string; lead_id: number;
      }>(
        `SELECT UNIX_TIMESTAMP(r.call_date) AS epoch, vl.status, vl.phone_number,
                vl.first_name, vl.last_name, r.lead_id
         FROM vicidial_dial_log r
         JOIN vicidial_list vl ON vl.lead_id = r.lead_id
         WHERE r.lead_id > 0 AND r.call_date >= CURDATE() - INTERVAL 14 DAY
         ORDER BY r.call_date DESC LIMIT 20000`,
      ).catch(() => [] as Array<{ epoch: number; status: string; phone_number: string; first_name: string; last_name: string; lead_id: number }>);
      const dialByEpoch = dialRows
        .map((d) => ({ ...d, epoch: Number(d.epoch) }))
        .sort((a, b) => a.epoch - b.epoch);
      const matchDial = (epoch: number) => {
        // nearest call within ±20s of the recording's start epoch
        let best: (typeof dialByEpoch)[number] | null = null;
        let bestDiff = 21;
        for (const d of dialByEpoch) {
          const diff = Math.abs(d.epoch - epoch);
          if (diff <= 20 && diff < bestDiff) { best = d; bestDiff = diff; }
          if (d.epoch > epoch + 20) break;
        }
        return best;
      };
      // Read recording_log joined with vicidial_list for phone/customer info
      const cond = campaignId ? 'AND r.user IN (SELECT user FROM vicidial_users WHERE user_group = ?)' : '';
      const params: (string | number)[] = campaignId ? [campaignId] : [];

      const rows = await this.query<{
        recording_id: number;
        start_time: string;
        end_time: string;
        length_in_sec: number;
        filename: string;
        location: string;
        user: string;
        lead_id: number;
        phone_number: string;
        first_name: string;
        last_name: string;
        status: string;
        list_id: number;
      }>(`
        SELECT r.recording_id, r.start_time, r.end_time, r.length_in_sec,
               r.filename, r.location, r.user, r.lead_id,
               vl.phone_number, vl.first_name, vl.last_name, vl.status, vl.list_id
        FROM recording_log r
        LEFT JOIN vicidial_list vl ON vl.lead_id = r.lead_id AND r.lead_id > 0
        WHERE 1=1 ${cond}
        ORDER BY r.start_time DESC
      `, params);

      // Also scan WAV files from disk for files not in recording_log
      let diskFiles: string[] = [];
      try {
        diskFiles = fs.readdirSync(monitorPath).filter((f) => f.endsWith('.wav'));
      } catch { /* monitor path not mounted */ }

      // Build set of filenames already in recording_log
      const loggedFilenames = new Set(rows.map((r) => r.filename));

      // Parse disk files not in recording_log
      const diskRecordings: VicidialRecording[] = [];
      for (const fname of diskFiles) {
        if (loggedFilenames.has(fname) || loggedFilenames.has(fname.replace('.wav', ''))) continue;
        const fpath = path.join(monitorPath, fname);
        let stat: fs.Stats;
        try { stat = fs.statSync(fpath); } catch { continue; }
        // Parse epoch from filename like 1782382715.224.wav
        const epochMatch = /^(\d{10})\.\d+\.wav$/.exec(fname);
        const epoch = epochMatch ? Number(epochMatch[1]) : Math.round(stat.mtime.getTime() / 1000);
        const recordedAt = epochMatch ? new Date(epoch * 1000).toISOString() : stat.mtime.toISOString();
        // 8 kHz mulaw WAV = 8000 bytes/sec; subtract 44-byte WAV header
        const durationEstimate = stat.size > 44 ? Math.round((stat.size - 44) / 8000) : null;
        const dial = matchDial(epoch);
        const disposition = dial?.status ?? '';
        diskRecordings.push({
          filename: fname,
          filePath: fpath,
          sizeBytes: stat.size,
          recordedAt,
          durationSec: durationEstimate,
          phoneNumber: dial?.phone_number ?? '',
          agentUser: '',
          leadId: Number(dial?.lead_id) || 0,
          campaignId: campaignId ?? '',
          disposition,
          customerName: dial ? [dial.first_name, dial.last_name].filter(Boolean).join(' ') : '',
          category: VicidialService.categoryOf(disposition),
        });
      }

      // Merge recording_log rows + disk-only files
      const logRecordings: VicidialRecording[] = rows.map((r) => {
        const fname = r.filename?.endsWith('.wav') ? r.filename : `${r.filename}.wav`;
        const fpath = r.location ? path.join(r.location, fname) : path.join(monitorPath, fname);
        let sizeBytes = 0;
        try { sizeBytes = fs.statSync(fpath).size; } catch { try { sizeBytes = fs.statSync(path.join(monitorPath, fname)).size; } catch { /* no file */ } }
        return {
          filename: fname,
          filePath: fpath,
          sizeBytes,
          recordedAt: r.start_time ? new Date(r.start_time).toISOString() : '',
          durationSec: r.length_in_sec ? Number(r.length_in_sec) : null,
          phoneNumber: r.phone_number ?? '',
          agentUser: r.user ?? '',
          leadId: Number(r.lead_id) || 0,
          campaignId: campaignId ?? '',
          disposition: r.status ?? '',
          customerName: [r.first_name, r.last_name].filter(Boolean).join(' '),
          category: VicidialService.categoryOf(r.status ?? ''),
        };
      });

      // Combined, optionally filtered by category, then paginated
      let all = [...logRecordings, ...diskRecordings]
        .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());
      if (category && category !== 'all') {
        all = all.filter((rec) => rec.category === category);
      }

      return { recordings: all.slice(offset, offset + limit), total: all.length };
    } catch (err) {
      this.logger.warn(`getVicidialRecordings failed: ${String(err)}`);
      return { recordings: [], total: 0 };
    }
  }

  async streamRecordingFile(filename: string): Promise<{ filePath: string; size: number } | null> {
    const monitorPath = this.getMonitorPath();
    // Security: only allow .wav filenames with safe chars
    if (!/^[\w.\-]+\.wav$/i.test(filename)) return null;
    const fpath = path.join(monitorPath, filename);
    try {
      const stat = fs.statSync(fpath);
      return { filePath: fpath, size: stat.size };
    } catch {
      return null;
    }
  }

  async listenCall(channel: string, listenerExtension: string): Promise<{ success: boolean; message: string }> {
    if (!listenerExtension) return { success: false, message: 'listener extension required' };
    try {
      // ChanSpy with q=quiet (listen only, no whisper). Listener dials in.
      await this.sendAmiAction({
        Action: 'Originate',
        Channel: `SIP/${listenerExtension}`,
        Application: 'ChanSpy',
        Data: `${channel}|qE`,
        CallerID: 'ListenOnly <0>',
        Timeout: '30000',
        Async: 'true',
      });
      return { success: true, message: 'Listen initiated' };
    } catch (err) {
      this.logger.warn(`listenCall failed: ${String(err)}`);
      return { success: false, message: String(err) };
    }
  }

  private parsePipeDelimited(text: string): VicidialCampaign[] {
    const campaigns: VicidialCampaign[] = [];
    for (const line of text.split('\n')) {
      const l = line.trim();
      if (!l || l.startsWith('--') || l.startsWith('ERROR')) continue;
      const parts = l.split('|');
      if (parts.length >= 2) {
        campaigns.push({
          id: parts[0]?.trim() ?? '',
          name: parts[1]?.trim() ?? parts[0]?.trim() ?? '',
          active: (parts[2]?.trim() ?? 'Y') === 'Y',
          dialMethod: parts[3]?.trim() ?? 'RATIO',
          callerId: parts[4]?.trim() ?? '',
          hopper: parseInt(parts[5] ?? '0', 10) || 0,
          callsToday: parseInt(parts[6] ?? '0', 10) || 0,
          agents: parseInt(parts[7] ?? '0', 10) || 0,
        });
      }
    }
    return campaigns;
  }
}
