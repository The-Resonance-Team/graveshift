import { Inject, Injectable } from '@nestjs/common';
import type { AuditDraft, AuditEntry, CounterSnapshot, ServiceView } from '@graveshift/core';
import type { RecordedHaunting } from '@graveshift/core/recorded';
import type { SharedPolicyContext } from '@graveshift/core/policy-context';

import type { VerifyResult } from '../audit/audit.types';
import { AUDIT_READER, type AuditReader, AUDIT_SINK, type AuditSink } from '../audit/audit.sink';
import { DaemonReadClient } from '../api/daemon/read.client';
import { McpProjectContext } from './mcp-project-context';
import type { AuditAcknowledgement, McpAuditWriter } from './mcp.types';

/**
 * The one named adapter from the API to daemon reads. It POSTs a command to
 * `/internal/read/<action>` with the authenticated Project, over the ADR 0020
 * private hop. The API-owned audit chain is read by `AuditReader`, not here.
 */
@Injectable()
export class HttpMcpBackend implements McpAuditWriter {
  constructor(
    private readonly daemon: DaemonReadClient,
    @Inject(AUDIT_SINK) private readonly audit: AuditSink,
    private readonly projectContext: McpProjectContext,
    @Inject(AUDIT_READER) private readonly auditReader: AuditReader,
  ) {}

  async listServices(): Promise<ServiceView[]> {
    return this.daemon.listServices(this.projectContext.require());
  }

  async listIncidents(): Promise<RecordedHaunting[]> {
    return this.daemon.listIncidents(this.projectContext.require());
  }

  async getIncident(id: string): Promise<RecordedHaunting | undefined> {
    return this.daemon.getIncident(this.projectContext.require(), id);
  }

  listAudit(opts: { afterSeq: number; limit: number }): Promise<AuditEntry[]> {
    const projectId = this.projectContext.require();
    return this.auditReader.list(projectId, opts);
  }

  verifyChain(): Promise<VerifyResult> {
    const projectId = this.projectContext.require();
    return this.auditReader.verifyChain(projectId);
  }

  async tailLogs(service: string, lines: number): Promise<string[]> {
    return this.daemon.tailLogs(this.projectContext.require(), service, lines);
  }

  async queryMetric(promql: string): Promise<number | null> {
    return this.daemon.queryMetric(this.projectContext.require(), promql);
  }

  async getCounters(incidentId: string): Promise<CounterSnapshot> {
    return this.daemon.getCounters(this.projectContext.require(), incidentId);
  }

  /** Complete facts derived from the same durable state the tools read. */
  async policyContext(incidentId: string): Promise<SharedPolicyContext> {
    return this.daemon.policyContext(this.projectContext.require(), incidentId);
  }

  /** The real adapter enforces the Project guard that the stdio writer only stubs. */
  requireProject(): void {
    this.projectContext.require();
  }

  /**
   * ADR 0022: report an acknowledgement only after the append to the authenticated Project's
   * chain succeeds. stdio binds no Project, so that path returns an explicit refusal and the
   * tool withholds its result; a key returned without an append is never an acknowledgement.
   */
  async auditDecision(draft: AuditDraft): Promise<AuditAcknowledgement> {
    const projectId = this.projectContext.projectId;
    if (projectId === undefined) return { acknowledged: false, reason: 'no_project' };
    await this.audit.append(projectId, draft);
    return { acknowledged: true, key: draft.key };
  }
}
