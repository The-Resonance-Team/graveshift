import { Injectable } from '@nestjs/common';
import { HttpResponseError, InjectHttpClient, type HttpClient } from '@nestjs/http-client';
import { CounterSnapshotSchema, LogLinesSchema, ServiceViewsSchema } from '@graveshift/core';
import { RecordedHauntingSchema } from '@graveshift/core/recorded';
import { SharedPolicyContextSchema } from '@graveshift/core/policy-context';
import { z } from 'zod';

import { DaemonUnavailableError } from '../../mcp/mcp.errors';

interface Parser<Value> {
  parse(value: unknown): Value;
}

@Injectable()
export class DaemonReadClient {
  constructor(@InjectHttpClient('daemon-read') private readonly http: HttpClient) {}

  private async read<Value>(
    projectId: string,
    action: string,
    fields: object,
    parser: Parser<Value>,
  ): Promise<Value> {
    try {
      const { data } = await this.http.post<unknown>(`/internal/read/${action}`, {
        json: { projectId, ...fields },
      });
      return parser.parse(data);
    } catch (error) {
      if (error instanceof HttpResponseError && (error.status === 401 || error.status === 403)) {
        throw new DaemonUnavailableError(error, 'daemon_auth');
      }
      throw new DaemonUnavailableError(error);
    }
  }

  listServices(projectId: string) {
    return this.read(projectId, 'services', {}, ServiceViewsSchema);
  }

  listIncidents(projectId: string) {
    return this.read(projectId, 'incidents', {}, z.array(RecordedHauntingSchema));
  }

  async getIncident(projectId: string, id: string) {
    const view = await this.read(projectId, 'incident', { id }, RecordedHauntingSchema.nullable());
    return view ?? undefined;
  }

  tailLogs(projectId: string, service: string, lines: number) {
    return this.read(projectId, 'logs', { service, lines }, LogLinesSchema);
  }

  queryMetric(projectId: string, promql: string) {
    return this.read(projectId, 'metric', { promql }, z.number().nullable());
  }

  getCounters(projectId: string, incidentId: string) {
    return this.read(projectId, 'counters', { incidentId }, CounterSnapshotSchema);
  }

  policyContext(projectId: string, incidentId: string) {
    return this.read(projectId, 'context', { incidentId }, SharedPolicyContextSchema);
  }
}
