import { Controller, Get } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';

export interface HealthResponse {
  status: 'ok';
}

/**
 * Liveness endpoint for container probes. It never touches MongoDB, so a
 * database outage does not make the orchestrator restart a working process.
 * Kept out of the OpenAPI contract: it is infrastructure, not product API.
 */
@ApiExcludeController()
@Controller('health')
export class HealthController {
  @Get()
  getHealth(): HealthResponse {
    return { status: 'ok' };
  }
}
