import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Server, Socket } from 'socket.io';

interface TranscriptEntry {
  sequence: number;
  speaker: 'ai' | 'human';
  text: string;
  spoken_at: string;
  confidence?: number;
}

@Injectable()
export class SocketServerService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SocketServerService.name);
  private io: Server | null = null;
  private readonly transcriptCache = new Map<string, TranscriptEntry[]>();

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

      socket.on('joinTranscript', (callId: string) => {
        const room = `transcript:${callId}`;
        void socket.join(room);
        const history = this.transcriptCache.get(callId) ?? [];
        socket.emit('transcript.history', {
          type: 'transcript.history',
          call_id: callId,
          entries: history,
        });
        this.logger.debug(`Socket ${socket.id} joined ${room}, sent ${history.length} history entries`);
      });

      socket.on('leaveTranscript', (callId: string) => {
        void socket.leave(`transcript:${callId}`);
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


  emitToRoom(room: string, event: string, data: unknown): void {
    if (!this.io) return;
    this.io.of('/calls').to(room).emit(event, data);
  }

  emitTranscriptTurn(callId: string, entry: TranscriptEntry): void {
    const cache = this.transcriptCache.get(callId) ?? [];
    cache.push(entry);
    this.transcriptCache.set(callId, cache);

    if (!this.io) return;
    this.io.of('/calls').to(`transcript:${callId}`).emit('transcript.turn', {
      type: 'transcript.turn',
      call_id: callId,
      entry,
    });
  }

  clearTranscriptCache(callId: string): void {
    this.transcriptCache.delete(callId);
  }

  getServer(): Server | null {
    return this.io;
  }
}
