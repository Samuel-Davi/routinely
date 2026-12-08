import { Injectable } from '@nestjs/common';
import type { FocusKind, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const sessionInclude = {
  task: { select: { title: true, estimatedMinutes: true } },
} satisfies Prisma.FocusSessionInclude;

export type FocusSessionRow = Prisma.FocusSessionGetPayload<{ include: typeof sessionInclude }>;

@Injectable()
export class FocusRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Sessions still running (normally at most one). */
  findRunning(userId: string): Promise<FocusSessionRow[]> {
    return this.prisma.focusSession.findMany({
      where: { userId, endedAt: null },
      include: sessionInclude,
      orderBy: { startedAt: 'desc' },
    });
  }

  findById(userId: string, id: string): Promise<FocusSessionRow | null> {
    return this.prisma.focusSession.findFirst({ where: { id, userId }, include: sessionInclude });
  }

  startedBetween(userId: string, from: Date, to: Date): Promise<FocusSessionRow[]> {
    return this.prisma.focusSession.findMany({
      where: { userId, startedAt: { gte: from, lt: to } },
      include: sessionInclude,
      orderBy: { startedAt: 'asc' },
    });
  }

  create(
    userId: string,
    data: { kind: FocusKind; taskId: string | null; plannedMinutes: number; startedAt: Date },
  ): Promise<FocusSessionRow> {
    return this.prisma.focusSession.create({ data: { ...data, userId }, include: sessionInclude });
  }

  /** Ends a running session; a session that already ended is left as it was. */
  async finish(id: string, endedAt: Date, interrupted: boolean): Promise<void> {
    await this.prisma.focusSession.updateMany({
      where: { id, endedAt: null },
      data: { endedAt, interrupted },
    });
  }

  async taskExists(userId: string, taskId: string): Promise<boolean> {
    return (await this.prisma.task.count({ where: { id: taskId, userId } })) > 0;
  }
}
