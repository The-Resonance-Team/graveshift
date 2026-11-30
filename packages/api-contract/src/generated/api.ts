export interface paths {
    "/healthz": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["HealthController_getHealth"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/rules/validate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["RulesController_validate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/config/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ConfigController_exportConfig"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/register": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountController_register"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountController_login"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/account/profile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AccountController_profile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/account/change-password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountController_changePassword"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/onboarding/org": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountController_onboarding"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/organizations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["OrganizationsController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/organizations/{orgId}/projects": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["OrganizationsController_projects"];
        put?: never;
        post: operations["OrganizationsController_createProject"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/organizations/{orgId}/members": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["OrganizationsController_addMember"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/organizations/{orgId}/oauth-clients": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["OrganizationsController_createOAuthClient"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/organizations/{orgId}/projects/{projectId}/deployments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DeploysController_list"];
        put?: never;
        post: operations["DeploysController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/credentials": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CredentialsController_list"];
        put?: never;
        post: operations["CredentialsController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/credentials/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["CredentialsController_revoke"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["EventsController_ingest"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/oauth/token": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["OAuthController_token"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/{projectId}/envelope": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SentryEventsController_ingest"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/work-items": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["WorkItemsController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/work-items/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["WorkItemsController_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/work-items/{id}/routing": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["WorkItemsController_routing"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/work-items/{id}/triage": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["WorkItemsController_triage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/work-items/{id}/fix-now": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["WorkItemsController_fixNow"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/work-items/{id}/answer": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["WorkItemsController_answer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        RuleMatchDto: {
            severities?: ("info" | "warning" | "critical")[];
            services?: string[];
            types?: string[];
            projectId?: string;
        };
        RuleDto: {
            id: string;
            enabled: boolean;
            priority: number;
            match: components["schemas"]["RuleMatchDto"];
            /** @enum {string} */
            action: "detect" | "suppress" | "escalate" | "telemetry";
        };
        ValidateRulesDto: {
            systemRules: components["schemas"]["RuleDto"][];
            clientRules: components["schemas"]["RuleDto"][];
            confirmOverrides?: boolean;
        };
        RegisterDto: {
            /** Format: email */
            email: string;
            password: string;
        };
        LoginDto: {
            /** Format: email */
            email: string;
            password: string;
        };
        ChangePasswordDto: {
            currentPassword: string;
            newPassword: string;
        };
        OnboardingDto: {
            name: string;
            slug: string;
        };
        CreateOrganizationDto: {
            name: string;
            slug: string;
        };
        CreateProjectDto: {
            name: string;
            slug: string;
        };
        AddMemberDto: {
            /** Format: email */
            email: string;
        };
        CreateOAuthClientDto: {
            projectId: string;
            scopes: ("org:read" | "project:read" | "project:write" | "event:read" | "org:ci" | "incidents:read" | "diagnoses:read" | "audit:read" | "logs:read" | "metrics:read" | "fix:propose" | "events:publish")[];
        };
        CreateDeployDto: {
            /**
             * @description The 40-hex deployed commit SHA.
             * @example aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
             */
            deploymentId: string;
            /**
             * @description The commit or tag title.
             * @example fix: restart policy
             */
            title: string;
            /**
             * @description The Environment name on the Deployment.
             * @example production
             */
            environment: string;
            /**
             * Format: date-time
             * @example 2026-11-22T07:00:00.000Z
             */
            dateStarted: string;
            /**
             * Format: date-time
             * @example 2026-11-22T07:05:00.000Z
             */
            dateFinished?: string | null;
            /** @example https://ci.example.test/runs/42 */
            url?: string;
        };
        CreateCredentialDto: {
            /** @enum {string} */
            kind: "mcp" | "plugin";
            /** @description A display name chosen by the client. */
            name: string;
            scopes: ("incidents:read" | "diagnoses:read" | "audit:read" | "logs:read" | "metrics:read" | "fix:propose" | "events:publish")[];
            /** @description Optional Grave or service binding. Plugin keys only. */
            service?: string;
            /** @description Lifetime in seconds. The config default applies when absent. */
            ttlSeconds?: number;
        };
        PublishEventDto: {
            id: string;
            /** @description The project that owns the event. */
            projectId: string;
            source: string;
            /** @description The Grave named by this event. */
            service: string;
            type: string;
            /** @enum {string} */
            severity: "info" | "warning" | "critical";
            /** Format: date-time */
            observedAt: string;
            traceId: string;
            fingerprint: string;
            /** @description The deployed commit SHA, resolved by the server. */
            deploymentId?: string;
            /** @description The Environment name on the Deployment. */
            environment?: string;
            payload: {
                [key: string]: unknown;
            };
        };
        OAuthTokenDto: {
            /** @enum {string} */
            grant_type: "client_credentials";
            client_id: string;
            client_secret: string;
        };
        TriageRequestDto: {
            assignee: "needs_human" | `needs_agent_${string}`;
        };
        FixNowRequestDto: {
            note?: string;
        };
        AnswerRequestDto: {
            attemptId: string;
            questionId: string;
            params: {
                [key: string]: string;
            };
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    HealthController_getHealth: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The API is ready. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        status: "ok";
                    };
                };
            };
        };
    };
    RulesController_validate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ValidateRulesDto"];
            };
        };
        responses: {
            /** @description The rule set is accepted. No rule is stored. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        accepted: true;
                        overrideIds: string[];
                        warning: string;
                    };
                };
            };
            /** @description The rule overrides are not confirmed. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        overrideIds: string[];
                        warning: string;
                    };
                };
            };
            /** @description The request body is not valid. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ConfigController_exportConfig: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The whole validated config from boot: boot, agents, policy and fix. apiKeyEnv, appIdEnv and privateKeyEnv stay variable names, and no environment value is resolved. Writes exactly one config.exported audit entry. Requires config:export. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        boot: {
                            host: string;
                            port: number;
                        };
                        agents: {
                            system: {
                                name: string;
                                slug: string;
                                role: string;
                                description: string;
                                prompt: string;
                                params: {
                                    [key: string]: string;
                                }[];
                                /** @enum {string} */
                                provider: "@ai-sdk/alibaba" | "@ai-sdk/amazon-bedrock" | "@ai-sdk/anthropic" | "@ai-sdk/anthropic-aws" | "@ai-sdk/assemblyai" | "@ai-sdk/azure" | "@ai-sdk/baseten" | "@ai-sdk/black-forest-labs" | "@ai-sdk/bytedance" | "@ai-sdk/cartesia" | "@ai-sdk/cerebras" | "@ai-sdk/cohere" | "@ai-sdk/deepgram" | "@ai-sdk/deepinfra" | "@ai-sdk/deepseek" | "@ai-sdk/elevenlabs" | "@ai-sdk/fal" | "@ai-sdk/fish-audio" | "@ai-sdk/fireworks" | "@ai-sdk/gateway" | "@ai-sdk/gladia" | "@ai-sdk/gmicloud" | "@ai-sdk/google" | "@ai-sdk/google-vertex" | "@ai-sdk/groq" | "@ai-sdk/heygen" | "@ai-sdk/huggingface" | "@ai-sdk/hume" | "@ai-sdk/klingai" | "@ai-sdk/liquid" | "@ai-sdk/luma" | "@ai-sdk/minimax" | "@ai-sdk/mistral" | "@ai-sdk/moonshotai" | "@ai-sdk/open-responses" | "@ai-sdk/openai" | "@ai-sdk/openai-compatible" | "@ai-sdk/parallel" | "@ai-sdk/perplexity" | "@ai-sdk/prodia" | "@ai-sdk/quiverai" | "@ai-sdk/replicate" | "@ai-sdk/revai" | "@ai-sdk/scaledown" | "@ai-sdk/tencent" | "@ai-sdk/togetherai" | "@ai-sdk/topaz" | "@ai-sdk/typesafe-ai" | "@ai-sdk/voyage" | "@ai-sdk/xai" | "@ai-sdk/zai";
                                model: string;
                                /** Format: uri */
                                baseUrl: string;
                                /** @description Name of the environment variable that holds the key; never a key value */
                                apiKeyEnv: string;
                                allowedTools: string[];
                                dailyBudgetUsd: number;
                                /** @default false */
                                autoFix: boolean;
                                escalateTo?: string;
                            }[];
                            /** @default [] */
                            client: {
                                name: string;
                                slug: string;
                                role: string;
                                description: string;
                                prompt: string;
                                params: {
                                    [key: string]: string;
                                }[];
                                /** @enum {string} */
                                provider: "@ai-sdk/alibaba" | "@ai-sdk/amazon-bedrock" | "@ai-sdk/anthropic" | "@ai-sdk/anthropic-aws" | "@ai-sdk/assemblyai" | "@ai-sdk/azure" | "@ai-sdk/baseten" | "@ai-sdk/black-forest-labs" | "@ai-sdk/bytedance" | "@ai-sdk/cartesia" | "@ai-sdk/cerebras" | "@ai-sdk/cohere" | "@ai-sdk/deepgram" | "@ai-sdk/deepinfra" | "@ai-sdk/deepseek" | "@ai-sdk/elevenlabs" | "@ai-sdk/fal" | "@ai-sdk/fish-audio" | "@ai-sdk/fireworks" | "@ai-sdk/gateway" | "@ai-sdk/gladia" | "@ai-sdk/gmicloud" | "@ai-sdk/google" | "@ai-sdk/google-vertex" | "@ai-sdk/groq" | "@ai-sdk/heygen" | "@ai-sdk/huggingface" | "@ai-sdk/hume" | "@ai-sdk/klingai" | "@ai-sdk/liquid" | "@ai-sdk/luma" | "@ai-sdk/minimax" | "@ai-sdk/mistral" | "@ai-sdk/moonshotai" | "@ai-sdk/open-responses" | "@ai-sdk/openai" | "@ai-sdk/openai-compatible" | "@ai-sdk/parallel" | "@ai-sdk/perplexity" | "@ai-sdk/prodia" | "@ai-sdk/quiverai" | "@ai-sdk/replicate" | "@ai-sdk/revai" | "@ai-sdk/scaledown" | "@ai-sdk/tencent" | "@ai-sdk/togetherai" | "@ai-sdk/topaz" | "@ai-sdk/typesafe-ai" | "@ai-sdk/voyage" | "@ai-sdk/xai" | "@ai-sdk/zai";
                                model: string;
                                /** Format: uri */
                                baseUrl: string;
                                /** @description Name of the environment variable that holds the key; never a key value */
                                apiKeyEnv: string;
                                allowedTools: string[];
                                dailyBudgetUsd: number;
                                /** @default false */
                                autoFix: boolean;
                                escalateTo?: string;
                            }[];
                        };
                        policy: {
                            /** @enum {number} */
                            version: 1;
                            /** @enum {string} */
                            mode: "dry-run" | "propose" | "act";
                            approvers: {
                                discordUserIds: string[];
                                discordRoleIds: string[];
                            };
                            limits: {
                                maxOpenPrsPerHour: number;
                                maxActionsPerServicePer10Min: number;
                                maxDiagnosisLoops: number;
                                llmDailyBudgetUsd: number;
                            };
                            llm: {
                                minConfidenceForPr: number;
                                minConfidenceForAction: number;
                            };
                            github: {
                                repos: {
                                    repo: string;
                                    services: string[];
                                    baseBranch: string;
                                    branchPrefix: string;
                                    /** @enum {boolean} */
                                    draft: true;
                                    allowedPaths: string[];
                                    forbiddenPaths: string[];
                                    maxFilesChanged: number;
                                    maxLinesChanged: number;
                                }[];
                            };
                            rules: {
                                id: string;
                                action: string | string[];
                                when?: {
                                    category?: string[];
                                    services?: string[];
                                    signals?: string[];
                                };
                                params?: {
                                    replicas?: {
                                        min: number;
                                        max: number;
                                    };
                                };
                                /** @enum {string} */
                                effect: "allow" | "require_approval" | "deny";
                            }[];
                            /** @enum {string} */
                            default: "deny";
                        };
                        fix: {
                            enabled: boolean;
                            agent: string;
                            promptTemplate: string;
                            gateway: {
                                globalDailyBudgetUsd: number;
                                maxRetries: number;
                                timeoutMs: number;
                                priceTableUsdPer1M: {
                                    [key: string]: {
                                        in: number;
                                        out: number;
                                    };
                                };
                            };
                            github: {
                                appIdEnv: string;
                                privateKeyEnv: string;
                                installations: {
                                    [key: string]: number;
                                };
                            };
                        };
                    };
                };
            };
            /** @description No valid bearer credential was presented. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The token does not hold config:export. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The client exceeded the rate limit. */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountController_register: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RegisterDto"];
            };
        };
        responses: {
            /** @description A registered Account with no Organization. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        email: string;
                        mustChangePassword: boolean;
                        organizations: {
                            orgId: string;
                            /** @enum {string} */
                            role: "owner" | "member";
                        }[];
                    };
                };
            };
        };
    };
    AccountController_login: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LoginDto"];
            };
        };
        responses: {
            /** @description An Account session token. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        access_token: string;
                    };
                };
            };
            /** @description The email or password is not valid. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountController_profile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The caller Account profile. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        email: string;
                        mustChangePassword: boolean;
                        organizations: {
                            orgId: string;
                            /** @enum {string} */
                            role: "owner" | "member";
                        }[];
                    };
                };
            };
        };
    };
    AccountController_changePassword: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChangePasswordDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountController_onboarding: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OnboardingDto"];
            };
        };
        responses: {
            /** @description The new Organization and owner Membership. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        email: string;
                        mustChangePassword: boolean;
                        organizations: {
                            orgId: string;
                            /** @enum {string} */
                            role: "owner" | "member";
                        }[];
                    };
                };
            };
        };
    };
    OrganizationsController_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateOrganizationDto"];
            };
        };
        responses: {
            /** @description A new Organization owned by the caller. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        name: string;
                        slug: string;
                        /** Format: date-time */
                        createdAt: string;
                    };
                };
            };
        };
    };
    OrganizationsController_projects: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                orgId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The Projects in one Organization. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        projectId: string;
                        orgId: string;
                        name: string;
                        slug: string;
                        /** Format: date-time */
                        createdAt: string;
                    }[];
                };
            };
        };
    };
    OrganizationsController_createProject: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                orgId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateProjectDto"];
            };
        };
        responses: {
            /** @description A new Project with an assigned numeric id. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        projectId: string;
                        orgId: string;
                        name: string;
                        slug: string;
                        /** Format: date-time */
                        createdAt: string;
                    };
                };
            };
        };
    };
    OrganizationsController_addMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                orgId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AddMemberDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    OrganizationsController_createOAuthClient: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                orgId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateOAuthClientDto"];
            };
        };
        responses: {
            /** @description A new OAuth client bound to one Project. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        clientId: string;
                        clientSecret: string;
                        projectId: string;
                    };
                };
            };
        };
    };
    DeploysController_list: {
        parameters: {
            query?: {
                /** @description The deployed commit SHA. */
                deploymentId?: string;
                /** @description The Environment name on the Deployment. */
                environment?: string;
            };
            header?: never;
            path: {
                orgId: string;
                projectId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The Deployments of the route Project in the caller Organization. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        projectId: string;
                        deploymentId: string;
                        environment: string;
                        title: string;
                        /** Format: date-time */
                        dateStarted: string;
                        /** Format: date-time */
                        dateFinished: string | null;
                        url: string | null;
                        /** Format: date-time */
                        closedAt: string | null;
                        /** Format: date-time */
                        createdAt: string;
                    }[];
                };
            };
            /** @description No valid bearer client token was presented. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The Organization, Project or scope is not allowed. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The client exceeded the rate limit. */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DeploysController_create: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                orgId: string;
                projectId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateDeployDto"];
            };
        };
        responses: {
            /** @description An appended immutable Deployment. A redeploy returns the existing row. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        projectId: string;
                        deploymentId: string;
                        environment: string;
                        title: string;
                        /** Format: date-time */
                        dateStarted: string;
                        /** Format: date-time */
                        dateFinished: string | null;
                        url: string | null;
                        /** Format: date-time */
                        closedAt: string | null;
                        /** Format: date-time */
                        createdAt: string;
                    };
                };
            };
            /** @description No valid bearer client token was presented. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The Organization, Project or scope is not allowed. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The client exceeded the rate limit. */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CredentialsController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Metadata only. No value or hash is returned. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            /** @enum {string} */
                            kind: "mcp" | "plugin";
                            name: string;
                            scopes: string[];
                            service: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            expiresAt: string | null;
                            /** Format: date-time */
                            revokedAt: string | null;
                        }[];
                    };
                };
            };
        };
    };
    CredentialsController_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateCredentialDto"];
            };
        };
        responses: {
            /** @description The credential value is shown once. Store it now. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        /** @enum {string} */
                        kind: "mcp" | "plugin";
                        name: string;
                        scopes: string[];
                        service: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        expiresAt: string | null;
                        /** Format: date-time */
                        revokedAt: string | null;
                        prefix: string;
                        value: string;
                    };
                };
            };
            /** @description The client access token is not valid. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CredentialsController_revoke: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The credential id from the create response. */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The credential is revoked. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The client does not own this credential. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    EventsController_ingest: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PublishEventDto"];
            };
        };
        responses: {
            /** @description The envelope is accepted for publish. */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        accepted: true;
                        id: string;
                    };
                };
            };
            /** @description The plugin API key is not valid. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The scope, project or service binding failed. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The envelope exceeds the size limit. */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The envelope is malformed. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The key reached its request rate limit. */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    OAuthController_token: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OAuthTokenDto"];
            };
        };
        responses: {
            /** @description A short-lived client-credentials token. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        access_token: string;
                        /** @enum {string} */
                        token_type: "Bearer";
                        expires_in: number;
                    };
                };
            };
            /** @description The client id or secret is not valid. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The client reached its request rate limit. */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    SentryEventsController_ingest: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The numeric project id in the Sentry DSN. */
                projectId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/x-sentry-envelope": string;
            };
        };
        responses: {
            /** @description The Sentry event is accepted. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
            /** @description The key, project, scope or binding is invalid. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The envelope or event item exceeds one MiB. */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The Sentry envelope or event is malformed. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The Sentry key reached its request rate limit. */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    WorkItemsController_list: {
        parameters: {
            query?: {
                /** @description Decimal digits only. */
                offset?: number;
                /** @description Decimal digits only. */
                limit?: number;
                status?: "todo" | "in_progress" | "in_review" | "done";
                priority?: "low" | "medium" | "high" | "critical";
                severity?: "info" | "warning" | "critical";
                assignee?: string;
                service?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Work items ordered by fix priority, title, and ID. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            title: string;
                            description: string;
                            successCriteria: string[];
                            subtasks: {
                                items: {
                                    id: string;
                                    title: string;
                                    done: boolean;
                                }[];
                                completed: number;
                            };
                            /** @enum {string} */
                            status: "todo" | "in_progress" | "in_review" | "done";
                            /** @enum {string} */
                            priority: "low" | "medium" | "high" | "critical";
                            assignee: "needs_human" | `needs_agent_${string}`;
                            reporter: string;
                            /** Format: date */
                            startDate: string | null;
                            /** Format: date */
                            dueDate: string | null;
                            sprint: string | null;
                            parent: string | null;
                            labels: string[];
                            team: string;
                            watchers: string[];
                            /** @enum {string} */
                            severity: "info" | "warning" | "critical";
                            service: string;
                            diagnosisRef: string;
                            fixPriority: number;
                            draftPr: {
                                repo: string;
                                number: number;
                                url: string;
                                branch: string;
                                headSha: string;
                            } | null;
                        }[];
                        total: number;
                        offset: number;
                        limit: number;
                    };
                };
            };
            /** @description A management access token is required. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    WorkItemsController_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description One Work item. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        title: string;
                        description: string;
                        successCriteria: string[];
                        subtasks: {
                            items: {
                                id: string;
                                title: string;
                                done: boolean;
                            }[];
                            completed: number;
                        };
                        /** @enum {string} */
                        status: "todo" | "in_progress" | "in_review" | "done";
                        /** @enum {string} */
                        priority: "low" | "medium" | "high" | "critical";
                        assignee: "needs_human" | `needs_agent_${string}`;
                        reporter: string;
                        /** Format: date */
                        startDate: string | null;
                        /** Format: date */
                        dueDate: string | null;
                        sprint: string | null;
                        parent: string | null;
                        labels: string[];
                        team: string;
                        watchers: string[];
                        /** @enum {string} */
                        severity: "info" | "warning" | "critical";
                        service: string;
                        diagnosisRef: string;
                        fixPriority: number;
                        draftPr: {
                            repo: string;
                            number: number;
                            url: string;
                            branch: string;
                            headSha: string;
                        } | null;
                    };
                };
            };
            /** @description A management access token is required. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The Work item does not exist in this project. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    WorkItemsController_routing: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Safe active Fix attempt summary. Recover a saved question after a lost response or restart. No request text or Agent params are returned. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        routing: {
                            attemptId: string;
                            questionId: string | null;
                            question: string | null;
                            missing: string[];
                            agent: string;
                            /** @enum {string} */
                            trigger: "auto_fix" | "fix_now";
                            /** @enum {string} */
                            state: "claimed" | "awaiting_answer" | "running" | "publishing" | "completed" | "failed" | "needs_human" | "uncertain";
                        } | null;
                    };
                };
            };
            /** @description A management access token is required. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The Work item does not exist in this project. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    WorkItemsController_triage: {
        parameters: {
            query?: never;
            header?: {
                /** @description Reuse this ID to replay the recorded result after a connection failure. */
                "Idempotency-Key"?: string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TriageRequestDto"];
            };
        };
        responses: {
            /** @description Saved assignment and auto-fix outcome. Human assignment is manual. The selected Agent autoFix setting controls the trigger. */
            200: {
                headers: {
                    /** @description The supplied or generated command ID. Reuse it for retries. */
                    "Idempotency-Key"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        item: {
                            id: string;
                            title: string;
                            description: string;
                            successCriteria: string[];
                            subtasks: {
                                items: {
                                    id: string;
                                    title: string;
                                    done: boolean;
                                }[];
                                completed: number;
                            };
                            /** @enum {string} */
                            status: "todo" | "in_progress" | "in_review" | "done";
                            /** @enum {string} */
                            priority: "low" | "medium" | "high" | "critical";
                            assignee: "needs_human" | `needs_agent_${string}`;
                            reporter: string;
                            /** Format: date */
                            startDate: string | null;
                            /** Format: date */
                            dueDate: string | null;
                            sprint: string | null;
                            parent: string | null;
                            labels: string[];
                            team: string;
                            watchers: string[];
                            /** @enum {string} */
                            severity: "info" | "warning" | "critical";
                            service: string;
                            diagnosisRef: string;
                            fixPriority: number;
                            draftPr: {
                                repo: string;
                                number: number;
                                url: string;
                                branch: string;
                                headSha: string;
                            } | null;
                        };
                        autoFix: {
                            ok: boolean;
                            /** @enum {string} */
                            effect: "allow" | "deny" | "require_approval" | "dry_run";
                            reason: string | null;
                            /** @enum {string} */
                            failure: "none" | "auto_fix_disabled" | "context_unavailable" | "invalid_context" | "policy_denied" | "patch_rejected" | "pr_failed" | "fix_error" | "already_fixed" | "awaiting_answer" | "needs_human" | "routing_failed" | "audit_failed" | "publication_uncertain";
                            routing: ({
                                /** @enum {string} */
                                kind: "routed";
                                agent: {
                                    name: string;
                                    slug: string;
                                };
                            } | {
                                /** @enum {string} */
                                kind: "ask";
                                agent: {
                                    name: string;
                                    slug: string;
                                };
                                questionId: string;
                                question: string;
                                missing: string[];
                            } | {
                                /** @enum {string} */
                                kind: "needs_human";
                                agent: string;
                                reason: string;
                                missing: string[];
                            }) | null;
                            attemptId: string | null;
                        } | null;
                    };
                };
            };
            /** @description A management access token is required. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The token does not hold fix:trigger, so triage cannot start an automatic Fix. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The Work item does not exist in this project. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The Work item is complete, has an active attempt, or the command ID conflicts. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The assignee is invalid or the Agent is unknown. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    WorkItemsController_fixNow: {
        parameters: {
            query?: never;
            header?: {
                /** @description Reuse this ID to replay the recorded result after a connection failure. */
                "Idempotency-Key"?: string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FixNowRequestDto"];
            };
        };
        responses: {
            /** @description Waits for the Fix attempt outcome. Missing Agent params return one saved question and its attempt ID. */
            200: {
                headers: {
                    /** @description The supplied or generated command ID. Reuse it for retries. */
                    "Idempotency-Key"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        item: {
                            id: string;
                            title: string;
                            description: string;
                            successCriteria: string[];
                            subtasks: {
                                items: {
                                    id: string;
                                    title: string;
                                    done: boolean;
                                }[];
                                completed: number;
                            };
                            /** @enum {string} */
                            status: "todo" | "in_progress" | "in_review" | "done";
                            /** @enum {string} */
                            priority: "low" | "medium" | "high" | "critical";
                            assignee: "needs_human" | `needs_agent_${string}`;
                            reporter: string;
                            /** Format: date */
                            startDate: string | null;
                            /** Format: date */
                            dueDate: string | null;
                            sprint: string | null;
                            parent: string | null;
                            labels: string[];
                            team: string;
                            watchers: string[];
                            /** @enum {string} */
                            severity: "info" | "warning" | "critical";
                            service: string;
                            diagnosisRef: string;
                            fixPriority: number;
                            draftPr: {
                                repo: string;
                                number: number;
                                url: string;
                                branch: string;
                                headSha: string;
                            } | null;
                        };
                        /** @enum {string} */
                        trigger: "auto_fix" | "fix_now";
                        /** @enum {string} */
                        effect: "allow" | "deny" | "require_approval" | "dry_run";
                        ok: boolean;
                        pr: {
                            repo: string;
                            number: number;
                            url: string;
                            branch: string;
                            headSha: string;
                        } | null;
                        reason: string | null;
                        /** @enum {string} */
                        failure: "none" | "auto_fix_disabled" | "context_unavailable" | "invalid_context" | "policy_denied" | "patch_rejected" | "pr_failed" | "fix_error" | "already_fixed" | "awaiting_answer" | "needs_human" | "routing_failed" | "audit_failed" | "publication_uncertain";
                        routing: ({
                            /** @enum {string} */
                            kind: "routed";
                            agent: {
                                name: string;
                                slug: string;
                            };
                        } | {
                            /** @enum {string} */
                            kind: "ask";
                            agent: {
                                name: string;
                                slug: string;
                            };
                            questionId: string;
                            question: string;
                            missing: string[];
                        } | {
                            /** @enum {string} */
                            kind: "needs_human";
                            agent: string;
                            reason: string;
                            missing: string[];
                        }) | null;
                        attemptId: string | null;
                    };
                };
            };
            /** @description A management access token is required. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Human assignments have no Fix now action, Agent autoFix must be disabled for Fix now, or the token does not hold fix:trigger. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The Work item does not exist in this project. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The Work item is complete, has an active attempt, or the command ID conflicts. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The request body is invalid. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    WorkItemsController_answer: {
        parameters: {
            query?: never;
            header?: {
                /** @description Reuse this ID to replay the recorded result after a connection failure. */
                "Idempotency-Key"?: string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AnswerRequestDto"];
            };
        };
        responses: {
            /** @description A complete answer resumes the same Fix attempt and trigger. An incomplete answer assigns the Work item to a person for manual work. */
            200: {
                headers: {
                    /** @description The supplied or generated command ID. Reuse it for retries. */
                    "Idempotency-Key"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        item: {
                            id: string;
                            title: string;
                            description: string;
                            successCriteria: string[];
                            subtasks: {
                                items: {
                                    id: string;
                                    title: string;
                                    done: boolean;
                                }[];
                                completed: number;
                            };
                            /** @enum {string} */
                            status: "todo" | "in_progress" | "in_review" | "done";
                            /** @enum {string} */
                            priority: "low" | "medium" | "high" | "critical";
                            assignee: "needs_human" | `needs_agent_${string}`;
                            reporter: string;
                            /** Format: date */
                            startDate: string | null;
                            /** Format: date */
                            dueDate: string | null;
                            sprint: string | null;
                            parent: string | null;
                            labels: string[];
                            team: string;
                            watchers: string[];
                            /** @enum {string} */
                            severity: "info" | "warning" | "critical";
                            service: string;
                            diagnosisRef: string;
                            fixPriority: number;
                            draftPr: {
                                repo: string;
                                number: number;
                                url: string;
                                branch: string;
                                headSha: string;
                            } | null;
                        };
                        /** @enum {string} */
                        trigger: "auto_fix" | "fix_now";
                        /** @enum {string} */
                        effect: "allow" | "deny" | "require_approval" | "dry_run";
                        ok: boolean;
                        pr: {
                            repo: string;
                            number: number;
                            url: string;
                            branch: string;
                            headSha: string;
                        } | null;
                        reason: string | null;
                        /** @enum {string} */
                        failure: "none" | "auto_fix_disabled" | "context_unavailable" | "invalid_context" | "policy_denied" | "patch_rejected" | "pr_failed" | "fix_error" | "already_fixed" | "awaiting_answer" | "needs_human" | "routing_failed" | "audit_failed" | "publication_uncertain";
                        routing: ({
                            /** @enum {string} */
                            kind: "routed";
                            agent: {
                                name: string;
                                slug: string;
                            };
                        } | {
                            /** @enum {string} */
                            kind: "ask";
                            agent: {
                                name: string;
                                slug: string;
                            };
                            questionId: string;
                            question: string;
                            missing: string[];
                        } | {
                            /** @enum {string} */
                            kind: "needs_human";
                            agent: string;
                            reason: string;
                            missing: string[];
                        }) | null;
                        attemptId: string | null;
                    };
                };
            };
            /** @description A management access token is required. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The token does not hold fix:trigger, so an answer cannot resume a Fix attempt. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The Work item does not exist in this project. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The question is no longer pending or the command ID conflicts. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The answer contains invalid or undeclared params. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
}
