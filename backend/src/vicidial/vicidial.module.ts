import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuditModule } from '../audit/audit.module';
import { VicidialService } from './vicidial.service';
import { VicidialController } from './vicidial.controller';
import { VicidialSignalController } from './vicidial-signal.controller';

@Module({
  imports: [ConfigModule, AuditModule],
  providers: [VicidialService],
  controllers: [VicidialController, VicidialSignalController],
  exports: [VicidialService],
})
export class VicidialModule {}
