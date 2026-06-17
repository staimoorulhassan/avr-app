import { Module } from '@nestjs/common';
import { SocketServerService } from './socket-server.service';
import { CallEventService } from './call-event.service';

@Module({
  providers: [SocketServerService, CallEventService],
  exports: [SocketServerService, CallEventService],
})
export class RealtimeModule {}
