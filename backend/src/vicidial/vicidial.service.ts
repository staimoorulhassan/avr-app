import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as net from 'net';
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

export interface ManualDialResult {
  success: boolean;
  message: string;
}

@Injectable()
export class VicidialService implements OnModuleDestroy {
  private readonly logger = new Logger(VicidialService.name);
  private pool: mysql.Pool | null = null;
  private poolFailed = false;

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

  async onModuleDestroy(): Promise<void> {
    if (this.pool) {
      await this.pool.end().catch(() => undefined);
    }
  }

  private get serverUrl(): string {
    return this.config.get<string>('VICIDIAL_SERVER_URL') ?? 'http://192.168.245.128';
  }
  private get apiUser(): string {
    return this.config.get<string>('VICIDIAL_API_USER') ?? '6666';
  }
  private get apiPass(): string {
    return this.config.get<string>('VICIDIAL_API_PASS') ?? 'A1b2c3d4';
  }
  private get amiHost(): string {
    return this.config.get<string>('VICIDIAL_AMI_HOST') ?? '192.168.245.128';
  }
  private get amiPort(): number {
    return parseInt(this.config.get<string>('VICIDIAL_AMI_PORT') ?? '5038', 10);
  }
  private get amiUser(): string {
    return this.config.get<string>('VICIDIAL_AMI_USER') ?? 'cron';
  }
  private get amiPass(): string {
    return this.config.get<string>('VICIDIAL_AMI_PASS') ?? '1234';
  }

  private async query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]> {
    if (!this.pool) throw new Error('MySQL pool not initialized');
    const conn = await this.pool.getConnection();
    try {
      const [rows] = await conn.execute(sql, params);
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
               c.campaign_cid, c.hopper_level, c.calls_today,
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
        login_time: string | null;
      }>(`
        SELECT la.user, u.full_name, la.campaign_id, la.status,
               la.calls_today, la.login_time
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
        loginTime: r.login_time ? String(r.login_time) : null,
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
        campaign_id: string;
        email: string;
        phone_login: string;
      }>(`
        SELECT user, full_name, user_level, active, campaign_id, email, phone_login
        FROM vicidial_users
        ORDER BY full_name
      `);

      return rows.map((r) => ({
        user: r.user,
        fullName: r.full_name ?? r.user,
        userLevel: r.user_level ?? '1',
        active: r.active === 'Y',
        campaignId: r.campaign_id ?? '',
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

  async manualDialViaAmi(phone: string, callerId: string, agentExtension: string): Promise<ManualDialResult> {
    return new Promise((resolve) => {
      const socket = new net.Socket();
      let buffer = '';
      let loggedIn = false;
      const dialPhone = phone.replace(/^\+1/, '');

      const timeout = setTimeout(() => {
        socket.destroy();
        resolve({ success: false, message: 'AMI connection timeout' });
      }, 8000);

      socket.on('data', (data: Buffer) => {
        buffer += data.toString('ascii');
        const blocks = buffer.split('\r\n\r\n');
        buffer = blocks.pop() ?? '';

        for (const block of blocks) {
          if (!block.trim()) continue;

          if (!loggedIn && block.startsWith('Asterisk Call Manager')) {
            socket.write(`Action: Login\r\nUsername: ${this.amiUser}\r\nSecret: ${this.amiPass}\r\n\r\n`);
            continue;
          }

          if (block.includes('Authentication accepted')) {
            loggedIn = true;
            const originate = [
              'Action: Originate',
              `Channel: Local/${dialPhone}@default`,
              `Exten: ${agentExtension || dialPhone}`,
              'Context: default',
              'Priority: 1',
              'Timeout: 30000',
              `CallerID: AVR <${callerId || this.apiUser}>`,
              'Async: true',
              '',
              '',
            ].join('\r\n');
            socket.write(originate);
            continue;
          }

          if (loggedIn && (block.includes('Response: Success') || block.includes('Originate successfully'))) {
            clearTimeout(timeout);
            socket.destroy();
            resolve({ success: true, message: `Call to ${phone} initiated` });
            return;
          }

          if (block.includes('Response: Error')) {
            clearTimeout(timeout);
            socket.destroy();
            resolve({ success: false, message: block });
            return;
          }
        }
      });

      socket.on('error', (err) => {
        clearTimeout(timeout);
        resolve({ success: false, message: `AMI error: ${err.message}` });
      });

      socket.connect(this.amiPort, this.amiHost);
    });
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
