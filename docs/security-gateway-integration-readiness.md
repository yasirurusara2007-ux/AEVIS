# AEVIS Security Gateway — Integration Readiness

Status: Architecture preparation only  
Target branch: `security-gateway-milestone-1`  
Current implementation: Browser-based prototype; no production security enforcement.

## 1. Purpose

Prepare stable, versioned integration contracts between the AEVIS Main Assistant and the Security Gateway before connecting real task execution, agents, tools, native Android permissions, or a backend.

This milestone must not imply that a browser prototype can secure external applications, network requests, device storage, or backend services.

## 2. Current baseline

- The Main Assistant is currently a small browser prototype. Its response logic is local and rule-based; it does not yet have a real task planner, agent coordinator, tool execution engine, or provider API connection.
- The Security Gateway already exposes `window.AEVISActivity` and listens for the `aevis:activity` browser event. These are activity-recording interfaces only.
- Security preferences, risk assessments, approval decisions, and audit records are currently local browser-prototype data.
- The existing Activity bridge does not authorise or block an action.
- The Security Gateway and Main Assistant currently run as separate pages in the same web project. They do not share a trusted backend security service. The Main Assistant and Gateway now have a same-origin, same-browser cross-tab activity bridge using the browser storage event. The dashboard must be open in another tab in the same browser profile to receive live events; events are not queued for later replay.

## 3. Target architecture

```text
AEVIS Main Assistant
  -> Task Planner / Reasoning
  -> Agent Coordinator
  -> Security Gateway Client (versioned integration contract)
       -> Permission Check
       -> Risk Assessment
       -> Approval Request / Decision
       -> Security Event & Audit
  -> Execution Adapter
  -> Result Verification
  -> Completion Report

Trusted Security Service (future native app/backend)
  -> authoritative policy and permission decisions
  -> approval state and identity verification
  -> protected audit storage
  -> credential/session controls
```

The Security Gateway Client is an integration boundary, not the ultimate security authority. In production, security-sensitive decisions must be enforced by trusted native/backend components immediately before execution, not only by UI checks.

## 4. Integration points

### A. Activity Event Interface

Purpose: let the Main Assistant, agents, tools, and security components report lifecycle events to the Gateway.

Current prototype entry points:
- `window.AEVISActivity.record(event)`
- `taskStarted(data)`
- `agentAction(data)`
- `toolAction(data)`
- `error(data)`
- `securityEvent(data)`
- Browser custom event: `aevis:activity`
- Same-origin cross-tab transport: `localStorage` key `AEVIS_SECURITY_ACTIVITY_BRIDGE_V1` (storage events only; live delivery while the dashboard tab is open). Mobile-browser two-tab test passed on 2026-12-31: the Gateway received both `Assistant message started` and `Assistant response completed` from the Main Assistant.

Recommended versioned event envelope:

```js
{
  schemaVersion: "1.0",
  eventId: "unique-event-id",
  timestamp: "ISO-8601 UTC timestamp",
  category: "Assistant | Agent | Tool | Error | Security | Access | Provider | Emergency | Settings",
  type: "task.started",
  source: {
    component: "main-assistant",
    instanceId: "runtime-instance-id"
  },
  taskId: "optional-task-id",
  agentId: "optional-agent-id",
  actionId: "optional-action-id",
  severity: "info | warning | critical",
  status: "started | succeeded | failed | blocked | pending | recorded",
  title: "Short human-readable summary",
  detail: "Sanitised, non-secret detail",
  result: "Optional safe outcome summary",
  correlationId: "optional-trace-id"
}
```

Rules:
- Treat all event fields as untrusted input; validate types, lengths, enums, and timestamps.
- Never put passwords, API keys, access tokens, private file contents, or unnecessary personal data in event details.
- Use stable event IDs and correlation IDs to support deduplication and task tracing.
- An event is evidence for monitoring, not proof that an action was authorised or blocked.
- Do not allow event text to set authoritative risk or permission decisions.

### B. Permission Check Interface

Purpose: check whether a component may access a resource or perform an operation before it attempts the operation.

Versioned client contract (v1.0; prototype validation implemented, trusted decisions not connected):

```ts
type PermissionCheckRequest = {
  schemaVersion: "1.0";
  requestId: string;
  actor: { type: "assistant" | "agent" | "tool"; id: string };
  resource: { type: string; id?: string; sensitivity: "normal" | "sensitive" | "critical" };
  operation: "read" | "create" | "edit" | "delete" | "share" | "execute";
  purpose: string;
  taskId?: string;
};

type PermissionCheckResult = {
  decision: "allow" | "deny" | "approval_required";
  reasonCode: string;
  policyVersion: string;
  expiresAt?: string;
  approvalRequestId?: string;
};
```

Current prototype behaviour:
- `window.AEVISSecurityClient.checkPermission(request)` validates the v1.0 schema, actor type and identifier, resource type and sensitivity, operation, purpose, and optional task ID.
- Invalid requests return `deny` with `INVALID_REQUEST`.
- Valid requests emit `permission.check.requested` and `permission.check.denied` activity events, then return `deny` with `SECURITY_SERVICE_NOT_CONNECTED` because no trusted policy service is connected. Manual Main Assistant → Gateway integration test passed on 2026-12-31: the Main Assistant displayed the expected DENY result and the user confirmed the corresponding activity records appeared in the Gateway Activity Log.
- The request ID is preserved when supplied or generated by the client. The result identifies itself as `client-fail-closed` and does not claim to be an authoritative policy decision.
- Local dashboard access preferences do not grant permission to the Main Assistant or any real agent/tool.

Rules:
- Default to deny when the permission service is unavailable, the response is invalid, or the policy cannot be verified for a sensitive operation.
- Permission is scoped to actor, resource, operation, purpose, and task; do not treat a broad agent permission as unlimited access.
- Temporary grants must expire and be checked at execution time.
- Re-check immediately before the protected operation to reduce time-of-check/time-of-use gaps.
- Permanent preference does not remove approval requirements for sensitive or consequential actions.
- Agents cannot create or expand their own permissions.

### C. Security Approval Interface

Purpose: pause a sensitive or consequential operation until the user makes an explicit decision.

Planned lifecycle:
1. Assistant requests an approval using a unique request ID.
2. Gateway records the request and presents the user with the exact action, data scope, destination, and consequences.
3. User chooses approve, reject, or defer.
4. Trusted service records the decision and returns a signed or otherwise verifiable decision reference.
5. Execution layer validates the decision, scope, expiry, and one-time use before proceeding.
6. Final outcome is recorded as a separate activity event.

Rules:
- Approval is bound to the exact action, actor, resource, destination, and parameters shown to the user.
- Any material change invalidates the approval and requires a new request.
- No response, timeout, malformed response, or expired approval means do not execute.
- Approval UI state in the current prototype is only a local record and must never be treated as production authorisation.
- Payment, external sending/sharing, publishing, important deletion, and other irreversible actions require explicit confirmation at execution time.

### D. Security Decision & Audit Interface

Purpose: return an explainable policy decision and preserve a traceable record of the decision and outcome.

Planned decision envelope:

```json
{
  "schemaVersion": "1.0",
  "decisionId": "unique-decision-id",
  "requestId": "original-request-id",
  "decision": "allow | deny | approval_required",
  "riskLevel": "low | medium | high | critical",
  "reasonCode": "POLICY_REASON_CODE",
  "policyVersion": "policy-version",
  "createdAt": "ISO-8601 UTC timestamp",
  "approvalRequestId": null
}
```

Rules:
- Record request, decision, approval, execution attempt, and final outcome as distinct events.
- Preserve actor, task, action, resource, destination, policy version, and correlation identifiers where applicable.
- Audit records must be append-oriented and protected from modification by ordinary agents.
- The production audit store must not rely solely on browser localStorage.
- Provide safe user-facing reasons without leaking secrets or sensitive data.

## 5. Trust boundaries

- Main Assistant and agent code are requesters, not policy authorities.
- Tool adapters must not bypass the Security Gateway Client.
- The client-side UI is not a security boundary; native Android/backend enforcement is required.
- API keys and provider credentials must remain in protected storage and must never be sent to browser logs or activity events.
- The execution layer must reject stale, replayed, mismatched, or expired approval references.
- Emergency stop and revocation must be enforced by the trusted execution/backend layer; hiding or disabling UI controls is insufficient.

## 6. Failure behaviour

| Condition | Required behaviour |
|---|---|
| Security service unavailable | Deny sensitive/consequential action; allow only explicitly classified safe local operations |
| Permission missing or expired | Deny and explain the missing permission |
| Approval pending, rejected, or expired | Do not execute |
| Invalid or mismatched decision | Deny and record a security error |
| Duplicate event | Deduplicate by event ID where supported |
| Audit write failure | Do not silently claim the action was audited; apply the configured fail-safe policy |
| Emergency stop active | Stop new protected actions and invoke trusted revocation/stop controls |

## 7. Integration sequence

1. Freeze and document the versioned event schema.
2. Add and load the standalone v1.0 Security Gateway Client adapter; keep it fail-closed and non-authoritative.
3. Connect Main Assistant lifecycle events to the Activity Event Interface. (Implemented for the current web prototype; events contain no message text.)
4. Add a same-origin cross-tab transport so an open Security Gateway tab can receive live events. (Implemented as a browser convenience bridge; mobile-browser two-tab test passed on 2026-12-31 for both message-start and response-completed events; not trusted or durable.)
5. Introduce permission checks around real tool adapters. (Prototype v1.0 request validation and fail-closed client stub implemented; no real adapter is connected.)
6. Add approval requests and execution-time decision validation.
7. Move authoritative policy, approval state, credentials, and audit storage into trusted native/backend services.
8. Test denial, timeout, replay, expiry, revocation, duplicate events, and audit failure paths.

## 8. Readiness status

| Capability | Current state |
|---|---|
| Activity event recording | Prototype interface exists |
| Versioned event contract | v1.0 client-side envelope implemented; local-only |
| Main Assistant event connection | User-message start, response completion/failure, pending-response cancellation, and conversation-clear events are emitted through the v1.0 client; message text is excluded |
| Cross-tab activity delivery | Same-origin localStorage storage-event bridge implemented; mobile-browser two-tab test passed on 2026-12-31 (message-start and response-completed events received); live only while the dashboard tab is open in the same browser profile; not a trusted/durable queue |
| Permission check interface | v1.0 request schema validation implemented; invalid requests deny with `INVALID_REQUEST`; valid requests emit requested/denied events and deny with `SECURITY_SERVICE_NOT_CONNECTED`; manual Main Assistant test passed on 2026-12-31 and user confirmed Gateway activity records; no trusted service connected |
| Trusted permission enforcement | Not implemented |
| Approval UI records | Local prototype only; client stub reports service unavailable |
| Trusted approval validation | Not implemented |
| Security decision API | Client validation stub implemented; no trusted validator connected |
| Protected audit service | Not implemented |
| Native Android/backend enforcement | Not implemented |

## 9. Acceptance criteria for this readiness milestone

- Integration contracts are versioned and documented.
- Existing prototype behaviour remains unchanged.
- Main Assistant and Security Gateway responsibilities are clearly separated.
- Sensitive actions have a defined deny-by-default failure path.
- Approval cannot be reused for a changed action or replayed after expiry.
- No claim is made that local browser settings provide real security.
- Mobile-browser cross-tab test confirms delivery of the two tested Main Assistant lifecycle events to the open Gateway Activity Log; this does not validate durable delivery, trusted security enforcement, or all browser/device combinations.
- Permission check prototype validates the v1.0 request shape and fails closed for all valid requests until a trusted native/backend policy service is connected; manual end-to-end browser prototype test passed on 2026-12-31, including user-confirmed Gateway activity records; no real agent or tool execution is wired to this interface.
- The design supports later native Android and backend integration without coupling the Main Assistant directly to dashboard UI code.


## 10. Approval request integration — browser prototype

Current prototype implementation (2026-12-31):
- `window.AEVISSecurityClient.requestApproval(request)` validates a v1.0 request containing an actor, action type, summary, resource, destination, consequences, and optional task ID.
- A valid request emits `approval.requested` and `approval.service.unavailable` activity events through the existing same-origin activity bridge.
- The Main Assistant manual test command is `security approval test`. It submits a simulated publish request with no real account or publishing connection.
- The Gateway's local Approval Center can display the request because the event describes a publish action; its Approve, Reject, and Defer controls record local prototype decisions only.
- The client returns `APPROVAL_SERVICE_NOT_CONNECTED`, marks its authority as `client-fail-closed`, and states that no action was executed.
- The Main Assistant does not receive or trust the Gateway's local UI decision. No execution adapter is connected, and no approval decision can authorise an action.

Readiness:
| Capability | Current state |
|---|---|
| Approval request schema validation | v1.0 browser-client validation implemented |
| Main Assistant approval request | Manual simulated publish test command implemented |
| Gateway request visibility | Activity bridge emits request and unavailable events; Approval Center classifies the publish request for local review |
| Approve / Reject / Defer | Local UI records only; not a trusted decision response |
| Trusted approval validation | Not implemented |
| Execution gating / action execution | Not implemented; test action is simulated and never executes |


## 11. Approval decision feedback — informational browser bridge

Current prototype implementation (2026-12-31):
- Valid approval request events carry the request ID as their correlation ID.
- The Gateway retains the correlation ID on its local activity record.
- When a user selects Approve, Reject, or Defer in the local Approval Center, the Gateway emits a versioned `approval.decision.recorded` event over the same-origin localStorage activity bridge.
- The Main Assistant listens for that event and displays an informational notice when both tabs are open in the same browser profile.
- The feedback is deduplicated within the Main Assistant page session and is never interpreted as permission, approval authority, or a signal to execute an action.
- Gateway local decisions remain local records. The Main Assistant does not persist them as trusted approvals; no trusted decision validator or execution adapter is connected.
- Browser storage events are transient notifications, not a durable message queue. If the Main Assistant tab is closed or not listening, feedback may not be received.

Readiness:
| Capability | Current state |
|---|---|
| Approval request correlation ID | Included in request activity envelope |
| Gateway decision event | Local Approve / Reject / Defer emits a correlated informational event |
| Main Assistant feedback display | Same-origin storage-event listener implemented |
| Trusted approval decision | Not implemented |
| Action authorisation / execution | Not implemented; feedback cannot grant permission |
