import { isUniqueViolation } from '../../prisma/errors';
import type { Account, DaemonGrant, OAuthClient, Organization, Project } from '../../prisma/models';
import {
  IdentityConflictError,
  type AccountRecord,
  type DaemonGrantRecord,
  type OAuthClientRecord,
  type OrganizationRecord,
  type ProjectRecord,
} from '../identity.types';

export function mapConflict(error: unknown, message: string): unknown {
  if (error instanceof IdentityConflictError) return error;
  if (isUniqueViolation(error)) {
    return new IdentityConflictError(message);
  }
  return error;
}

export function toAccount(row: Account): AccountRecord {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.passwordHash,
    mustChangePassword: row.mustChangePassword,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toOrganization(row: Organization): OrganizationRecord {
  return { id: row.id, name: row.name, slug: row.slug, createdAt: row.createdAt.toISOString() };
}

export function toProject(row: Project): ProjectRecord {
  return {
    projectId: row.projectId,
    orgId: row.orgId,
    name: row.name,
    slug: row.slug,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toOAuthClient(row: OAuthClient): OAuthClientRecord {
  return {
    clientId: row.clientId,
    secretHash: row.secretHash,
    orgId: row.orgId,
    projectId: row.projectId,
    scopes: (row.scopes ?? []) as string[],
  };
}

export function toGrant(row: DaemonGrant): DaemonGrantRecord {
  return {
    id: row.id,
    name: row.name,
    projectIds: (row.projectIds ?? []) as string[],
  };
}
