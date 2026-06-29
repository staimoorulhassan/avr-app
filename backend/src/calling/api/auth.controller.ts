import {
  Controller,
  Post,
  Get,
  Body,
  Request,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { IsString, IsNotEmpty } from 'class-validator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { AuthService } from '../../auth/auth.service';

class LoginDto {
  @IsString()
  @IsNotEmpty()
  username: string;

  @IsString()
  @IsNotEmpty()
  password: string;
}

interface AuthenticatedRequest {
  user: { id: string; username: string; role: string };
}

@Controller('api/v1/calling/auth')
export class CallingAuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
  ): Promise<{ access_token: string; role: string }> {
    const user = await this.authService.validateUser(dto.username, dto.password);
    const { access_token } = await this.authService.login(user);
    return { access_token, role: user.role };
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  logout(): void {
    // JWT is stateless — client must discard the token.
    // Server-side revocation requires a Redis blocklist (T032 extension).
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@Request() req: AuthenticatedRequest): { id: string; username: string; role: string } {
    return req.user;
  }
}
