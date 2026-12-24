import { db } from './db';

export const WorkItemStatus = db.nativeEnums.public.WorkItemStatus.members;
export type WorkItemStatus = (typeof db.nativeEnums.public.WorkItemStatus.names)[number];

export const WorkItemPriority = db.nativeEnums.public.WorkItemPriority.members;
export type WorkItemPriority = (typeof db.nativeEnums.public.WorkItemPriority.names)[number];

export const WorkItemSeverity = db.nativeEnums.public.WorkItemSeverity.members;
export type WorkItemSeverity = (typeof db.nativeEnums.public.WorkItemSeverity.names)[number];

export const CredentialKind = db.nativeEnums.public.CredentialKind.members;
export type CredentialKind = (typeof db.nativeEnums.public.CredentialKind.names)[number];

export const FixAttemptTrigger = db.nativeEnums.public.FixAttemptTrigger.members;
export type FixAttemptTrigger = (typeof db.nativeEnums.public.FixAttemptTrigger.names)[number];

export const FixAttemptState = db.nativeEnums.public.FixAttemptState.members;
export type FixAttemptState = (typeof db.nativeEnums.public.FixAttemptState.names)[number];

export const MembershipRole = db.nativeEnums.public.MembershipRole.members;
export type MembershipRole = (typeof db.nativeEnums.public.MembershipRole.names)[number];
