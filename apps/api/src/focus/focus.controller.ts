import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  activeFocusSchema,
  finishFocusSchema,
  focusReportQuerySchema,
  focusReportSchema,
  focusSessionSchema,
  startFocusSchema,
  type ActiveFocus,
  type FinishFocusInput,
  type FocusReport,
  type FocusSession,
  type StartFocusInput,
} from '@routinely/shared';
import type { z } from 'zod';
import { IdPipe } from '../common/id.pipe';
import { ApiIdParam, ApiZodBody, ApiZodResponse } from '../common/swagger';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { FocusService } from './focus.service';

@ApiTags('focus')
@Controller('focus')
export class FocusController {
  constructor(private readonly service: FocusService) {}

  @Get('active')
  @ApiOperation({ summary: 'O cronômetro em andamento (ou null)' })
  @ApiZodResponse(activeFocusSchema)
  active(): Promise<ActiveFocus> {
    return this.service.active();
  }

  @Post('sessions')
  @ApiOperation({ summary: 'Inicia um ciclo de foco ou uma pausa; encerra o que estiver rodando' })
  @ApiZodBody(startFocusSchema)
  @ApiZodResponse(focusSessionSchema, 201)
  start(
    @Body(new ZodValidationPipe(startFocusSchema)) body: StartFocusInput,
  ): Promise<FocusSession> {
    return this.service.start(body);
  }

  @Patch('sessions/:id')
  @ApiOperation({ summary: 'Encerra o cronômetro (concluído ou interrompido)' })
  @ApiIdParam()
  @ApiZodBody(finishFocusSchema)
  @ApiZodResponse(focusSessionSchema)
  finish(
    @Param('id', IdPipe) id: string,
    @Body(new ZodValidationPipe(finishFocusSchema)) body: FinishFocusInput,
  ): Promise<FocusSession> {
    return this.service.finish(id, body);
  }

  @Get('report')
  @ApiOperation({ summary: 'Tempo de foco por dia e por tarefa (padrão: hoje)' })
  @ApiZodResponse(focusReportSchema)
  report(
    @Query(new ZodValidationPipe(focusReportQuerySchema))
    query: z.infer<typeof focusReportQuerySchema>,
  ): Promise<FocusReport> {
    return this.service.report(query);
  }
}
