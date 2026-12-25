import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import type { Models } from '../../prisma/contract.d.js';
type Account = Scalars<Models.public_Account>;
type DaemonGrant = Scalars<Models.public_DaemonGrant>;
type OAuthClient = Scalars<Models.public_OAuthClient>;
type Organization = Scalars<Models.public_Organization>;
type Project = Scalars<Models.public_Project>;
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
  if (
    typeof error === 'object' &&
    error !== null &&
    'sqlState' in error &&
    error.sqlState === '23505'
  ) {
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
