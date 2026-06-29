import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter } from 'events';
import * as net from 'net';

export interface AmiEvent {
  event: string;
  channel?: string;
  uniqueid?: string;
  calleridnum?: string;
  exten?: string;
  context?: string;
  reason?: string;
  variable?: string;
  value?: string;
  [key: string]: string | undefined;
}

@Injectable()
export class AmiClientService
  extends EventEmitter
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(AmiClientService.name);
  private socket: net.Socket | null = null;
  private buffer = '';
  private connected = false;
  private destroyed = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectDelay = 3000;

  private readonly host: string;
  private readonly port: number;
  private readonly username: string;
  private readonly password: string;

  constructor(private readonly config: ConfigService) {
    super();
    this.host = config.get<string>('ASTERISK_AMI_HOST') ?? 'localhost';
    this.port = parseInt(config.get<string>('ASTERISK_AMI_PORT') ?? '5038', 10);
    this.username = config.get<string>('ASTERISK_AMI_USER') ?? 'admin';
    this.password = config.get<string>('ASTERISK_AMI_PASS') ?? '';
  }

  onModuleInit(): void {
    this.reconnectDelay = 3000;
    this.connect();
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.socket?.destroy();
  }

  isConnected(): boolean {
    return this.connected;
  }

  async action(fields: Record<string, string>): Promise<void> {
    if (!this.connected || !this.socket) {
      throw new Error('AMI not connected');
    }
    const payload =
      Object.entries(fields)
        .map(([k, v]) => `${k}: ${v}`)
        .join('\r\n') + '\r\n\r\n';
    this.socket.write(payload);
  }

  async hangup(channel: string): Promise<void> {
    await this.action({ Action: 'Hangup', Channel: channel });
  }

  async originate(channel: string, exten: string, context: string): Promise<void> {
    await this.action({
      Action: 'Originate',
      Channel: channel,
      Exten: exten,
      Context: context,
      Priority: '1',
      Async: 'true',
    });
  }

  async ping(): Promise<void> {
    await this.action({ Action: 'Ping' });
  }

  private connect(): void {
    if (this.destroyed) return;
    this.logger.log(`Connecting to AMI at ${this.host}:${this.port}...`);
    this.buffer = '';
    this.socket = new net.Socket();

    this.socket.on('data', (data: Buffer) => this.onData(data));
    this.socket.on('error', (err: Error) => {
      this.logger.warn(`AMI socket error: ${err.message}`);
      this.connected = false;
      this.emit('disconnected');
      this.scheduleReconnect();
    });
    this.socket.on('close', () => {
      this.connected = false;
      this.emit('disconnected');
      this.scheduleReconnect();
    });

    this.socket.connect(this.port, this.host);
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, this.reconnectDelay);
    // Exponential backoff: 3s → 6s → 12s → ... → 60s max
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, 60_000);
  }

  private onData(data: Buffer): void {
    this.buffer += data.toString('ascii');
    const blocks = this.buffer.split('\r\n\r\n');
    this.buffer = blocks.pop() ?? '';
    for (const block of blocks) {
      if (!block.trim()) continue;
      if (!this.connected && block.startsWith('Asterisk Call Manager')) {
        this.login();
        continue;
      }
      const parsed = this.parseBlock(block);
      if (
        parsed.response === 'Success' &&
        parsed.message === 'Authentication accepted'
      ) {
        this.connected = true;
        this.reconnectDelay = 3000;
        this.logger.log('AMI authenticated and connected');
        this.emit('connected');
        continue;
      }
      if (parsed.event) {
        this.emit('amiEvent', parsed);
        this.emit(parsed.event.toLowerCase(), parsed);
      }
    }
  }

  private login(): void {
    if (!this.socket) return;
    const payload = `Action: Login\r\nUsername: ${this.username}\r\nSecret: ${this.password}\r\n\r\n`;
    this.socket.write(payload);
  }

  private parseBlock(
    block: string,
  ): AmiEvent & { response?: string; message?: string } {
    const result: Record<string, string> = {};
    for (const line of block.split('\r\n')) {
      const idx = line.indexOf(':');
      if (idx > 0) {
        const key = line.substring(0, idx).trim().toLowerCase();
        const val = line.substring(idx + 1).trim();
        result[key] = val;
      }
    }
    return result as AmiEvent & { response?: string; message?: string };
  }
}
