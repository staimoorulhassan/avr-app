import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as ariClient from 'ari-client';

@Injectable()
export class AriClientService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AriClientService.name);
  private ari: ariClient.Client | null = null;
  private readonly ariUrl: string;
  private readonly ariUser: string;
  private readonly ariPass: string;

  constructor(private readonly config: ConfigService) {
    this.ariUrl =
      config.get<string>('ASTERISK_ARI_URL') ?? 'http://localhost:8088/ari';
    this.ariUser = config.get<string>('ASTERISK_ARI_USER') ?? 'asterisk';
    this.ariPass = config.get<string>('ASTERISK_ARI_PASS') ?? '';
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.connect();
    } catch (err) {
      this.logger.warn(`ARI init skipped: ${String(err)}`);
    }
  }

  onModuleDestroy(): void {
    if (this.ari) {
      try {
        this.ari.stop();
      } catch {}
    }
  }

  private async connect(): Promise<void> {
    try {
      this.ari = await ariClient.connect(
        this.ariUrl,
        this.ariUser,
        this.ariPass,
      );
      this.logger.log('ARI connected');
      this.ari.on('WebSocketReconnecting', () =>
        this.logger.warn('ARI WebSocket reconnecting...'),
      );
    } catch (err) {
      this.logger.warn(
        `ARI connect failed: ${String(err)} — will retry on next call`,
      );
    }
  }

  async dialChannel(
    phone: string,
    callerId: string,
    appArgs = '',
  ): Promise<string> {
    if (!this.ari) throw new Error('ARI not connected');
    const channel = this.ari.Channel();
    await channel.originate({
      endpoint: `PJSIP/${phone}`,
      callerId,
      app: 'acs-calling',
      appArgs,
    });
    return channel.id;
  }

  async bridgeToVapi(channelId: string, sipTrunkUri: string): Promise<string> {
    if (!this.ari) throw new Error('ARI not connected');
    const bridge = this.ari.Bridge();
    await bridge.create({ type: 'mixing' });
    await bridge.addChannel({ channel: channelId });

    const vapiChannel = this.ari.Channel();
    await vapiChannel.originate({
      endpoint: `PJSIP/${sipTrunkUri}`,
      app: 'acs-calling',
    });
    await bridge.addChannel({ channel: vapiChannel.id });
    return bridge.id;
  }

  async startRecording(channelId: string, name: string): Promise<void> {
    if (!this.ari) throw new Error('ARI not connected');
    const channel = this.ari.Channel(channelId);
    await channel.record(
      { name, format: 'wav', maxDurationSeconds: 3600 },
      {} as ariClient.LiveRecording,
    );
  }

  async hangup(channelId: string): Promise<void> {
    if (!this.ari) throw new Error('ARI not connected');
    try {
      const channel = this.ari.Channel(channelId);
      await channel.hangup();
    } catch (err) {
      this.logger.warn(`Hangup failed for ${channelId}: ${String(err)}`);
    }
  }

  async createConference(
    leadChannelId: string,
    agentSipUri: string,
  ): Promise<{ conferenceId: string; agentChannelId: string }> {
    if (!this.ari) throw new Error('ARI not connected');
    const bridge = this.ari.Bridge();
    await bridge.create({ type: 'mixing' });
    await bridge.addChannel({ channel: leadChannelId });

    const agentChannel = this.ari.Channel();
    await agentChannel.originate({
      endpoint: `PJSIP/${agentSipUri}`,
      app: 'acs-calling',
    });
    await bridge.addChannel({ channel: agentChannel.id });
    return { conferenceId: bridge.id, agentChannelId: agentChannel.id };
  }

  async removeFromBridge(bridgeId: string, channelId: string): Promise<void> {
    if (!this.ari) throw new Error('ARI not connected');
    const bridge = this.ari.Bridge(bridgeId);
    await bridge.removeChannel({ channel: channelId });
  }

  isConnected(): boolean {
    return this.ari !== null;
  }
}
