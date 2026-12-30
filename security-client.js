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
