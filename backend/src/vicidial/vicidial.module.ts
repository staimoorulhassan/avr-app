import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { VicidialService } from './vicidial.service';
import { VicidialController } from './vicidial.controller';
import { VicidialSignalController } from './vicidial-signal.controller';

@Module({
  imports: [ConfigModule],
  providers: [VicidialService],
  controllers: [VicidialController, VicidialSignalController],
  exports: [VicidialService],
})
export class VicidialModule {}
