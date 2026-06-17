import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Server, Socket } from 'socket.io';

@Injectable()
export class SocketServerService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SocketServerService.name);
  private io: Server | null = null;

  constructor(
    private readonly httpAdapterHost: HttpAdapterHost,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap(): void {
    const httpServer =
      this.httpAdapterHost.httpAdapter.getHttpServer() as import('http').Server;
    const frontendUrl =
      this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:3000';
    const io = new Server(httpServer, {
      cors: { origin: frontendUrl, credentials: true },
    });
    this.attachServer(io);
  }

  attachServer(server: Server): void {
    this.io = server;
    this.setupCallsNamespace();
  }

  private setupCallsNamespace(): void {
    if (!this.io) return;
    const ns = this.io.of('/calls');
    ns.on('connection', (socket: Socket) => {
      this.logger.debug(`Socket connected to /calls: ${socket.id}`);

      socket.on('joinCampaign', (campaignId: string) => {
        void socket.join(`campaign:${campaignId}`);
        this.logger.debug(`Socket ${socket.id} joined campaign:${campaignId}`);
      });

      socket.on('leaveCampaign', (campaignId: string) => {
        void socket.leave(`campaign:${campaignId}`);
      });

      socket.on('disconnect', () => {
        this.logger.debug(`Socket disconnected from /calls: ${socket.id}`);
      });
    });
  }

  emitToCallsNamespace(event: string, data: unknown): void {
    if (!this.io) return;
    this.io.of('/calls').emit(event, data);
  }

  emitToCampaignRoom(campaignId: string, event: string, data: unknown): void {
    if (!this.io) return;
    this.io.of('/calls').to(`campaign:${campaignId}`).emit(event, data);
  }

  getServer(): Server | null {
    return this.io;
  }
}
