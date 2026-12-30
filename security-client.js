/* =====================================================
   AEVIS SECURITY GATEWAY CLIENT
   Integration contract: v1.0
   Readiness adapter only — no trusted security service.
===================================================== */
(function () {
  "use strict";

  if (window.AEVISSecurityClient) return;

  const CONTRACT_VERSION = "1.0";
  const MAX_TEXT = 240;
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

    // Browser-local notification only. This does not transmit to another page,
    // tab, device, server, or the Security Gateway dashboard.
    window.dispatchEvent(new CustomEvent("aevis:security:activity", { detail: event }));
    window.dispatchEvent(new CustomEvent("aevis:activity", { detail: event }));

    return { accepted: true, eventId: event.eventId, schemaVersion: CONTRACT_VERSION };
  }

  async function checkPermission(request) {
    if (!request || typeof request !== "object") {
      return { decision: "deny", reasonCode: "INVALID_REQUEST", policyVersion: "unavailable" };
    }
    // Fail closed until a trusted native/backend policy service is connected.
    return {
      decision: "deny",
      reasonCode: "SECURITY_SERVICE_NOT_CONNECTED",
      policyVersion: "unavailable",
      requestId: text(request.requestId, "") || makeId("perm")
    };
  }

  async function requestApproval(request) {
    return {
      status: "unavailable",
      reasonCode: "APPROVAL_SERVICE_NOT_CONNECTED",
      requestId: text(request && request.requestId, "") || makeId("approval")
    };
  }

  function validateDecision() {
    // No client-generated or local UI decision is trusted as authorisation.
    return { valid: false, reasonCode: "TRUSTED_DECISION_VALIDATOR_NOT_CONNECTED" };
  }

  function getStatus() {
    return Object.freeze({
      contractVersion: CONTRACT_VERSION,
      mode: "readiness-only",
      trustedSecurityService: "not-connected",
      permissionEnforcement: "not-available",
      approvalValidation: "not-available",
      activityTransport: "browser-local-events-only"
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

  console.info("AEVIS Security Gateway Client v" + CONTRACT_VERSION + " ready (readiness-only).");
})();
