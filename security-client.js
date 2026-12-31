/* =====================================================
   AEVIS SECURITY GATEWAY CLIENT
   Integration contract: v1.0
   Browser prototype bridge — not a trusted security service.
===================================================== */
(function () {
  "use strict";

  if (window.AEVISSecurityClient) return;

  const CONTRACT_VERSION = "1.0";
  const MAX_TEXT = 240;
  const ACTIVITY_BRIDGE_KEY = "AEVIS_SECURITY_ACTIVITY_BRIDGE_V1";
  let sequence = 0;

  function text(value, fallback) {
    return typeof value === "string" ? value.trim().slice(0, MAX_TEXT) : (fallback || "");
  }

  function makeId(prefix) {
    sequence += 1;
    return prefix + "-" + Date.now().toString(36) + "-" + sequence.toString(36);
  }

  function emitActivity(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      return { accepted: false, reason: "INVALID_EVENT" };
    }

    const event = {
      schemaVersion: CONTRACT_VERSION,
      eventId: text(input.eventId, "") || makeId("evt"),
      timestamp: new Date().toISOString(),
      category: text(input.category, "Assistant"),
      type: text(input.type, "activity.recorded"),
      source: {
        component: text(input.source && input.source.component, "main-assistant"),
        instanceId: text(input.source && input.source.instanceId, "browser-prototype")
      },
      taskId: text(input.taskId, ""),
      agentId: text(input.agentId, ""),
      actionId: text(input.actionId, ""),
      severity: ["info", "warning", "critical"].includes(input.severity) ? input.severity : "info",
      status: text(input.status, "recorded"),
      title: text(input.title, "Activity recorded"),
      detail: text(input.detail, ""),
      correlationId: text(input.correlationId, "")
    };

    // Same-page event path.
    window.dispatchEvent(new CustomEvent("aevis:security:activity", { detail: event }));
    window.dispatchEvent(new CustomEvent("aevis:activity", { detail: event }));

    // Same-origin cross-tab/page bridge. The Security Gateway listens for
    // the storage event. This is a convenience transport, never an authority.
    let crossTabAccepted = false;
    try {
      localStorage.setItem(ACTIVITY_BRIDGE_KEY, JSON.stringify(event));
      crossTabAccepted = true;
    } catch (error) {
      console.warn("AEVIS cross-tab activity bridge unavailable:", error);
    }

    return {
      accepted: true,
      eventId: event.eventId,
      schemaVersion: CONTRACT_VERSION,
      transport: crossTabAccepted ? "same-origin-localstorage-event" : "browser-local-events-only",
      crossTabAccepted
    };
  }

  async function checkPermission(request) {
    const deny = (reasonCode, requestId) => ({
      decision: "deny",
      reasonCode,
      policyVersion: "unavailable",
      requestId: requestId || makeId("perm"),
      checkedAt: new Date().toISOString(),
      authority: "client-fail-closed"
    });

    if (!request || typeof request !== "object" || Array.isArray(request)) {
      return deny("INVALID_REQUEST");
    }

    const actorTypes = ["assistant", "agent", "tool"];
    const operations = ["read", "create", "edit", "delete", "share", "execute"];
    const sensitivities = ["normal", "sensitive", "critical"];
    const actor = request.actor;
    const resource = request.resource;
    const valid =
      request.schemaVersion === CONTRACT_VERSION &&
      actor && typeof actor === "object" && actorTypes.includes(actor.type) &&
      typeof actor.id === "string" && actor.id.trim().length > 0 &&
      resource && typeof resource === "object" &&
      typeof resource.type === "string" && resource.type.trim().length > 0 &&
      sensitivities.includes(resource.sensitivity) &&
      operations.includes(request.operation) &&
      typeof request.purpose === "string" && request.purpose.trim().length > 0 &&
      (!request.taskId || typeof request.taskId === "string");

    if (!valid) return deny("INVALID_REQUEST", text(request.requestId, "") || makeId("perm"));

    const requestId = text(request.requestId, "") || makeId("perm");
    const safeOperation = request.operation;
    const safeResourceType = text(resource.type, "resource");
    const safeActorType = actor.type;

    emitActivity({
      category: "Access",
      type: "permission.check.requested",
      source: { component: "security-gateway-client", instanceId: "browser-prototype" },
      taskId: text(request.taskId, ""),
      severity: "info",
      status: "Pending",
      title: "Permission check requested",
      detail: safeActorType + " requested " + safeOperation + " access to " + safeResourceType + "."
    });

    // Fail closed: no browser preference or UI setting can grant access.
    // A trusted native/backend policy service must make the authoritative decision.
    const result = deny("SECURITY_SERVICE_NOT_CONNECTED", requestId);

    emitActivity({
      category: "Access",
      type: "permission.check.denied",
      source: { component: "security-gateway-client", instanceId: "browser-prototype" },
      taskId: text(request.taskId, ""),
      severity: "warning",
      status: "Denied",
      title: "Permission check denied",
      detail: "No trusted security service is connected; the requested operation was not authorised."
    });

    return result;
  }

  async function requestApproval(request) {
    const requestId = text(request && request.requestId, "") || makeId("approval");
    const actor = request && request.actor;
    const action = request && request.action;
    const valid =
      request && typeof request === "object" && !Array.isArray(request) &&
      request.schemaVersion === CONTRACT_VERSION &&
      actor && typeof actor === "object" &&
      ["assistant", "agent", "tool"].includes(actor.type) &&
      typeof actor.id === "string" && actor.id.trim().length > 0 &&
      action && typeof action === "object" &&
      typeof action.type === "string" && action.type.trim().length > 0 &&
      typeof action.summary === "string" && action.summary.trim().length > 0 &&
      typeof action.resource === "string" && action.resource.trim().length > 0 &&
      typeof action.destination === "string" && action.destination.trim().length > 0 &&
      typeof action.consequences === "string" && action.consequences.trim().length > 0 &&
      (!request.taskId || typeof request.taskId === "string");

    if (!valid) {
      return { status: "unavailable", reasonCode: "INVALID_APPROVAL_REQUEST", requestId, authority: "client-fail-closed" };
    }

    const safeAction = {
      type: text(action.type, "unspecified action"),
      summary: text(action.summary, "No summary supplied"),
      resource: text(action.resource, "unspecified resource"),
      destination: text(action.destination, "unspecified destination"),
      consequences: text(action.consequences, "Consequences not supplied")
    };

    emitActivity({
      category: "Access",
      type: "approval.requested",
      source: { component: "security-gateway-client", instanceId: "browser-prototype" },
      taskId: text(request.taskId, ""),
      correlationId: requestId,
      severity: "warning",
      status: "Pending — local review only",
      title: "Approval request received",
      detail: "Requested action: " + safeAction.type + ". " + safeAction.summary +
        " Resource: " + safeAction.resource + ". Destination: " + safeAction.destination +
        ". Consequences: " + safeAction.consequences
    });

    emitActivity({
      category: "Access",
      type: "approval.service.unavailable",
      source: { component: "security-gateway-client", instanceId: "browser-prototype" },
      taskId: text(request.taskId, ""),
      severity: "warning",
      status: "Unavailable",
      title: "Trusted approval service unavailable",
      detail: "The request was recorded for local review only. No trusted decision was issued and no action may execute."
    });

    return {
      status: "unavailable",
      reasonCode: "APPROVAL_SERVICE_NOT_CONNECTED",
      requestId,
      authority: "client-fail-closed",
      actionExecuted: false
    };
  }

  function validateDecision() {
    return { valid: false, reasonCode: "TRUSTED_DECISION_VALIDATOR_NOT_CONNECTED" };
  }

  function getStatus() {
    return Object.freeze({
      contractVersion: CONTRACT_VERSION,
      mode: "readiness-only",
      trustedSecurityService: "not-connected",
      permissionEnforcement: "not-available",
      approvalValidation: "not-available",
      activityTransport: "same-origin-localstorage-event-and-browser-local-events"
    });
  }

  window.AEVISSecurityClient = Object.freeze({
    contractVersion: CONTRACT_VERSION,
    emitActivity,
    checkPermission,
    requestApproval,
    validateDecision,
    getStatus
  });

  console.info("AEVIS Security Gateway Client v" + CONTRACT_VERSION + " ready (browser bridge only).");
})();
