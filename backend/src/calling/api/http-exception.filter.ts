import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { EntityNotFoundError, QueryFailedError } from 'typeorm';

interface ErrorResponse {
  statusCode: number;
  message: string;
  timestamp: string;
  path: string;
  callId?: string | string[];
}

@Injectable()
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const res = exception.getResponse();
      message =
        typeof res === 'string'
          ? res
          : (res as Record<string, unknown>).message?.toString() ?? exception.message;
    } else if (exception instanceof EntityNotFoundError) {
      statusCode = HttpStatus.NOT_FOUND;
      message = exception.message || 'Resource not found';
    } else if (exception instanceof QueryFailedError) {
      // TypeORM validation / constraint errors → 422
      statusCode = HttpStatus.UNPROCESSABLE_ENTITY;
      message = 'Database constraint violation';
      this.logger.error(`QueryFailedError: ${exception.message}`);
    } else if (exception instanceof Error) {
      // Generic validation error class names
      if (exception.constructor.name === 'ValidationError') {
        statusCode = HttpStatus.UNPROCESSABLE_ENTITY;
        message = exception.message;
      } else {
        message = exception.message || 'Internal server error';
        this.logger.error(
          `Unhandled exception [${exception.constructor.name}]: ${exception.message}`,
          exception.stack,
        );
      }
    } else {
      this.logger.error(`Unknown exception type: ${String(exception)}`);
    }

    const path = request.url;
    const callId = request.params?.id;

    const body: ErrorResponse = {
      statusCode,
      message,
      timestamp: new Date().toISOString(),
      path,
      ...(callId ? { callId } : {}),
    };

    if (statusCode >= 500) {
      this.logger.error(
        `[${statusCode}] ${request.method} ${path} — ${message}`,
      );
    }

    response.status(statusCode).json(body);
  }
}
