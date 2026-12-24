import { appendGrantProject, nextProjectId } from './identity.raw';
import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';

import type { db } from '../../prisma/db';
type MembershipRole = typeof db.nativeEnums.public.MembershipRole.Value;
import type { PostgresTransactionContext } from '@prisma/orm-postgres/runtime';
import type { Contract } from '../../prisma/contract.d.js';
import { PrismaService } from '../../infra/prisma.service';
import {
  mapConflict,
  toAccount,
  toGrant,
  toOAuthClient,
  toOrganization,
  toProject,
} from './identity.mapper';
import {
  IdentityConflictError,
  MIGRATED_ORG_ID,
  type AccountRecord,
  type DaemonGrantRecord,
  type IdentityRepo,
  type MembershipRecord,
  type OAuthClientRecord,
  type OrganizationRecord,
  type ProjectRecord,
} from '../identity.types';

@Injectable()
export class PrismaIdentityRepo implements IdentityRepo {
  constructor(private readonly db: PrismaService) {}

  async lockMemberProject(
    tx: PostgresTransactionContext<Contract>,
    accountId: string,
    projectId: string,
  ): Promise<boolean> {
    const rows = await tx.query(
      tx.raw.sql`
        SELECT p.project_id AS "projectId"
        FROM projects p
        JOIN memberships m ON m.org_id = p.org_id
        JOIN accounts a ON a.id = m.account_id
        WHERE p.project_id = ${projectId} AND a.id = ${accountId}
          AND a.must_change_password = false
        FOR SHARE OF p, m, a
      `
        .returnsRow({ projectId: 'pg/text@1' })
        .build(),
    );
    return rows.length === 1;
  }

  async countAccounts(): Promise<number> {
    return (await this.db.orm.public.Account.aggregate((a) => ({ total: a.count() }))).total;
  }

  async findAccountByEmail(email: string): Promise<AccountRecord | undefined> {
    const row = await this.db.orm.public.Account.where({ email }).first();
    return row === null ? undefined : toAccount(row);
  }

  async findAccountById(id: string): Promise<AccountRecord | undefined> {
    const row = await this.db.orm.public.Account.where({ id }).first();
    return row === null ? undefined : toAccount(row);
  }

  async addAccount(input: {
    email: string;
    passwordHash: string;
    mustChangePassword: boolean;
  }): Promise<AccountRecord> {
    try {
      return toAccount(
        await this.db.orm.public.Account.create({
          email: input.email,
          passwordHash: input.passwordHash,
          mustChangePassword: input.mustChangePassword,
        }),
      );
    } catch (error) {
      throw mapConflict(error, 'The account already exists');
    }
  }

  async bootstrapRoot(input: {
    email: string;
    passwordHash: string;
    mustChangePassword: boolean;
    orgName: string;
    orgSlug: string;
  }): Promise<{ account: AccountRecord; organization: OrganizationRecord }> {
    try {
      return await this.db.transaction(async (tx) => {
        const existing = await tx.orm.public.Account.aggregate((a) => ({ total: a.count() }));
        if (existing.total > 0) {
          throw new IdentityConflictError('The root admin was already seeded');
        }
        const account = await tx.orm.public.Account.create({
          email: input.email,
          passwordHash: input.passwordHash,
          mustChangePassword: input.mustChangePassword,
        });
        const organization = await tx.orm.public.Organization.create({
          name: input.orgName,
          slug: input.orgSlug,
        });
        await tx.orm.public.Membership.create({
          accountId: account.id,
          orgId: organization.id,
          role: 'owner',
        });
        await tx.orm.public.Project.where({ orgId: MIGRATED_ORG_ID }).updateAndCount({
          orgId: organization.id,
        });
        await tx.orm.public.DaemonGrant.upsert({
          create: { id: randomUUID(), name: 'default', projectIds: [] },
          update: {},
          conflictOn: ['name'],
        });
        return { account: toAccount(account), organization: toOrganization(organization) };
      });
    } catch (error) {
      throw mapConflict(error, 'The root admin or root Organization already exists');
    }
  }

  async setPassword(id: string, passwordHash: string): Promise<void> {
    {
      const required = await this.db.orm.public.Account.where({ id }).updateFirst({
        passwordHash,
        mustChangePassword: false,
      });
      if (required === null) throw new Error('Account not found');
    }
  }

  async findOrganizationBySlug(slug: string): Promise<OrganizationRecord | undefined> {
    const row = await this.db.orm.public.Organization.where({ slug }).first();
    return row === null ? undefined : toOrganization(row);
  }

  async addOrganization(input: { name: string; slug: string }): Promise<OrganizationRecord> {
    try {
      return toOrganization(await this.db.orm.public.Organization.create(input));
    } catch (error) {
      throw mapConflict(error, 'The Organization slug is already used');
    }
  }

  async createOrganizationForOwner(
    accountId: string,
    input: { name: string; slug: string },
    onlyIfNoMembership: boolean,
  ): Promise<OrganizationRecord> {
    try {
      return await this.db.transaction(async (tx) => {
        if (onlyIfNoMembership) {
          const count = await tx.orm.public.Membership.where({ accountId }).aggregate((m) => ({
            total: m.count(),
          }));
          if (count.total > 0) {
            throw new IdentityConflictError('The account already belongs to an Organization');
          }
        }
        const organization = await tx.orm.public.Organization.create(input);
        await tx.orm.public.Membership.create({
          accountId,
          orgId: organization.id,
          role: 'owner',
        });
        return toOrganization(organization);
      });
    } catch (error) {
      throw mapConflict(error, 'The Organization slug is already used');
    }
  }

  async addMembership(input: MembershipRecord): Promise<void> {
    try {
      await this.db.orm.public.Membership.create(input);
    } catch (error) {
      throw mapConflict(error, 'The Account already belongs to this Organization');
    }
  }

  async addMemberToOrg(accountId: string, orgId: string, role: MembershipRole): Promise<void> {
    try {
      await this.db.orm.public.Membership.create({ accountId, orgId, role });
    } catch (error) {
      throw mapConflict(error, 'The Account already belongs to this Organization');
    }
  }

  async hasMembership(accountId: string, orgId: string): Promise<boolean> {
    return (
      (await this.db.orm.public.Membership.where({ accountId, orgId })
        .select('accountId')
        .first()) !== null
    );
  }

  async listMemberships(accountId: string): Promise<MembershipRecord[]> {
    const rows = await this.db.orm.public.Membership.where({ accountId }).all();
    return rows.map((row) => ({
      accountId: row.accountId,
      orgId: row.orgId,
      role: row.role,
    }));
  }

  async listOrganizations(accountId: string): Promise<OrganizationRecord[]> {
    const rows = await this.db.orm.public.Organization.where((o) =>
      o.memberships.some({ accountId }),
    )
      .orderBy((o) => o.name.asc())
      .all();
    return rows.map(toOrganization);
  }

  async addProject(input: {
    projectId: string;
    orgId: string;
    name: string;
    slug: string;
  }): Promise<ProjectRecord> {
    try {
      return toProject(await this.db.orm.public.Project.create(input));
    } catch (error) {
      throw mapConflict(error, 'The Project slug is already used in this Organization');
    }
  }

  async createProjectWithGrant(
    input: { projectId: string; orgId: string; name: string; slug: string },
    grantName: string,
  ): Promise<ProjectRecord> {
    try {
      return await this.db.transaction(async (tx) => {
        const project = await tx.orm.public.Project.create(input);
        // array_append is atomic: concurrent grants cannot overwrite each other.
        await appendGrantProject(tx, grantName, input.projectId);
        return toProject(project);
      });
    } catch (error) {
      throw mapConflict(error, 'The Project slug is already used in this Organization');
    }
  }

  async findProject(projectId: string): Promise<ProjectRecord | undefined> {
    const row = await this.db.orm.public.Project.where({ projectId }).first();
    return row === null ? undefined : toProject(row);
  }

  async findProjectBySlug(orgId: string, slug: string): Promise<ProjectRecord | undefined> {
    const row = await this.db.orm.public.Project.where({ orgId, slug }).first();
    return row === null ? undefined : toProject(row);
  }

  async listProjects(orgId: string): Promise<ProjectRecord[]> {
    return (
      await this.db.orm.public.Project.where({ orgId })
        .orderBy((p) => p.projectId.asc())
        .all()
    ).map(toProject);
  }

  async adoptMigratedProjects(orgId: string): Promise<void> {
    await this.db.orm.public.Project.where({ orgId: MIGRATED_ORG_ID }).updateAndCount({ orgId });
  }

  async nextProjectId(): Promise<string> {
    return nextProjectId(this.db.client);
  }

  async addOAuthClient(input: OAuthClientRecord): Promise<void> {
    await this.db.orm.public.OAuthClient.create(input);
  }

  async findOAuthClient(clientId: string): Promise<OAuthClientRecord | undefined> {
    const row = await this.db.orm.public.OAuthClient.where({ clientId }).first();
    return row === null ? undefined : toOAuthClient(row);
  }

  async findGrant(name: string): Promise<DaemonGrantRecord | undefined> {
    const row = await this.db.orm.public.DaemonGrant.where({ name }).first();
    return row === null ? undefined : toGrant(row);
  }

  async addGrant(input: DaemonGrantRecord): Promise<void> {
    await this.db.orm.public.DaemonGrant.create(input);
  }
}
