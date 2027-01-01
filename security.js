(() => {
  "use strict";

  const STORAGE_KEY = "AEVIS_SECURITY_GATEWAY_DEMO_V1";
  const defaults = {
    stopped: false,
    accent: "blue",
    mode: "dark",
    permissions: { Calendar: true, Contacts: false, Files: false, Location: false, Notifications: false },
    providers: { OpenAI: true, "Google Gemini": false, "Anthropic Claude": false },
    logs: [],
    access: {},
    accessHistory: [],
    reportRange: "day",
    approvals: {},
    incidents: {},
    securityProfile: "normal"
  };

  const clone = value => JSON.parse(JSON.stringify(value));
  let state = loadState();
  let toastTimer;
  const systemTheme = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;
  const resolvedMode = () => state.mode === "system" ? (systemTheme && systemTheme.matches ? "light" : "dark") : state.mode;

  const $ = selector => document.querySelector(selector);
  const permissionInputs = [...document.querySelectorAll("[data-permission]")];
  const providerInputs = [...document.querySelectorAll("[data-provider]")];
  const ACTIVITY_CATEGORIES = ["Assistant", "Agent", "Tool", "Error", "Security", "Access", "Provider", "Emergency", "Settings"];
  let activeEvent = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return clone(defaults);
      const saved = JSON.parse(raw);
      return {
        stopped: Boolean(saved.stopped),
        accent: ["blue", "cyan", "violet", "green", "pink", "orange"].includes(saved.accent) ? saved.accent : "blue",
        mode: saved.mode === "system" ? "system" : (saved.mode === "light" ? "light" : "dark"),
        permissions: { ...defaults.permissions, ...(saved.permissions || {}) },
        providers: { ...defaults.providers, ...(saved.providers || {}) },
        logs: Array.isArray(saved.logs) ? saved.logs.slice(0, 100) : [],
        access: saved.access && typeof saved.access === "object" ? saved.access : {},
        accessHistory: Array.isArray(saved.accessHistory) ? saved.accessHistory.slice(0, 50) : [],
        reportRange: saved.reportRange === "week" ? "week" : "day",
        approvals: saved.approvals && typeof saved.approvals === "object" ? saved.approvals : {},
        incidents: saved.incidents && typeof saved.incidents === "object" ? saved.incidents : {},
        securityProfile: ["normal","strict","maximum"].includes(saved.securityProfile) ? saved.securityProfile : "normal"
      };
    } catch (error) {
      console.warn("Security demo settings could not be loaded.", error);
      return clone(defaults);
    }
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      showToast("Could not save this browser's demo settings.");
      console.error(error);
    }
    render();
  }

  function assessSecurityEvent(event) {
    const text = [event.title, event.detail, event.result, event.status, event.category, event.source].join(" ").toLowerCase();
    const senderSeverity = ["info", "warning", "critical"].includes(event.severity) ? event.severity : "info";
    const rules = [
      { id: "R-01", test: /credential leak|secret exposed|api key exposed|password exposed|token exposed|private key exposed/, risk: "Critical", action: "Recommend blocking", reason: "The event text suggests a credential or secret may have been exposed." },
      { id: "R-02", test: /unauthori[sz]ed access|account takeover|session hijack|permission bypass|privilege escalation|malware|data exfiltration/, risk: "Critical", action: "Recommend blocking", reason: "The event contains indicators associated with unauthorised access or data compromise." },
      { id: "R-03", test: /delete.*(important|personal|user|backup)|payment|purchase|send.*(private|personal)|publish|external share/, risk: "High", action: "Require approval", reason: "The described action may be consequential, sensitive or difficult to reverse." },
      { id: "R-04", test: /permission denied|unauthori[sz]ed|forbidden|access denied|401|403/, risk: "High", action: "Require approval", reason: "The event suggests an access or authorisation boundary was reached." },
      { id: "R-05", test: /repeated failure|too many requests|rate limit|quota exceeded|suspicious|unexpected access/, risk: "Medium", action: "Warn", reason: "The event suggests unusual or repeated behaviour that merits review." },
      { id: "R-06", test: /timeout|network|offline|fetch failed|connection|dns|storage|save failed/, risk: "Low", action: "Allow", reason: "The event resembles a routine availability or local storage issue." }
    ];
    const matched = rules.find(rule => rule.test.test(text));
    if (matched) return { risk: matched.risk, action: matched.action, rule: matched.id, reason: matched.reason };
    if (senderSeverity === "critical") return { risk: "High", action: "Require approval", rule: "R-07", reason: "The event source marked this event critical; the prototype cannot independently verify that label." };
    if (senderSeverity === "warning" || event.category === "Error") return { risk: "Medium", action: "Warn", rule: "R-08", reason: "The event was marked as a warning or error and should be reviewed." };
    return { risk: "Low", action: "Allow", rule: "R-09", reason: "No higher-risk pattern matched the available event details." };
  }

  function appendActivity(event) {
    const safeText = (value, fallback, max) => String(value == null ? fallback : value).trim().slice(0, max);
    const category = ACTIVITY_CATEGORIES.includes(event.category) ? event.category : "Security";
    const severity = ["info", "warning", "critical"].includes(event.severity) ? event.severity : "info";
    const eventSource = event.source && typeof event.source === "object"
      ? event.source.component
      : event.source;
    const eventTimestamp = Date.parse(event.timestamp || "");
    const entry = {
      id: (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID() : String(Date.now()) + "-" + Math.random().toString(36).slice(2, 8),
      sourceEventId: safeText(event.eventId, "", 100),
      title: safeText(event.title, "Activity recorded", 100),
      detail: safeText(event.detail, "No additional details provided.", 500),
      category,
      status: safeText(event.status, "Recorded", 32),
      source: safeText(eventSource, "AEVIS component", 64),
      severity,
      correlationId: safeText(event.correlationId, "", 120),
      result: safeText(event.result, "No result details supplied.", 240),
      time: new Date(Number.isFinite(eventTimestamp) ? eventTimestamp : Date.now()).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }),
      timestamp: Number.isFinite(eventTimestamp) ? eventTimestamp : Date.now()
    };
    entry.assessment = assessSecurityEvent(entry);
    const profile = state.securityProfile || "normal";
    if (profile === "strict" && ["Medium","High","Critical"].includes(entry.assessment.risk)) entry.assessment = { ...entry.assessment, action: "Require approval", policy: "Strict" };
    if (profile === "maximum" && entry.assessment.risk !== "Critical") entry.assessment = { ...entry.assessment, action: entry.assessment.risk === "Low" ? "Warn" : "Require approval", policy: "Maximum" };
    state.logs.unshift(entry);
    state.logs = state.logs.slice(0, 100);
    return entry;
  }

  function record(title, detail) {
    const category = title.includes("Permission") ? "Access" :
      title.includes("Provider") ? "Provider" :
      title.includes("Emergency") || title.includes("Prototype controls") ? "Emergency" :
      title.includes("Appearance") || title.includes("Accent") ? "Settings" : "Security";
    const lower = detail.toLowerCase();
    const status = lower.includes("disabled") || lower.includes("reset") || lower.includes("cleared") ? "Disabled" :
      lower.includes("enabled") || lower.includes("allowed") || lower.includes("activated") || lower.includes("resumed") ? "Enabled" : "Recorded";
    const entry = appendActivity({ title, detail, category, status, source: "Security Gateway", severity: "info", result: status });
    announceSecurityAssessment(entry);
  }

  function receiveExternalActivity(event) {
    if (!event || typeof event !== "object" || Array.isArray(event) || state.stopped) return false;
    if (event.schemaVersion && event.schemaVersion !== "1.0") return false;
    if (event.eventId && state.logs.some(item => item.sourceEventId === event.eventId)) return false;
    const safeEvent = {
      ...event,
      source: event.source && typeof event.source === "object"
        ? event.source.component
        : event.source
    };
    const entry = appendActivity(safeEvent);
    persist();
    announceSecurityAssessment(entry);
    return true;
  }

  // Integration bridge for future AEVIS core, agents and tool adapters.
  // This API records events only; it does not monitor other apps or systems by itself.
  window.AEVISActivity = Object.freeze({
    record: receiveExternalActivity,
    taskStarted: data => receiveExternalActivity({ ...data, category: "Assistant", status: "Running", severity: data && data.severity || "info" }),
    agentAction: data => receiveExternalActivity({ ...data, category: "Agent", status: data && data.status || "Recorded" }),
    toolAction: data => receiveExternalActivity({ ...data, category: "Tool", status: data && data.status || "Recorded" }),
    error: data => receiveExternalActivity({ ...data, category: "Error", severity: data && data.severity || "warning", status: "Failed" }),
    securityEvent: data => receiveExternalActivity({ ...data, category: "Security", severity: data && data.severity || "warning" })
  });

  // Same-window event path plus same-origin cross-tab localStorage bridge.
  window.addEventListener("aevis:activity", event => receiveExternalActivity(event.detail));

  const ACTIVITY_BRIDGE_KEY = "AEVIS_SECURITY_ACTIVITY_BRIDGE_V1";
  window.addEventListener("storage", event => {
    if (event.key !== ACTIVITY_BRIDGE_KEY || !event.newValue) return;
    try {
      const bridgedEvent = JSON.parse(event.newValue);
      if (!bridgedEvent || bridgedEvent.schemaVersion !== "1.0" ||
          typeof bridgedEvent.eventId !== "string" ||
          typeof bridgedEvent.title !== "string") return;
      receiveExternalActivity(bridgedEvent);
    } catch (error) {
      console.warn("Ignored invalid AEVIS activity bridge message.", error);
    }
  });

  function announceSecurityAssessment(entry) {
    const assessment = entry.assessment || assessSecurityEvent(entry);
    if (!assessment || !["High", "Critical"].includes(assessment.risk)) return;
    const banner = $("#securityAlertBanner");
    if (banner) {
      banner.hidden = false;
      banner.className = "security-alert-banner " + assessment.risk.toLowerCase();
      $("#securityAlertTitle").textContent = assessment.risk.toUpperCase() + " SECURITY ALERT";
      $("#securityAlertText").textContent = entry.title + " · " + assessment.reason;
      $("#securityAlertLevel").textContent = assessment.risk.toUpperCase();
    }
    if ("Notification" in window && Notification.permission === "granted") {
      try { new Notification("AEVIS " + assessment.risk + " security alert", { body: entry.title + ": " + assessment.reason, tag: "aevis-security-" + entry.id }); } catch (_) {}
    }
    showToast(assessment.risk.toUpperCase() + " risk detected — review Alert Center.");
  }

  function showToast(message) {
    const toast = $("#toast");
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2400);
  }

  function render() {
    const activeMode = resolvedMode();
    document.body.dataset.accent = state.accent;
    document.body.dataset.mode = activeMode;
    const accentSelect = $("#accentSelect");
    if (accentSelect) accentSelect.value = state.accent;

    const modeButton = $("#modeToggle");
    if (modeButton) {
      modeButton.textContent = activeMode === "dark" ? "☀ Daylight" : "☾ Night light";
      modeButton.setAttribute("aria-label", activeMode === "dark" ? "Switch to daylight mode" : "Switch to night light mode");
      modeButton.setAttribute("aria-pressed", activeMode === "light" ? "true" : "false");
    }

    permissionInputs.forEach(input => {
      input.checked = Boolean(state.permissions[input.dataset.permission]);
      input.disabled = state.stopped;
    });
    providerInputs.forEach(input => {
      input.checked = Boolean(state.providers[input.dataset.provider]);
      input.disabled = state.stopped;
    });

    const permissionsOn = Object.values(state.permissions).filter(Boolean).length;
    const providersOn = Object.values(state.providers).filter(Boolean).length;
    $("#permissionCount").textContent = state.stopped ? "0" : permissionsOn;
    $("#providerCount").textContent = state.stopped ? "0" : providersOn;
    $("#eventCount").textContent = state.logs.length;

    const status = $("#gatewayStatus");
    status.classList.toggle("stopped", state.stopped);
    status.innerHTML = state.stopped ? "<i></i> STOPPED" : "<i></i> ACTIVE";
    $("#emergencyButton").textContent = state.stopped ? "RESUME PROTOTYPE" : "ACTIVATE STOP";
    $("#emergencyButton").classList.toggle("active", state.stopped);
    document.body.classList.toggle("gateway-stopped", state.stopped);

    const latestAssessment = state.logs[0] && (state.logs[0].assessment || assessSecurityEvent(state.logs[0]));
    const riskEl = $("#rulesRisk");
    const titleEl = $("#rulesTitle");
    const reasonEl = $("#rulesReason");
    const triggerEl = $("#rulesTrigger");
    const actionEl = $("#rulesAction");
    if (latestAssessment) {
      riskEl.textContent = latestAssessment.risk.toUpperCase() + " RISK";
      riskEl.className = "rules-risk " + latestAssessment.risk.toLowerCase();
      titleEl.textContent = "Latest event: " + (state.logs[0].title || "Activity recorded");
      reasonEl.textContent = latestAssessment.reason;
      triggerEl.textContent = "Triggered rule: " + latestAssessment.rule;
      actionEl.textContent = "Recommended response: " + latestAssessment.action;
    } else {
      riskEl.textContent = "WAITING";
      riskEl.className = "rules-risk low";
      titleEl.textContent = "No event assessed yet";
      reasonEl.textContent = "When an event is recorded, its assessment will appear here.";
      triggerEl.textContent = "Rule: —";
      actionEl.textContent = "Recommendation: —";
    }

    renderThreatIntelligence();
    renderAuditReports();
    renderAccessManager();
    renderApprovalCenter();
    renderIncidentCases();
    renderPolicyManager();

    const elevated = state.logs.filter(entry => {
      const risk = (entry.assessment || assessSecurityEvent(entry)).risk;
      return risk === "High" || risk === "Critical";
    }).slice(0, 8);
    $("#alertCount").textContent = elevated.length + (elevated.length === 1 ? " alert" : " alerts");
    const alertFeed = $("#alertFeed");
    alertFeed.replaceChildren();
    if (!elevated.length) {
      const empty = document.createElement("li"); empty.className = "alert-empty"; empty.textContent = "No elevated-risk alerts."; alertFeed.append(empty);
    } else elevated.forEach(entry => {
      const assessment = entry.assessment || assessSecurityEvent(entry);
      const row = document.createElement("li"); row.className = "alert-feed-item " + assessment.risk.toLowerCase();
      const heading = document.createElement("strong"); heading.textContent = assessment.risk.toUpperCase() + " · " + entry.title;
      const why = document.createElement("p"); why.textContent = assessment.reason;
      const meta = document.createElement("small"); meta.textContent = entry.time + " · " + assessment.action;
      row.append(heading, why, meta); alertFeed.append(row);
    });
    const list = $("#activityList");
    list.replaceChildren();
    const filter = $("#logFilter").value;
    const query = $("#logSearch").value.trim().toLowerCase();
    const matchingLogs = state.logs.filter(entry => {
      const category = entry.category || "Security";
      const matchesFilter = filter === "All" || category === filter;
      const searchable = [entry.title, entry.detail, category, entry.status, entry.source, entry.severity, entry.result, entry.time].join(" ").toLowerCase();
      return matchesFilter && searchable.includes(query);
    });
    $("#emptyLogs").hidden = state.logs.length > 0;
    $("#noMatchingLogs").hidden = state.logs.length === 0 || matchingLogs.length > 0;
    matchingLogs.forEach(entry => {
      const item = document.createElement("li");
      item.className = "activity-item";
      const open = document.createElement("button");
      open.type = "button";
      open.className = "activity-open";
      open.setAttribute("aria-label", "View details for " + entry.title);
      open.setAttribute("aria-expanded", activeEvent && activeEvent.id === entry.id ? "true" : "false");
      open.addEventListener("click", () => {
        if (activeEvent && activeEvent.id === entry.id) {
          activeEvent = null;
          render();
        } else {
          activeEvent = entry;
          render();
        }
      });
      const icon = document.createElement("span");
      icon.className = "activity-icon";
      icon.textContent = "◆";
      const copy = document.createElement("div");
      copy.className = "activity-copy";
      const title = document.createElement("b");
      title.textContent = entry.title;
      const detail = document.createElement("small");
      detail.textContent = entry.detail;
      const meta = document.createElement("div");
      meta.className = "activity-meta";
      const category = document.createElement("span");
      category.className = "activity-category";
      category.textContent = entry.category || "Security";
      const statusLabel = document.createElement("span");
      statusLabel.className = "activity-status" + (entry.status === "Disabled" ? " disabled" : "");
      statusLabel.textContent = entry.status || "Recorded";
      const source = document.createElement("span");
      source.className = "activity-source";
      source.textContent = entry.source || "Unknown source";
      const severity = document.createElement("span");
      severity.className = "activity-severity" + (entry.severity === "critical" ? " critical" : entry.severity === "warning" ? " warning" : "");
      severity.textContent = (entry.severity || "info").toUpperCase();
      const time = document.createElement("span");
      time.className = "activity-time";
      time.textContent = entry.time;
      meta.append(category, statusLabel, source, severity, time);
      copy.append(title, detail, meta);
      open.append(icon, copy);
      item.append(open);
      if (activeEvent && activeEvent.id === entry.id) {
        const details = document.createElement("div");
        details.className = "activity-inline-details";
        const detailText = document.createElement("p");
        detailText.textContent = entry.detail || "No additional details recorded.";
        const detailMeta = document.createElement("div");
        detailMeta.className = "activity-inline-meta";
        [entry.category || "Security", entry.status || "Recorded", entry.source || "Unknown source", (entry.severity || "info").toUpperCase(), entry.time || "Time unavailable"].forEach(value => {
          const tag = document.createElement("span");
          tag.textContent = value;
          detailMeta.append(tag);
        });
        const result = document.createElement("p");
        result.className = "activity-inline-result";
        result.textContent = "Result: " + (entry.result || "No result details supplied.");
        const ruleAssessment = entry.assessment || assessSecurityEvent(entry);
        const ruleHistory = document.createElement("p");
        ruleHistory.className = "activity-rule-history";
        ruleHistory.textContent = "Rules Engine: " + ruleAssessment.risk.toUpperCase() + " · " + ruleAssessment.rule + " · " + ruleAssessment.action + " — " + ruleAssessment.reason;
        const investigate = document.createElement("button");
        investigate.type = "button";
        investigate.className = "investigate-button";
        investigate.textContent = "Investigate event";
        investigate.addEventListener("click", () => {
          const report = buildInvestigation(entry);
          const panel = document.createElement("section");
          panel.className = "investigation-panel";
          const eyebrow = document.createElement("p");
          eyebrow.className = "eyebrow";
          eyebrow.textContent = "INVESTIGATION REPORT";
          const heading = document.createElement("h3");
          heading.textContent = report.heading;
          const cause = document.createElement("p");
          cause.textContent = report.cause;
          const nextTitle = document.createElement("b");
          nextTitle.textContent = "Recommended next step";
          const next = document.createElement("p");
          next.textContent = report.next;
          const confidence = document.createElement("p");
          confidence.className = "investigation-disclaimer";
          confidence.textContent = report.confidence + " · " + (entry.source || "Unknown source") + ". Pattern-based assessment only; not a live scan.";
          const evidenceTitle = document.createElement("b"); evidenceTitle.className = "investigation-evidence-title"; evidenceTitle.textContent = "Evidence reviewed";
          const evidence = document.createElement("ul"); evidence.className = "investigation-evidence";
          [["Event", entry.title], ["Details", entry.detail], ["Source", entry.source || "Unknown source"], ["Category", entry.category || "Security"], ["Rule result", (entry.assessment || assessSecurityEvent(entry)).risk + " · " + (entry.assessment || assessSecurityEvent(entry)).rule]].forEach(pair => { const li = document.createElement("li"); li.textContent = pair[0] + ": " + pair[1]; evidence.append(li); });
          panel.append(eyebrow, heading, cause, evidenceTitle, evidence, nextTitle, next, confidence);

          // Activity Response 1.0: record a decision about the suggested response.
          // Approval is an audit decision only; this prototype has no execution engine.
          const assessedRisk = (entry.assessment || assessSecurityEvent(entry)).risk;
          const risk = assessedRisk.toUpperCase();
          const response = document.createElement("div");
          response.className = "response-proposal";
          const responseHeading = document.createElement("h4");
          responseHeading.textContent = "Response proposal";
          const riskTag = document.createElement("span");
          riskTag.className = "response-risk " + risk.toLowerCase();
          riskTag.textContent = risk + " RISK";
          const responseText = document.createElement("p");
          responseText.textContent = "Suggested next step: " + report.next;
          const responseNote = document.createElement("p");
          responseNote.className = "response-note";
          responseNote.textContent = "Approval records your decision only. No fix, retry, permission change or external action will run from this prototype.";
          const responseActions = document.createElement("div");
          responseActions.className = "response-actions";
          const approve = document.createElement("button");
          approve.type = "button";
          approve.className = "response-approve";
          approve.textContent = "Approve proposal";
          const reject = document.createElement("button");
          reject.type = "button";
          reject.className = "response-reject";
          reject.textContent = "Reject proposal";
          const block = document.createElement("button");
          block.type = "button";
          block.className = "response-block";
          block.textContent = "Recommend blocking";
          block.hidden = !["HIGH", "CRITICAL"].includes(risk);
          const decision = (choice) => {
            const title = choice === "approve" ? "Response proposal approved" : choice === "block" ? "Block recommendation recorded" : "Response proposal rejected";
            const approved = choice === "approve";
            appendActivity({
              title,
              detail: (choice === "approve" ? "User approved: " : choice === "block" ? "User selected recommend blocking: " : "User rejected: ") + report.next,
              category: "Security",
              status: approved ? "Approved — not executed" : choice === "block" ? "Block recommended — not enforced" : "Rejected",
              source: "Activity Response 1.0",
              severity: risk.toLowerCase() === "high" ? "critical" : risk.toLowerCase() === "medium" ? "warning" : "info",
              result: approved ? "Decision saved locally. Execution is unavailable in this prototype." : choice === "block" ? "A block recommendation was saved locally. This prototype cannot enforce a block." : "Rejection saved locally. No action was executed."
            });
            persist();
            showToast(approved ? "Approval recorded. No action was executed." : choice === "block" ? "Block recommendation recorded; nothing was blocked." : "Rejection recorded.");
          };
          approve.addEventListener("click", () => decision("approve"));
          reject.addEventListener("click", () => decision("reject"));
          block.addEventListener("click", () => decision("block"));
          responseActions.append(approve, reject, block);
          response.append(responseHeading, riskTag, responseText, responseNote, responseActions);
          panel.append(response);

          const previous = details.querySelector(".investigation-panel");
          if (previous) previous.remove();
          details.append(panel);
          investigate.textContent = "Investigation complete";
          investigate.disabled = true;
        });
        details.append(detailText, detailMeta, result, ruleHistory, investigate);
        item.append(details);
      }
      list.append(item);
    });
  }


  const ACCESS_ITEMS = [
    { id: "research-agent", name: "Research Agent", kind: "Agent", purpose: "Public research and source review" },
    { id: "coding-agent", name: "Coding Agent", kind: "Agent", purpose: "Code analysis and project edits" },
    { id: "planning-agent", name: "Planning Agent", kind: "Agent", purpose: "Plans, schedules and task organisation" },
    { id: "file-manager", name: "File Manager", kind: "Agent", purpose: "Files selected by the user" },
    { id: "web-search", name: "Web Search Tool", kind: "Tool", purpose: "Search public web information" },
    { id: "calendar-tool", name: "Calendar Tool", kind: "Tool", purpose: "Calendar data and event management" }
  ];

  function accessRecord(item, previous, next) {
    const record = { id: String(Date.now()) + Math.random().toString(36).slice(2,6), name: item.name, kind: item.kind, previous, next, time: new Date().toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) };
    state.accessHistory.unshift(record);
    state.accessHistory = state.accessHistory.slice(0, 50);
    appendActivity({ title: "Access preference updated", detail: item.name + " changed from " + previous + " to " + next + ".", category: "Access", status: "Recorded", source: "Permission Manager 1.0", severity: "info", result: "Local preference and approval history updated; no real permission was changed." });
  }

  function getAccess(item) {
    const saved = state.access[item.id] || { mode: "off", hours: 24, expiresAt: null };
    if (saved.mode === "temporary" && saved.expiresAt && Date.now() >= saved.expiresAt) {
      saved.mode = "off"; saved.expiresAt = null; state.access[item.id] = saved;
    }
    return saved;
  }

  function renderAccessManager() {
    const host = $("#accessManagerList");
    if (!host) return;
    host.replaceChildren();
    ACCESS_ITEMS.forEach(item => {
      const access = getAccess(item);
      const row = document.createElement("div"); row.className = "access-row"; row.dataset.id = item.id; row.dataset.mode = access.mode;
      const info = document.createElement("div");
      const name = document.createElement("b"); name.textContent = item.name + " · " + item.kind;
      const purpose = document.createElement("small"); purpose.textContent = item.purpose;
      const status = document.createElement("div"); status.className = "access-status";
      status.textContent = access.mode === "off" ? "Access preference: OFF" : access.mode === "permanent" ? "Access preference: PERMANENT (until changed)" : "Temporary preference · expires " + new Date(access.expiresAt).toLocaleString();
      info.append(name, purpose, status);
      const controls = document.createElement("div"); controls.className = "access-controls";
      const select = document.createElement("select"); select.setAttribute("aria-label", item.name + " access duration");
      [["off","No access"],["temporary","Temporary access"],["permanent","Permanent preference"]].forEach(([value,label]) => { const option=document.createElement("option"); option.value=value; option.textContent=label; select.append(option); });
      select.value = access.mode;
      const expiry = document.createElement("select"); expiry.className = "access-expiry"; expiry.setAttribute("aria-label", item.name + " temporary duration");
      [[1,"1 hour"],[24,"24 hours"],[72,"3 days"],[168,"7 days"]].forEach(([value,label]) => { const option=document.createElement("option"); option.value=String(value); option.textContent=label; expiry.append(option); });
      expiry.value=String(access.hours || 24);
      select.addEventListener("change", () => {
        if (state.stopped) return showToast("Resume the prototype before changing access preferences.");
        const previous = access.mode === "temporary" && access.expiresAt ? "temporary until " + new Date(access.expiresAt).toLocaleString() : access.mode;
        const nextMode = select.value;
        const hours = Number(expiry.value) || 24;
        const next = { mode: nextMode, hours, expiresAt: nextMode === "temporary" ? Date.now() + hours * 3600000 : null };
        state.access[item.id] = next;
        accessRecord(item, previous, nextMode === "temporary" ? "temporary for " + hours + " hours" : nextMode);
        persist();
        showToast(item.name + " preference updated.");
      });
      expiry.addEventListener("change", () => {
        if (select.value === "temporary") select.dispatchEvent(new Event("change"));
      });
      controls.append(select, expiry); row.append(info, controls); host.append(row);
    });
    const history = $("#accessApprovalHistory"); history.replaceChildren();
    if (!state.accessHistory.length) { const empty=document.createElement("p"); empty.className="access-history-empty"; empty.textContent="No access decisions recorded yet."; history.append(empty); }
    else state.accessHistory.slice(0,8).forEach(record => {
      const row=document.createElement("div"); row.className="approval-item";
      const title=document.createElement("b"); title.textContent=record.name + " · " + record.previous + " → " + record.next;
      const time=document.createElement("small"); time.textContent=record.time;
      row.append(title,time); history.append(row);
    });
  }

  function renderThreatIntelligence() {
    const host=$("#threatIntelList"), summary=$("#threatIntelSummary");
    if (!host || !summary) return;
    const failed = state.logs.filter(entry => /permission denied|unauthori[sz]ed|forbidden|access denied|401|403|failed access|login failure/i.test([entry.title,entry.detail,entry.result,entry.status].join(" ")));
    const groups = new Map();
    failed.forEach(entry => { const key=(entry.source || "Unknown source").toLowerCase(); if(!groups.has(key)) groups.set(key,[]); groups.get(key).push(entry); });
    const related=[...groups.entries()].filter(([,items]) => items.length >= 2);
    const critical=state.logs.filter(entry => (entry.assessment || assessSecurityEvent(entry)).risk === "Critical").length;
    summary.replaceChildren();
    [[failed.length,"Access failures"],[related.length,"Related patterns"],[critical,"Critical events"]].forEach(([value,label]) => { const card=document.createElement("div"); card.className="threat-stat"; const strong=document.createElement("strong"); strong.textContent=value; const small=document.createElement("small"); small.textContent=label; card.append(strong,small); summary.append(card); });
    host.replaceChildren();
    if (!related.length) { const empty=document.createElement("p"); empty.className="empty-state"; empty.textContent=failed.length ? "No repeated same-source access pattern found yet." : "No access-failure patterns found in recorded events."; host.append(empty); return; }
    related.forEach(([source,items]) => {
      const card=document.createElement("article"); card.className="threat-item";
      const tag=document.createElement("span"); tag.className="threat-tag"; tag.textContent="REPEATED ACCESS";
      const heading=document.createElement("strong"); heading.textContent=items.length+" related access-failure events";
      const detail=document.createElement("p"); detail.textContent="Same recorded source: "+source+". Review whether these events are expected and confirm that access boundaries remain appropriate.";
      const meta=document.createElement("small"); meta.textContent="Most recent: "+items[0].time+" · Correlated by source label only";
      card.append(tag,heading,detail,meta); host.append(card);
    });
  }

  function renderAuditReports() {
    const summary=$("#auditReportSummary"), timeline=$("#incidentTimeline"), unresolved=$("#unresolvedRisks");
    if (!summary || !timeline || !unresolved) return;
    const range=state.reportRange==="week" ? 7 : 1;
    const cutoff=Date.now()-range*86400000;
    const recent=state.logs.filter(entry => Number(entry.timestamp || 0) >= cutoff);
    const elevated=state.logs.filter(entry => ["High","Critical"].includes((entry.assessment || assessSecurityEvent(entry)).risk));
    const critical=recent.filter(entry => (entry.assessment || assessSecurityEvent(entry)).risk==="Critical").length;
    summary.replaceChildren();
    [[recent.length,"Events in "+(range===1?"24 hours":"7 days")],[critical,"Critical events"],[elevated.length,"Unresolved elevated risks"]].forEach(([value,label])=>{const card=document.createElement("div");card.className="audit-stat";const strong=document.createElement("strong");strong.textContent=value;const small=document.createElement("small");small.textContent=label;card.append(strong,small);summary.append(card);});
    timeline.replaceChildren();
    if(!recent.length){const empty=document.createElement("p");empty.className="access-history-empty";empty.textContent="No events recorded in this period.";timeline.append(empty);}
    else recent.slice(0,12).forEach(entry=>{const item=document.createElement("div");const assessment=entry.assessment||assessSecurityEvent(entry);item.className="timeline-item "+assessment.risk.toLowerCase();const dot=document.createElement("span");dot.className="timeline-dot";const body=document.createElement("div");const title=document.createElement("strong");title.textContent=entry.title;const detail=document.createElement("p");detail.textContent=entry.detail;const meta=document.createElement("small");meta.textContent=entry.time+" · "+assessment.risk+" · "+(entry.source||"Unknown source");body.append(title,detail,meta);item.append(dot,body);timeline.append(item);});
    unresolved.replaceChildren();
    if(!elevated.length){const empty=document.createElement("p");empty.className="access-history-empty";empty.textContent="No elevated-risk events currently recorded.";unresolved.append(empty);}
    else elevated.slice(0,8).forEach(entry=>{const assessment=entry.assessment||assessSecurityEvent(entry);const item=document.createElement("div");item.className="unresolved-item "+assessment.risk.toLowerCase();const title=document.createElement("strong");title.textContent=assessment.risk+" · "+entry.title;const detail=document.createElement("p");detail.textContent=assessment.reason;const meta=document.createElement("small");meta.textContent=entry.time+" · Status: review required (prototype does not track resolution)";item.append(title,detail,meta);unresolved.append(item);});
    document.querySelectorAll("[data-report-range]").forEach(button=>button.classList.toggle("active",button.dataset.reportRange===state.reportRange));
  }

  function exportAuditCsv() {
    const headers=["time","title","category","status","source","severity","risk","rule","detail","result"];
    const rows=state.logs.map(entry=>{const assessment=entry.assessment||assessSecurityEvent(entry);return [entry.time,entry.title,entry.category,entry.status,entry.source,entry.severity,assessment.risk,assessment.rule,entry.detail,entry.result];});
    const csv=[headers,...rows].map(row=>row.map(value=>'"'+String(value==null?"":value).replace(/"/g,'""')+'"').join(",")).join("\r\n");
    const blob=new Blob([csv],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download="aevis-security-audit.csv";document.body.append(link);link.click();link.remove();URL.revokeObjectURL(url);
    showToast("Audit CSV export prepared.");
  }


  function renderApprovalCenter() {
    const host=$("#approvalQueue"); if(!host) return;
    host.replaceChildren();
    const requests=state.logs.filter(entry=>{
      const assessment=entry.assessment||assessSecurityEvent(entry);
      return assessment.action==="Require approval" || ["High","Critical"].includes(assessment.risk);
    }).slice(0,20);
    if(!requests.length){const empty=document.createElement("p");empty.className="access-history-empty";empty.textContent="No approval requests currently require review.";host.append(empty);return;}
    requests.forEach(entry=>{
      const decision=state.approvals[entry.id]||"Pending";
      const card=document.createElement("article");card.className="approval-card";
      const heading=document.createElement("h3");heading.textContent=entry.title;
      const detail=document.createElement("p");detail.textContent=entry.detail;
      const assessment=entry.assessment||assessSecurityEvent(entry);
      const meta=document.createElement("small");meta.textContent=assessment.risk+" risk · "+assessment.rule+" · "+(entry.source||"Unknown source")+" · "+entry.time;
      card.append(heading,detail,meta);
      if(decision==="Pending"){
        const actions=document.createElement("div");actions.className="approval-card-actions";
        [["approve","Approve"],["reject","Reject"],["defer","Defer"]].forEach(([choice,label])=>{
          const button=document.createElement("button");button.type="button";button.className=choice;button.textContent=label;
          button.addEventListener("click",()=>{
            const decisionLabel=choice==="approve"?"Approved — not executed":choice==="reject"?"Rejected":"Deferred";
            state.approvals[entry.id]=decisionLabel;
            const decisionEventId="gateway-decision-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,8);
            const decisionEvent={
              schemaVersion:"1.0",
              eventId:decisionEventId,
              timestamp:new Date().toISOString(),
              category:"Access",
              type:"approval.decision.recorded",
              source:{component:"security-gateway",instanceId:"browser-prototype"},
              taskId:"",
              agentId:"",
              actionId:"",
              severity:"info",
              status:decisionLabel,
              title:"Gateway approval decision recorded",
              detail:"Local review decision for '"+entry.title+"'. This is informational only; no action was authorised or executed.",
              correlationId:entry.correlationId||entry.sourceEventId||entry.id
            };
            appendActivity({eventId:decisionEventId,timestamp:decisionEvent.timestamp,correlationId:decisionEvent.correlationId,title:"Approval decision: "+decisionLabel,detail:"Decision for event '"+entry.title+"'. The underlying action was not executed.",category:"Security",status:decisionLabel,source:"Approval Center 1.0",severity:"info",result:"Local informational decision only; not trusted authorisation."});
            try{localStorage.setItem("AEVIS_SECURITY_ACTIVITY_BRIDGE_V1",JSON.stringify(decisionEvent));}catch(error){console.warn("Approval decision feedback bridge unavailable.",error);}
            persist();showToast("Local decision recorded; no action executed.");
          });actions.append(button);
        });card.append(actions);
      } else {const status=document.createElement("div");status.className="approval-decision";status.textContent=decision+" · local record";card.append(status);}
      host.append(card);
    });
  }

  function ensureIncident(entry) {
    const assessment=entry.assessment||assessSecurityEvent(entry);
    if(!["High","Critical"].includes(assessment.risk) || state.incidents[entry.id]) return;
    state.incidents[entry.id]={status:"Open",notes:[],createdAt:Date.now()};
  }

  function renderIncidentCases() {
    const host=$("#incidentCases");if(!host)return;
    state.logs.forEach(ensureIncident);
    host.replaceChildren();
    const cases=state.logs.filter(entry=>state.incidents[entry.id]).slice(0,20);
    if(!cases.length){const empty=document.createElement("p");empty.className="access-history-empty";empty.textContent="No high-risk or critical incident cases yet.";host.append(empty);return;}
    cases.forEach(entry=>{
      const incident=state.incidents[entry.id],assessment=entry.assessment||assessSecurityEvent(entry);
      const card=document.createElement("article");card.className="incident-card "+assessment.risk.toLowerCase();
      const heading=document.createElement("h3");heading.textContent=assessment.risk+" · "+entry.title;
      const detail=document.createElement("p");detail.textContent=assessment.reason;
      const meta=document.createElement("small");meta.textContent="Opened "+new Date(incident.createdAt).toLocaleString()+" · "+(entry.source||"Unknown source");
      const actions=document.createElement("div");actions.className="incident-actions";
      const select=document.createElement("select");select.setAttribute("aria-label","Incident status");
      [["Open","Open"],["Investigating","Investigating"],["Resolved","Resolved"]].forEach(([value,label])=>{const option=document.createElement("option");option.value=value;option.textContent=label;select.append(option);});
      select.value=incident.status;
      select.addEventListener("change",()=>{
        const previous=incident.status;incident.status=select.value;
        appendActivity({title:"Incident status changed",detail:entry.title+": "+previous+" → "+incident.status,category:"Security",status:incident.status,source:"Incident Management 1.0",severity:"info",result:"Incident status updated in local prototype."});
        persist();showToast("Incident status updated.");
      });
      actions.append(select);
      const noteRow=document.createElement("div");noteRow.className="incident-note-row";
      const input=document.createElement("input");input.className="incident-note-input";input.placeholder="Add investigation note";input.maxLength=180;input.setAttribute("aria-label","Investigation note");
      const add=document.createElement("button");add.type="button";add.textContent="Add note";
      add.addEventListener("click",()=>{
        const note=input.value.trim();if(!note)return showToast("Enter a note first.");
        incident.notes=Array.isArray(incident.notes)?incident.notes:[];
        incident.notes.unshift({text:note,time:new Date().toLocaleString()});incident.notes=incident.notes.slice(0,10);
        appendActivity({title:"Incident note added",detail:entry.title+": "+note,category:"Security",status:"Recorded",source:"Incident Management 1.0",severity:"info",result:"Note saved in local incident record."});
        persist();showToast("Investigation note saved.");
      });
      noteRow.append(input,add);card.append(heading,detail,meta,actions,noteRow);
      if(incident.notes&&incident.notes.length){const list=document.createElement("ul");list.className="incident-notes";incident.notes.forEach(note=>{const li=document.createElement("li");li.textContent=note.time+" · "+note.text;list.append(li);});card.append(list);}
      host.append(card);
    });
  }

  function renderPolicyManager() {
    const select=$("#securityProfile"),description=$("#policyDescription");if(!select||!description)return;
    select.value=state.securityProfile||"normal";
    const descriptions={
      normal:["Normal protection","Uses the default local rule recommendations. Consequential actions may require approval when detected."],
      strict:["Strict protection","Medium, High and Critical risk events receive an approval recommendation. Low-risk events retain their normal recommendation."],
      maximum:["Maximum protection","All non-critical events receive at least a warning; Medium and High events require approval. Critical events retain the blocking recommendation."]
    };
    const [title,body]=descriptions[select.value];
    description.replaceChildren();const strong=document.createElement("strong");strong.textContent=title;const p=document.createElement("p");p.textContent=body;description.append(strong,p);
  }

  function buildInvestigation(entry) {
    const evidence = [entry.title, entry.detail, entry.result, entry.status].join(" ").toLowerCase();
    if (/timeout|timed out|network|offline|fetch failed|connection|dns/.test(evidence)) return {
      heading: "Possible connection problem",
      cause: "The event contains wording commonly associated with a network connection, unavailable service or request timeout.",
      confidence: "Pattern match · Not verified",
      next: "Check whether the device is online, then retry the task once. If it repeats, record the time and service name. Do not share API keys or passwords."
    };
    if (/permission denied|unauthori[sz]ed|forbidden|access denied|401|403/.test(evidence)) return {
      heading: "Possible access or permission issue",
      cause: "The event suggests that a component may not have permission or valid authorisation for the requested action.",
      confidence: "Pattern match · Not verified",
      next: "Check which component requested access and whether that permission was intentionally granted. Do not broaden permissions just to make the error disappear."
    };
    if (/rate limit|too many requests|\\b429\\b|quota exceeded|usage limit/.test(evidence)) return {
      heading: "Possible usage limit",
      cause: "The event contains wording associated with provider rate limits, request quotas or usage caps.",
      confidence: "Pattern match · Not verified",
      next: "Wait before retrying and review the provider's usage status. Avoid automatic repeated retries or enabling paid usage without approval."
    };
    if (/api key|invalid key|authentication|token expired|invalid token|credential/.test(evidence)) return {
      heading: "Possible credential or session issue",
      cause: "The event may involve an expired, invalid or unavailable credential or session.",
      confidence: "Pattern match · Not verified",
      next: "Check the connection status through the provider's official settings. Never paste a secret key, password or token into the activity log."
    };
    if (/storage|quota.*exceed|localstorage|save failed|could not save|database/.test(evidence)) return {
      heading: "Possible local storage problem",
      cause: "The event may relate to browser storage, saved data or a storage quota.",
      confidence: "Pattern match · Not verified",
      next: "Check available device/browser storage. Before clearing browser data, export or back up anything important because clearing it may remove local settings and history."
    };
    if (/crash|exception|typeerror|referenceerror|syntaxerror|failed|failure|error/.test(evidence) || entry.category === "Error") return {
      heading: "An error was recorded, but its cause is unclear",
      cause: "The event indicates a failure, but the available description does not identify a reliable cause.",
      confidence: "Insufficient diagnostic detail",
      next: "Capture the full error message, affected component and action that triggered it. Check the latest related event before attempting a fix."
    };
    if (entry.severity === "critical") return {
      heading: "Critical-severity event needs review",
      cause: "This event was marked critical by its sender. The prototype cannot independently verify whether it represents a real threat.",
      confidence: "Sender-assigned severity · Not verified",
      next: "Pause the affected workflow if it is safe to do so, preserve the event details and have the event source reviewed. Do not assume the prototype has blocked the activity."
    };
    return {
      heading: "No clear problem pattern found",
      cause: "The recorded details do not contain enough evidence to identify a fault or security issue.",
      confidence: "No diagnosis available",
      next: "If something went wrong, add a specific error message, affected component and expected versus actual result to the event record."
    };
  }

  $("#enableNotifications").addEventListener("click", async () => {
    if (!("Notification" in window)) return showToast("Device notifications are not supported by this browser.");
    if (Notification.permission === "granted") return showToast("Device alerts are already enabled.");
    if (Notification.permission === "denied") return showToast("Notifications are blocked in browser settings.");
    try {
      const permission = await Notification.requestPermission();
      showToast(permission === "granted" ? "Device security alerts enabled." : "Device alerts were not enabled.");
    } catch (_) { showToast("Could not enable device notifications here."); }
  });

  document.querySelectorAll("[data-report-range]").forEach(button => button.addEventListener("click", () => { state.reportRange=button.dataset.reportRange==="week"?"week":"day"; persist(); }));
  $("#exportAudit").addEventListener("click", exportAuditCsv);
  $("#securityProfile").addEventListener("change", event => {
    if(state.stopped){render();return showToast("Resume the prototype before changing security profile.");}
    state.securityProfile=["normal","strict","maximum"].includes(event.target.value)?event.target.value:"normal";
    appendActivity({title:"Security profile changed",detail:"Active profile set to "+state.securityProfile+".",category:"Security",status:"Updated",source:"Policy Manager 1.0",severity:"info",result:"Local recommendation profile changed; no real enforcement was applied."});
    persist();showToast("Security profile updated.");
  });

  $("#logSearch").addEventListener("input", render);
  $("#logFilter").addEventListener("change", render);
  $("#modeToggle").addEventListener("click", () => {
    state.mode = resolvedMode() === "dark" ? "light" : "dark";
    record("Appearance mode changed", state.mode === "light" ? "Daylight mode enabled." : "Night light mode enabled.");
    persist();
    showToast(state.mode === "light" ? "Daylight mode enabled." : "Night light mode enabled.");
  });

  $("#accentToggle").addEventListener("click", () => {
    const select = $("#accentSelect");
    select.hidden = !select.hidden;
    $("#accentToggle").setAttribute("aria-expanded", String(!select.hidden));
    if (!select.hidden) select.focus();
  });

  $("#accentSelect").addEventListener("change", event => {
    const selected = event.target.value;
    if (!["blue", "cyan", "violet", "green", "pink", "orange"].includes(selected)) return render();
    state.accent = selected;
    record("Accent colour changed", selected.charAt(0).toUpperCase() + selected.slice(1) + " accent selected.");
    persist();
    event.target.hidden = true;
    $("#accentToggle").setAttribute("aria-expanded", "false");
    showToast("Dashboard accent updated.");
  });

  permissionInputs.forEach(input => {
    input.addEventListener("change", () => {
      if (state.stopped) return render();
      const name = input.dataset.permission;
      state.permissions[name] = input.checked;
      record("Permission preference changed", name + (input.checked ? " enabled" : " disabled"));
      persist();
      showToast(name + " preference updated.");
    });
  });

  providerInputs.forEach(input => {
    input.addEventListener("change", () => {
      if (state.stopped) return render();
      const name = input.dataset.provider;
      state.providers[name] = input.checked;
      record("Provider preference changed", name + (input.checked ? " allowed in prototype settings" : " disabled in prototype settings"));
      persist();
      showToast(name + " preference updated.");
    });
  });

  $("#emergencyButton").addEventListener("click", () => {
    if (!state.stopped) {
      const approved = window.confirm("Activate the prototype emergency stop? This only disables the dashboard's local permission and provider switches. It cannot stop real apps, network requests or external sessions.");
      if (!approved) return;
      state.stopped = true;
      record("Emergency stop activated", "Prototype controls paused; no external sessions were revoked.");
      persist();
      showToast("Prototype controls paused.");
    } else {
      const approved = window.confirm("Resume the prototype controls?");
      if (!approved) return;
      state.stopped = false;
      record("Prototype controls resumed", "Local dashboard switches are available again.");
      persist();
      showToast("Prototype controls resumed.");
    }
  });

  $("#clearLogs").addEventListener("click", () => {
    if (!state.logs.length) return showToast("There is no activity history to clear.");
    if (!window.confirm("Clear the local prototype activity history?")) return;
    state.logs = [];
    persist();
    showToast("Local activity history cleared.");
  });

  if (systemTheme) {
    const handleSystemThemeChange = () => {
      if (state.mode === "system") render();
    };
    if (systemTheme.addEventListener) systemTheme.addEventListener("change", handleSystemThemeChange);
    else if (systemTheme.addListener) systemTheme.addListener(handleSystemThemeChange);
  }

  render();
})();
