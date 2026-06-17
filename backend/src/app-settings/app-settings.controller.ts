import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { UserRole } from '../users/user.entity';
import { AppSettingsService } from './app-settings.service';

const ALLOWED_KEYS = new Set([
  'VAPI_API_KEY',
  'VAPI_DEFAULT_ASSISTANT_ID',
  'VAPI_DEFAULT_PHONE_NUMBER_ID',
]);

@Controller('settings')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AppSettingsController {
  constructor(private readonly settings: AppSettingsService) {}

  @Get()
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  async getAll(): Promise<Record<string, string>> {
    return this.settings.getAll();
  }

  @Put()
  @Roles(UserRole.ADMIN)
  async setMany(
    @Body() body: Record<string, string>,
  ): Promise<{ success: true }> {
    const filtered = Object.fromEntries(
      Object.entries(body).filter(([k]) => ALLOWED_KEYS.has(k)),
    );
    await this.settings.setMany(filtered);
    return { success: true };
  }
}
