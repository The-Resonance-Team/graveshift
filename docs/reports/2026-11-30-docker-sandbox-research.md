# Docker sandbox migration research

Date: 2026-11-30

## Decision context

Graveshift needs a disposable agent sandbox and a separate verification sandbox.
The agent may edit files and run commands. Publication remains outside the agent
and requires the existing policy, audit, patch guard, and verification receipt.
Both sandboxes need a per-project network allowlist, isolated credentials, bounded
lifetime, and cleanup. Verification may reach configured registries.

The target is Docker Sandboxes locally and Docker Agentic Platform for cloud
deployments. Other providers are alternatives to evaluate, not automatic
fallbacks. A sandbox that cannot establish the required controls must not issue a
verification receipt.

The agreed initial limits are a 15-minute maximum lifetime per sandbox and one
concurrent attempt per daemon, both configurable. Sandboxes are destroyed after
use; a provider-side expiration is a backstop for failed cleanup. A sizing
decision uses the latest available prices and workload observations to prefer
the lowest expected cost that meets the deadline. A workload without history
starts at Small; operators may override the choice. Agent and verification
measurements must not be mixed. Do not run duplicate jobs to collect benchmarks.

Local verification is required before a local backend is enabled. Cloud SDK
verification follows the other migration work; no cloud result may be treated as
a successful verification until the cloud validation gates pass.

The connected homelab was observed running Ubuntu 24.04 on x86-64, but the
current session could not access `/dev/kvm` and `sbx` was absent. This does not
establish the permissions of a separately configured broker service account.
Local Docker Sandboxes needs working KVM and a permitted service account on Linux.
[Local installation requirements](https://docs.docker.com/ai/sandboxes/install/)

Fork pull-request jobs normally do not receive repository secrets. A
pre-authenticated runner that executes untrusted PR code on the host can expose
its Docker login. The selected direction is a separate trusted broker that holds
the Docker credential outside the PR workload. One documented design is a
GitHub App that validates signed webhooks, obtains the exact PR revision as
data, starts a disposable sandbox, and publishes a check for that revision.
The broker must enforce quotas, use a trusted test harness, and handle stale
revisions and cleanup. The chosen design hosts the broker on self-hosted
infrastructure and uses its GitHub App check instead of an Actions job with a
runner label. Its deployment and authentication still need validation. Do not
use a privileged workflow to run unchecked PR code on the host.
[Fork pull requests](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request) ·
[Secure use](https://docs.github.com/en/actions/reference/security/secure-use) ·
[Webhook validation](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries) ·
[Checks API](https://docs.github.com/en/rest/checks/runs)

## Docker capabilities and constraints

- Docker Sandboxes isolates workloads in microVMs with a private Docker daemon.
  A directly mounted workspace is writable, and VM processes have sudo. Shared
  files, network access, and host-side tools still need review.
  [Docker security model](https://docs.docker.com/ai/sandboxes/security/)
- Docker Agent can run in Docker Sandboxes, but its default sandbox command is
  `docker-agent run --yolo`. It is not a substitute for Graveshift's policy and
  audit controls. [Docker Agent integration](https://docs.docker.com/ai/sandboxes/agents/docker-agent/)
- Docker Agent supports an OpenAI-compatible custom provider and tool guards,
  but the existing Graveshift gateway exposes typed structured-model calls, not
  Chat Completions. A trusted adapter must account for every model attempt,
  redact the full request, authorize tools, and require durable audit before
  releasing actionable output. Docker Agent hooks and session budgets do not
  establish those controls by themselves. The existing gateway's budget state
  is per-process and does not reserve capacity across concurrent calls.
  [Custom providers](https://docs.docker.com/ai/docker-agent/providers/custom/) ·
  [Tool permissions](https://docs.docker.com/ai/docker-agent/configuration/permissions/) ·
  [Agent budgets](https://docs.docker.com/ai/docker-agent/configuration/budget/)
- For local sandboxes, explicitly turn off the shared skills store and the MCP
  server set, and avoid forwarding an SSH agent. Docker documents that local
  stdio MCP servers run with host permissions and SSH agent forwarding permits
  signing operations. Do not rely on ambient host defaults.
  [Sandbox security](https://docs.docker.com/ai/sandboxes/security/) ·
  [`sbx create`](https://docs.docker.com/reference/cli/sbx/create/)
- The installed local CLI reports that SSH agent forwarding is enabled by
  default. Its network policy help also warns that a hostname rule may allow
  access to other names sharing an IP address, including unnamed connections.
  An approved registry hostname alone therefore does not prove strict
  destination isolation. Admission must account for both limitations; do not
  change machine-wide settings as a side effect of a fix attempt.
- `@docker/sandboxes` controls cloud sandboxes. Docker documents separate
  lifecycle and sandbox endpoints, asynchronous creation and deletion, and a
  readiness gap between a sandbox reaching `running` and kit setup finishing.
  [SDK installation](https://docs.docker.com/ai/sandboxes-api/install/) ·
  [API concepts](https://docs.docker.com/ai/sandboxes-api/concepts/)
- Cloud network policy combines account, sandbox, and kit rules. A deny-all
  default alone does not prevent kit rules from allowing destinations. Docker
  documents connection checks and policy logs for verification; the sandbox
  policy view does not show the complete combined policy. HTTP path and method
  restrictions are not supported by cloud network rules.
  [Cloud network policy](https://docs.docker.com/ai/sandboxes/cloud/network-policy/)
- An open report describes cloud traffic reaching unapproved destinations with an
  account-level deny-all policy. Per-sandbox rules are reported to affect the
  result, but are not proof of a universal fix. Docker also documents that local
  policy initialization is global, not per sandbox. Effective policy must be
  qualified on each backend before it is trusted.
  [Cloud policy report](https://github.com/docker/sbx-releases/issues/758) ·
  [Policy initialization](https://docs.docker.com/reference/cli/sbx/policy/init/)
- The SDK's process wait timeout does not terminate the remote process. Track
  the process and sandbox identity, destroy the sandbox on timeout, and confirm
  its removal before trusting the workspace. A fresh cleanup deadline and
  reconciliation are needed when creation or deletion responses are uncertain.
  [Process recovery](https://docs.docker.com/ai/sandboxes-api/cookbook/find-a-process-you-lost-track-of/) ·
  [Safe retries](https://docs.docker.com/ai/sandboxes-api/cookbook/retry-without-creating-duplicates/)
- For a private model relay, Docker documents bidirectional process streams over
  an authenticated SDK connection, but not a supported reverse HTTP tunnel or
  private customer-network connection. A sandbox-local HTTP shim bridged over
  process stdin/stdout is a possible design, not a verified production feature.
  The sandbox has sudo and can tamper with its shim; the controller must treat
  every request as untrusted, enforce its own budget and audit rules, and fail
  closed on ambiguous writes or disconnects. The connection carries prompts and
  responses through Docker's process service. Its confidentiality and retention
  properties must be established before sensitive use.
  [Interactive process](https://docs.docker.com/ai/sandboxes-api/cookbook/run-an-interactive-shell-in-a-cloud-sandbox/) ·
  [Docker Agent custom providers](https://docs.docker.com/ai/docker-agent/providers/custom/)
- The cloud SDK does not currently provide a supported local sandbox API. Local
  integration must use a separately verified interface, not point the SDK at an
  undocumented daemon socket.
  [Local SDK support request](https://github.com/docker/sbx-releases/issues/884)
- The installed CLI describes `--ttl` and `--on-timeout` as cloud-only. The
  local 15-minute limit therefore needs an independent trusted supervisor that
  survives a daemon crash and reconciles orphaned sandboxes; an in-process
  timer alone is not a provider-side expiration backstop.
- Docker documents that cloud `docker exec`, Compose exec, and healthchecks may
  access the sandbox VM filesystem instead of the target container filesystem,
  even when the command succeeds. Cloud checks relying on these operations must
  not be trusted until the actual workload is proven safe.
  [Cloud usage limitations](https://docs.docker.com/ai/sandboxes/cloud/usage/#docker-exec-and-healthchecks)
- Cloud credentials and local credentials have separate stores. Credentials in
  environment variables or sandbox files remain accessible to processes there;
  Docker documents proxy-managed secrets for supported use cases.
  [Cloud credentials](https://docs.docker.com/ai/sandboxes/cloud/credentials/) ·
  [Local usage](https://docs.docker.com/ai/sandboxes/usage/)
- Docker calls Agentic Platform experimental. Eligible compute credits offset
  cloud compute; model-provider inference is billed separately.
  [Agentic Platform](https://docs.docker.com/agentic-platform/) ·
  [Billing](https://docs.docker.com/agentic-platform/signup/#billing)

## Alternatives and limits

Modal documents Docker in a VM sandbox and a `block_network` setting. Daytona
documents Docker-in-Docker, but its default container class shares the host
kernel; its VM class and Docker setup need a combined proof of concept. Neither
is an implemented fallback.
[Modal sandboxes](https://modal.com/docs/guide/sandboxes#running-docker-in-a-sandbox) ·
[Modal networking](https://modal.com/docs/guide/sandbox-networking) ·
[Daytona sandbox classes](https://www.daytona.io/docs/en/linux-sandboxes/) ·
[Daytona Docker](https://www.daytona.io/docs/en/snapshots/#run-docker-in-a-sandbox)

A remote Docker context is not itself a per-job sandbox. Docker documents that
access to a rootful daemon can grant root-level control of its host.
[Protect Docker daemon access](https://docs.docker.com/engine/security/protect-access/)

## Validation gates

The local implementation must keep a trusted supervisor separate from the
daemon and sandbox. Record an unpredictable sandbox name durably before
creation, enforce the deadline independently of the daemon, and reconcile
recorded names on supervisor restart. Do not delete unrelated sandboxes by
prefix or assume that a failed create did not create one. Admit a subsequent
attempt and release a verification receipt only after deletion is confirmed;
retain uncertain cleanup for reconciliation. Local host restarts require
supervisor startup reconciliation because the CLI provides no local TTL.

Keep direct sandbox egress denied. The hostname-policy caveat means registry
traffic needs a separately controlled channel that validates the requested
registry and its upstream TLS identity without exposing a general host-network
proxy. The model relay needs the same separation and independent accounting,
tool authorization, redaction, and audit acknowledgement. Neither channel is
implemented or qualified by the probes below.

Before enabling either backend, test creation, readiness, explicit policy,
workspace transfer, command output and timeout, descendant termination, and
cleanup after success and failure. Test blocked public and private destinations,
DNS, IPv4 and IPv6, metadata endpoints, and network access from nested containers.
Test Compose, `docker exec`, and healthchecks against known container-only files;
an exit code alone does not establish filesystem correctness. Test the cloud SDK
after the other migration work, using explicit limits and account credentials.

On 2026-11-30, a macOS local smoke check with `sbx` 0.54.1 created a mountless
shell sandbox, ran a command, and removed it. Shared skills and MCP were off,
and an explicit sandbox deny-all rule was present. A second disposable sandbox
with a sandbox-scoped allow rule produced an allow decision for the configured
test hostname and an implicit deny for another hostname. A third sandbox ran
Git and changed a file in a disposable host-mounted workspace. These were
lifecycle, policy-evaluator, and basic workspace checks, not a proof of real
traffic enforcement, process-tree termination, broader workspace isolation,
cloud behavior, or production readiness.
One warm, mountless local sandbox took approximately 5.05 seconds to create,
0.16 seconds to execute `true`, and 0.76 seconds to remove on that Mac. The
existing verifier runs multiple commands within a default 30-second deadline;
creating a VM per command is therefore not a viable drop-in replacement.

A later mountless, deny-all local sandbox could not complete direct HTTP(S)
requests to `example.com`, `1.1.1.1`, `169.254.169.254`, or `fd00:ec2::254`.
The name lookup failed for `example.com`; this is not a separate proof of DNS
policy. In another disposable sandbox, an image copied from the host ran in the
private Docker daemon. A container-only marker was visible through `docker exec`,
its file-based healthcheck became healthy, and a Compose service exposed its own
marker through `docker compose exec`. A nested container's HTTP request to
`1.1.1.1` failed. These are narrow local observations, not qualification of the
entire policy, image provenance, process cleanup, or cloud backend. Both
sandboxes were removed after their probes.

A separate local lifecycle probe confirmed that a test workspace was writable,
started a delayed write, timed out the `sbx exec` client, and removed the
sandbox. The sandbox was absent from `sbx ls` and the delayed write did not
appear during the following eight seconds. A host-path symlink outside a
different mounted test workspace was not readable from that sandbox, and no
SSH agent socket was present when the create command omitted `SSH_AUTH_SOCK`.
These observations do not prove behavior after daemon or host failure, cover
all descendant processes, or establish that host credentials cannot be
forwarded in other configurations. A further probe passed a temporary test SSH
agent to create and exec; the shell's `SSH_AUTH_SOCK` still did not identify a
socket. That environment check does not prove that no agent socket is exposed
elsewhere in the sandbox.

The preliminary local adapter was also exercised with a real `sbx` sandbox:
it created a recorded sandbox, ran `git --version`, and confirmed deletion.
A separate end-to-end probe used the adapter with `verifyPatch` and completed
one `git diff --check` against a fixture patch. These checks do not enable the
adapter: its independent supervisor must be deployed and verified, and policy
qualification and the registry channel remain incomplete. An uncertain create
deliberately retains its admission record even after a removal attempt, because
a late create cannot yet be ruled out.

The preliminary supervisor entry point is
`packages/fixer/src/local-supervisor-main.ts`. It reads `HOME`,
`GRAVESHIFT_SANDBOX_STATE`, `GRAVESHIFT_SANDBOX_WORK_ROOT`, and
`GRAVESHIFT_SBX_BIN` and retries expired recorded names. A process-bound
advisory lock is released on supervisor death;
the implementation currently supports macOS and glibc Linux and requires a
filesystem with working `flock` semantics. It is not yet installed as a
restart-managed service, and admission does not yet prove that a supervisor is
running. Recovery removes a recorded workspace only under the approved root and
only if its filesystem identity matches. The journal remains until both the
sandbox and workspace are removed; a replaced workspace is preserved and blocks
admission. The local adapter now uses an explicit shell image digest, inspects
the resolved kit against a strict expected shape, and requests `--pull never`.
It also rejects a configured `shell` shortcut. A real local adapter probe
created the pinned sandbox, ran Git, removed the sandbox, and confirmed its
absence. This is a content pin and a local behavior check, not independent
signature or supply-chain verification of the image. An operator must review
the digest before deployment and qualify any replacement image.

In a local integration probe, a separate supervisor was started before a real
recorded sandbox. The sandbox's creator process was killed, and the supervisor
confirmed removal of the sandbox, its journal, and its disposable workspace
after the configured short lifetime. This tests that one local failure path,
not automatic service restart or host-reboot behavior. Verification retains a
workspace if sandbox creation or deletion is uncertain so the supervisor can
reconcile it. A trusted local opener now identifies failures before journal
creation, so verification can remove the workspace when no sandbox was started.
Failures during journal creation remain uncertain and can still leave an
untracked temporary workspace; they need a safe recovery procedure.

Context7 returned a monthly quota error during this research. The claims above
were checked against primary provider documentation instead.

The gateway now has a preliminary buffered model proxy and a text-only AI SDK
adapter. Mock-model tests exercise reservation, settlement, audit, missing
usage, and model identity at the proxy boundary. The adapter does not support
agent tool calls. Its provider-reported usage is not yet qualified for real
providers, including compatible providers that can default missing usage to
zero. The reservation and audit callbacks are interfaces, not a durable budget
or audit implementation. The proxy, adapter, and frame codec are not connected
to a private relay or to production. Pattern-based redaction is not proof that
all secrets are removed. Keep this path disabled until provider usage, trusted
tool schemas, transport, persistent accounting, and isolation are verified.

## Review follow-up and verification status

The account owner chose to keep separate TypeScript `import type` declarations
and update the team rule. The local lint config retains `prefer-inline: false`.
The rule change is a human-approval draft at
<https://agent-rules-mcp.xirothedev.workers.dev/approve/d5efb11a8361388f>.

The preliminary broker now keeps stale results distinct from successful terminal
results. A new authenticated delivery can therefore run a revision that becomes
current again. An uncertain attempt still blocks all later work and retains its
owner. A trusted reconciler must confirm sandbox deletion before it moves that
attempt to `blocked`; a blocked revision requires another reconciliation before
it can run again. A trusted reconciler can move an uncertain attempt directly
to `stale` for later signed admission, or to `blocked`. Blocked rows retain their
owner for a later trusted release but do not consume admission capacity. This
adds a recovery operation, not automatic orphan reconciliation. The broker service and its reconciliation caller are still
missing, so no production job can be released by this change alone. The queue accepts an
explicit attempt limit and defaults to one. It is not safe to raise that limit
until each attempt owns a separate daemon and the local per-daemon admission is
also isolated; the current local adapter still has one fixed journal slot.

On 2026-11-30, full-tree formatting, lint and typechecking passed. The main-tree
unit run passed 1,375 tests with 409 skipped. Typechecked package/API/daemon
tests passed 1,232 with 266 skipped, typechecked emulation passed 32, and the
isolated Docker Postgres suite passed 749. The root `test:check` command also
scans a separate nested worktree inside the repository and reports five
unrelated type errors there. That worktree was not changed. Main-tree test paths
were checked separately after excluding the nested worktree.

Sizing no longer escalates to an unmeasured larger sandbox after a timeout. It
uses Small only without history, then the cheapest measured successful size
within the deadline. If none qualifies, it requires an operator decision rather
than starting an unsized benchmark. Workload histories remain separate inputs.

The migration remains disabled. Open gates include independent kit/image
signature qualification, restart-managed supervisor deployment and admission
proof, strict registry networking, separate agent execution, durable budget and
audit services, private relay transport, trusted tool schemas, real-provider
usage accounting, broker deployment and App provisioning, and cloud SDK and
workload validation. Pattern-based redaction is not proof that all secrets are
removed. Uncertain opening still preserves the disposable workspace because a
late sandbox may have been created; a trusted opener may release it only when
failure occurred before any sandbox could be started. A competing journal now
fails as a pre-admission condition, so verification can remove that attempt's
untracked workspace. A failure while writing or syncing the journal remains
uncertain and preserves the workspace. Journal close failures are also classified
as uncertain after synchronization. The local opener does not delete the
workspace itself.
