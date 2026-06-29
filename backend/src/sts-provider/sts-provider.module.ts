import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DockerModule } from '../docker/docker.module';
import { StsProviderService } from './sts-provider.service';
import { StsProviderController } from './sts-provider.controller';

@Module({
  imports: [ConfigModule, DockerModule],
  providers: [StsProviderService],
  controllers: [StsProviderController],
  exports: [StsProviderService],
})
export class StsProviderModule {}
