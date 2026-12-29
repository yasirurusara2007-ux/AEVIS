(() => {
  "use strict";

  const STORAGE_KEY = "AEVIS_SECURITY_GATEWAY_DEMO_V1";
  const defaults = {
    stopped: false,
    accent: "blue",
    mode: "dark",
    permissions: { Calendar: true, Contacts: false, Files: false, Location: false, Notifications: false },
    providers: { OpenAI: true, "Google Gemini": false, "Anthropic Claude": false },
    logs: []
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

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return clone(defaults);
      const saved = JSON.parse(raw);
      return {
        stopped: Boolean(saved.stopped),
        accent: ["blue", "cyan", "violet", "green", "red"].includes(saved.accent) ? saved.accent : "blue",
        mode: saved.mode === "system" ? "system" : (saved.mode === "light" ? "light" : "dark"),
        permissions: { ...defaults.permissions, ...(saved.permissions || {}) },
        providers: { ...defaults.providers, ...(saved.providers || {}) },
        logs: Array.isArray(saved.logs) ? saved.logs.slice(0, 60) : []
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

  function appendActivity(event) {
    const safeText = (value, fallback, max) => String(value == null ? fallback : value).trim().slice(0, max);
    const category = ACTIVITY_CATEGORIES.includes(event.category) ? event.category : "Security";
    const severity = ["info", "warning", "critical"].includes(event.severity) ? event.severity : "info";
    const entry = {
      id: (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID() : String(Date.now()) + "-" + Math.random().toString(36).slice(2, 8),
      title: safeText(event.title, "Activity recorded", 100),
      detail: safeText(event.detail, "No additional details provided.", 500),
      category,
      status: safeText(event.status, "Recorded", 32),
      source: safeText(event.source, "AEVIS component", 64),
      severity,
      result: safeText(event.result, "No result details supplied.", 240),
      time: new Date().toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
    };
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
    appendActivity({ title, detail, category, status, source: "Security Gateway", severity: "info", result: status });
  }

  function receiveExternalActivity(event) {
    if (!event || typeof event !== "object" || state.stopped) return false;
    appendActivity(event);
    persist();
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

  window.addEventListener("aevis:activity", event => receiveExternalActivity(event.detail));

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
      open.addEventListener("click", () => showEventDetails(entry));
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
      list.append(item);
    });
  }

  function showEventDetails(entry) {
    selectedEvent = entry;
    $("#eventDialogTitle").textContent = entry.title || "Activity event";
    $("#eventDialogDescription").textContent = entry.detail || "No additional details recorded.";
    const meta = $("#eventDialogMeta");
    meta.replaceChildren();
    [entry.category || "Security", entry.status || "Recorded", entry.source || "Unknown source", (entry.severity || "info").toUpperCase(), entry.time || "Time unavailable"].forEach(value => {
      const tag = document.createElement("span");
      tag.textContent = value;
      meta.append(tag);
    });
    $("#eventDialogResult").textContent = "Result: " + (entry.result || "No result details supplied.");
    const dialog = $("#eventDialog");
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
  }

  $("#logSearch").addEventListener("input", render);
  $("#logFilter").addEventListener("change", render);
  $("#closeEventDialog").addEventListener("click", () => $("#eventDialog").close());
  $("#eventDialog").addEventListener("click", event => {
    if (event.target === $("#eventDialog")) $("#eventDialog").close();
  });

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
    if (!["blue", "cyan", "violet", "green", "red"].includes(selected)) return render();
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
