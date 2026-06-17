import { Controller, Get } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { DncGateService } from '../compliance/dnc-gate.service';
import { AmiClientService } from '../telephony/ami-client.service';
import { SocketServerService } from '../realtime/socket-server.service';

interface HealthStatus {
  status: 'ok' | 'degraded';
  checks: {
    postgres: 'ok' | 'error';
    redis: 'ok' | 'error';
    ami: 'ok' | 'disconnected';
    socketio: 'ok' | 'unavailable';
  };
  timestamp: string;
}

@Controller('api/v1/calling')
export class HealthController {
  constructor(
    @InjectDataSource('calling') private readonly dataSource: DataSource,
    private readonly dncGate: DncGateService,
    private readonly amiClient: AmiClientService,
    private readonly socketServer: SocketServerService,
  ) {}

  @Get('health')
  async health(): Promise<HealthStatus> {
    const checks: HealthStatus['checks'] = {
      postgres: 'error',
      redis: 'error',
      ami: 'disconnected',
      socketio: 'unavailable',
    };

    try {
      await this.dataSource.query('SELECT 1');
      checks.postgres = 'ok';
    } catch {}

    try {
      await this.dncGate.getRedis().ping();
      checks.redis = 'ok';
    } catch {}

    if (this.amiClient.isConnected()) {
      checks.ami = 'ok';
    }

    if (this.socketServer.getServer() !== null) {
      checks.socketio = 'ok';
    }

    const allOk = Object.values(checks).every((v) => v === 'ok');
    return {
      status: allOk ? 'ok' : 'degraded',
      checks,
      timestamp: new Date().toISOString(),
    };
  }
}
