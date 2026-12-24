import type { Scalars } from '@prisma/orm-postgres/components/runtime';

import type { Models } from './contract.d.js';

export type Account = Scalars<Models.public_Account>;
export type ActionClaim = Scalars<Models.public_ActionClaim>;
export type AuditEntry = Scalars<Models.public_AuditEntry>;
export type Credential = Scalars<Models.public_Credential>;
export type DaemonGrant = Scalars<Models.public_DaemonGrant>;
export type Deploy = Scalars<Models.public_Deploy>;
export type FixAttempt = Scalars<Models.public_FixAttempt>;
export type GithubAuthState = Scalars<Models.public_GithubAuthState>;
export type GithubIssueLink = Scalars<Models.public_GithubIssueLink>;
export type GithubRepository = Scalars<Models.public_GithubRepository>;
export type GithubServiceLink = Scalars<Models.public_GithubServiceLink>;
export type GithubWebhookDelivery = Scalars<Models.public_GithubWebhookDelivery>;
export type Haunting = Scalars<Models.public_Haunting>;
export type Membership = Scalars<Models.public_Membership>;
export type OAuthClient = Scalars<Models.public_OAuthClient>;
export type Organization = Scalars<Models.public_Organization>;
export type Project = Scalars<Models.public_Project>;
export type WorkCommand = Scalars<Models.public_WorkCommand>;
export type WorkItem = Scalars<Models.public_WorkItem>;
