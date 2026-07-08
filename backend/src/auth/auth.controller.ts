import { Body, Controller, HttpCode, HttpStatus, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { LoginDto } from './dto/login.dto';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { JwtPayload } from './interfaces/jwt-payload.interface';
import { AuditService } from '../audit/audit.service';
import { ActivityEventType } from '../audit/activity-log.entity';
import { SessionEndReason } from '../audit/login-session.entity';
import { extractRequestMeta } from '../common/request-meta';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly audit: AuditService,
  ) {}

  @Post('login')
  async login(@Body() loginDto: LoginDto, @Req() req: Request) {
    const meta = extractRequestMeta(req);
    let user;
    try {
      user = await this.authService.validateUser(loginDto.username, loginDto.password);
    } catch (err) {
      // FR-009: log the failed attempt (attempted username, IP, device), then rethrow.
      await this.audit.record({
        actorUsername: loginDto.username,
        eventType: ActivityEventType.LOGIN_FAILED,
        description: 'Failed login attempt',
        ipAddress: meta.ipAddress,
        device: meta.device,
      });
      throw err instanceof UnauthorizedException ? err : new UnauthorizedException('Invalid credentials');
    }

    const sessionId = await this.audit.openSession({
      actorId: user.id,
      actorUsername: user.username,
      ipAddress: meta.ipAddress,
      device: meta.device,
    });
    await this.audit.record({
      actorId: user.id,
      actorUsername: user.username,
      actorRole: user.role,
      eventType: ActivityEventType.LOGIN_SUCCESS,
      description: 'Signed in',
      ipAddress: meta.ipAddress,
      device: meta.device,
      sessionId,
    });

    return this.authService.login(user);
  }

  @UseGuards(JwtAuthGuard)
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: Request) {
    const user = (req as unknown as { user?: JwtPayload }).user;
    const meta = extractRequestMeta(req);
    if (user?.sub) {
      await this.audit.closeSessionForActor(user.sub, SessionEndReason.LOGOUT);
      await this.audit.record({
        actorId: user.sub,
        actorUsername: user.username,
        actorRole: user.role,
        eventType: ActivityEventType.LOGOUT,
        description: 'Signed out',
        ipAddress: meta.ipAddress,
        device: meta.device,
      });
    }
    return { ok: true };
  }
}
