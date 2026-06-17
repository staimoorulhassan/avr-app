import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  HttpCode,
  HttpStatus,
  UseGuards,
  Request,
  ParseUUIDPipe,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { AgentCallingService } from '../campaigns/agent-calling.service';
import { AgentCallingState } from '../entities/agent-calling.entity';

export interface AgentLoginDto {
  email: string;
  password: string;
}

export interface AgentStateDto {
  state: AgentCallingState;
}

export interface CreateAgentDto {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  organisationId: string;
}

interface RequestWithAgent extends Request {
  user: { sub: string; email: string; role: string; orgId?: string };
}

@Controller('api/v1/agents')
export class AgentsController {
  constructor(private readonly agentService: AgentCallingService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() dto: AgentLoginDto) {
    return this.agentService.login(dto.email, dto.password);
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Request() req: RequestWithAgent) {
    await this.agentService.logout(req.user.sub);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async getMe(@Request() req: RequestWithAgent) {
    return this.agentService.findById(req.user.sub);
  }

  @Patch('me/state')
  @UseGuards(JwtAuthGuard)
  async updateState(
    @Request() req: RequestWithAgent,
    @Body() dto: AgentStateDto,
  ) {
    return this.agentService.transitionState(req.user.sub, dto.state);
  }

  @Get('online')
  @UseGuards(JwtAuthGuard)
  async getOnline() {
    return this.agentService.findOnline();
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  async findAll(@Request() req: RequestWithAgent) {
    return this.agentService.findAll(req.user.orgId);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.agentService.findById(id);
  }

  @Get(':id/state-log')
  @UseGuards(JwtAuthGuard)
  async getStateLog(@Param('id', ParseUUIDPipe) id: string) {
    return this.agentService.findStateLog(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  async create(@Body() dto: CreateAgentDto) {
    return this.agentService.createAgent(dto);
  }
}
