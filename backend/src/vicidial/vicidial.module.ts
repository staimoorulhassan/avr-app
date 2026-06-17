import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { VicidialService } from './vicidial.service';
import { VicidialController } from './vicidial.controller';

@Module({
  imports: [ConfigModule],
  providers: [VicidialService],
  controllers: [VicidialController],
  exports: [VicidialService],
})
export class VicidialModule {}
