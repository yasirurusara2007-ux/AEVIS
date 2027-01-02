 
/* ==========================================
   AEVIS PROTOTYPE 0.2
   VERSION 4.0
========================================== */

// MAIN ELEMENTS

const sendButton = document.querySelector("#sendButton");
const messageInput = document.querySelector("#messageInput");
const chat = document.querySelector("#chat");
const attachButton = document.querySelector("#attachButton");
const attachMenu = document.querySelector("#attachMenu");
const attachmentPreview = document.querySelector("#attachmentPreview");
const selectedAttachments = [];

const clearChatButton = document.querySelector("#clearChatButton");
const settingsButton = document.querySelector("#settingsButton");
const settingsPanel = document.querySelector("#settingsPanel");
const closeSettingsButton = document.querySelector("#closeSettingsButton");
const themeButton = document.querySelector("#themeButton");
const settingsMemoryCount = document.querySelector("#settingsMemoryCount");

// MEMORY STORAGE

const MEMORY_KEY = "AEVIS_CONVERSATION_MEMORY";

let conversation = [];
let pendingReplyTimer = null;

// SECURITY ACTIVITY INTEGRATION

let activeTaskId = null;

function emitSecurityActivity(input) {
  const client = window.AEVISSecurityClient;

  if (!client || typeof client.emitActivity !== "function") {
    return { accepted: false, reason: "SECURITY_CLIENT_UNAVAILABLE" };
  }

  try {
    return client.emitActivity({
      source: {
        component: "main-assistant",
        instanceId: "aevis-web-prototype"
      },
      ...input
    });
  } catch (error) {
    console.warn("AEVIS security activity could not be emitted:", error);
    return { accepted: false, reason: "CLIENT_ERROR" };
  }
}

// Informational-only feedback from the Security Gateway tab.
// This browser event is never treated as permission or execution authority.
const handledApprovalFeedback = new Set();
window.addEventListener("storage", function(event) {
  if (event.key !== "AEVIS_SECURITY_ACTIVITY_BRIDGE_V1" || !event.newValue) return;
  try {
    const feedback = JSON.parse(event.newValue);
    if (!feedback || feedback.schemaVersion !== "1.0" ||
        feedback.type !== "approval.decision.recorded" ||
        typeof feedback.eventId !== "string" ||
        typeof feedback.correlationId !== "string" ||
        !["Approved — not executed", "Rejected", "Deferred"].includes(feedback.status) ||
        handledApprovalFeedback.has(feedback.eventId)) return;
    handledApprovalFeedback.add(feedback.eventId);
    const notice = "Security Gateway reported a local approval decision: " + feedback.status +
      ". This is informational only; no permission was granted and no action was executed.";
    addMessage(notice, "assistant");
  } catch (error) {
    console.warn("Ignored invalid approval feedback event.", error);
  }
});

// MEMORY STATUS

function updateMemoryStatus() {
  const status = document.querySelector("#memoryStatus");

  if (!status) return;
  status.innerHTML = "";

  const dot = document.createElement("span");
  dot.className = "memory-dot";

  const label = document.createElement("span");

  label.textContent =
    "MEMORY ACTIVE · " +
    conversation.length +
    " SAVED MESSAGES";

  status.appendChild(dot);
  status.appendChild(label);

  if (settingsMemoryCount) settingsMemoryCount.textContent = conversation.length;
}

// LOAD MEMORY

const CHATS_KEY = "AEVIS_CHATS_V1";
const ACTIVE_CHAT_KEY = "AEVIS_ACTIVE_CHAT_V1";
const PROJECTS_KEY = "AEVIS_PROJECTS_V1";
let savedChats = [];
let savedProjects = [];
let activeChatId = null;

function loadMemory() {
  try {
    const rawChats = JSON.parse(localStorage.getItem(CHATS_KEY) || "[]");
    const rawProjects = JSON.parse(localStorage.getItem(PROJECTS_KEY) || "[]");
    savedChats = Array.isArray(rawChats) ? rawChats.filter(item =>
      item && typeof item.id === "string" && typeof item.title === "string"
    ).map(item => ({
      id: item.id,
      title: item.title.slice(0, 50) || "New chat",
      messages: Array.isArray(item.messages) ? item.messages.filter(message =>
        message && typeof message.text === "string" &&
        (message.sender === "user" || message.sender === "assistant") &&
        typeof message.time === "string"
      ).map(message => ({ text: message.text, sender: message.sender, time: message.time })) : [],
      updatedAt: Number.isFinite(Number(item.updatedAt)) ? Number(item.updatedAt) : 0,
      projectId: typeof item.projectId === "string" ? item.projectId : null
    })) : [];
    savedProjects = Array.isArray(rawProjects) ? rawProjects.filter(item =>
      item && typeof item.id === "string" && typeof item.name === "string"
    ) : [];
    activeChatId = localStorage.getItem(ACTIVE_CHAT_KEY);
    let active = savedChats.find(item => item.id === activeChatId);
    if (!active) {
      const legacy = JSON.parse(localStorage.getItem(MEMORY_KEY) || "[]");
      const messages = Array.isArray(legacy) ? legacy.filter(item =>
        item && typeof item.text === "string" &&
        (item.sender === "user" || item.sender === "assistant") &&
        typeof item.time === "string") : [];
      active = { id: "chat-" + Date.now().toString(36), title: "Previous chat", messages, updatedAt: Date.now(), projectId: null };
      savedChats.unshift(active);
      activeChatId = active.id;
    }
    conversation = Array.isArray(active.messages) ? active.messages.slice() : [];
    localStorage.setItem(ACTIVE_CHAT_KEY, activeChatId);
    localStorage.setItem(CHATS_KEY, JSON.stringify(savedChats));
  } catch (error) {
    console.error("AEVIS memory could not be loaded:", error);
    conversation = [];
    savedChats = [];
    savedProjects = [];
  }
}

function saveMemory() {
  try {
    if (localStorage.getItem("AEVIS_SETTING_memory.history") === "false" ||
        localStorage.getItem("AEVIS_SETTING_storage.history") === "false") {
      updateMemoryStatus();
      return;
    }
    let active = savedChats.find(item => item.id === activeChatId);
    if (!active) {
      active = { id: activeChatId || ("chat-" + Date.now().toString(36)), title: "New chat", messages: [], updatedAt: Date.now(), projectId: null };
      activeChatId = active.id;
      savedChats.unshift(active);
    }
    active.messages = conversation.slice();
    active.updatedAt = Date.now();
    const firstUser = conversation.find(item => item.sender === "user");
    if (firstUser && active.title === "New chat") active.title = firstUser.text.replace(/^Attachments:.*$/gm, "").trim().slice(0, 42) || "New chat";
    savedChats.sort((a,b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    localStorage.setItem(CHATS_KEY, JSON.stringify(savedChats));
    localStorage.setItem(ACTIVE_CHAT_KEY, activeChatId);
    localStorage.setItem(PROJECTS_KEY, JSON.stringify(savedProjects));
    localStorage.setItem(MEMORY_KEY, JSON.stringify(conversation));
    if (typeof renderConversationMenu === "function") renderConversationMenu();
  } catch (error) {
    console.error("AEVIS memory could not be saved:", error);
  }
  updateMemoryStatus();
}

// GET TIME

function getTime() {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });
}

// DISPLAY MESSAGE

function addMessage(text, sender, time = getTime()) {
  const bubble = document.createElement("div");

  bubble.className =
    sender === "user" ? "user-msg" : "aevis-msg";

  const messageText = document.createElement("div");
  messageText.textContent = text;

  const timestamp = document.createElement("small");
  timestamp.className = "timestamp";

  timestamp.textContent =
    (sender === "user" ? "YOU" : "AEVIS") +
    " · " + time;

  bubble.appendChild(messageText);
  bubble.appendChild(timestamp);

  chat.appendChild(bubble);
  chat.scrollTop = chat.scrollHeight;
}

// RESTORE MEMORY

function restoreMemory() {
  chat.innerHTML = "";

  conversation.forEach(item => {
    addMessage(item.text, item.sender, item.time);
  });

  chat.scrollTop = chat.scrollHeight;
}

// AEVIS RESPONSE SYSTEM

function getReply(userMessage) {
  const message = userMessage.toLowerCase();

  if (message.includes("hello") ||
      message.includes("hi")) {
    return "Hello! Great to see you. How can I help?";
  }

  else if (message.includes("your name")) {
    return "I am AEVIS, your personal AI assistant.";
  }

  else if (message.includes("how are you")) {
    return "All systems operational! Thanks for asking.";
  }

  else if (message.includes("who created you")) {
    return "My creator is building me step by step!";
  }

  else {
    return "Interesting! I am still learning. Tell me more.";
  }
}

// SEND MESSAGE

function sendMessage() {
  const typedMessage = messageInput.value.trim();
  if ((!typedMessage && selectedAttachments.length === 0) || sendButton.disabled) return;
  const attachmentNames = selectedAttachments.map(file => file.name);
  const userMessage = [typedMessage, attachmentNames.length ? "Attachments: " + attachmentNames.join(", ") : ""].filter(Boolean).join("\\n");

  const userTime = getTime();
  activeTaskId = "task-" + Date.now().toString(36);

  emitSecurityActivity({
    category: "Assistant",
    type: "assistant.task.started",
    taskId: activeTaskId,
    severity: "info",
    status: "Running",
    title: "Assistant message started",
    detail: "A new user message was received. Message content was not included."
  });

  conversation.push({
    text: userMessage,
    sender: "user",
    time: userTime
  });

  saveMemory();
  addMessage(userMessage, "user", userTime);

  const thinking = document.createElement("div");
  thinking.className = "aevis-msg";
  thinking.textContent = "AEVIS is thinking...";

  chat.appendChild(thinking);
  chat.scrollTop = chat.scrollHeight;

  messageInput.value = "";
  selectedAttachments.splice(0, selectedAttachments.length);
  renderAttachmentPreview();
  sendButton.disabled = true;

  pendingReplyTimer = setTimeout(async function() {
    try {
      let reply;
      if (/^security permission test$/i.test(userMessage)) {
        const client = window.AEVISSecurityClient;
        if (!client || typeof client.checkPermission !== "function") {
          reply = "Permission test unavailable: Security Gateway Client is not loaded.";
        } else {
          const permissionResult = await client.checkPermission({
            schemaVersion: "1.0",
            requestId: "manual-test-" + Date.now().toString(36),
            actor: { type: "assistant", id: "main-assistant" },
            resource: { type: "test-resource", sensitivity: "normal" },
            operation: "read",
            purpose: "Verify the AEVIS permission gateway integration",
            taskId: activeTaskId
          });
          reply = "Security permission test result: " + permissionResult.decision.toUpperCase() +
            "\nReason: " + permissionResult.reasonCode +
            "\nPolicy: " + permissionResult.policyVersion +
            "\nNo protected action was executed.";
        }
      } else if (/^security approval test$/i.test(userMessage)) {
        const client = window.AEVISSecurityClient;
        if (!client || typeof client.requestApproval !== "function") {
          reply = "Approval test unavailable: Security Gateway Client is not loaded.";
        } else {
          const approvalResult = await client.requestApproval({
            schemaVersion: "1.0",
            requestId: "approval-test-" + Date.now().toString(36),
            actor: { type: "assistant", id: "main-assistant" },
            action: {
              type: "publish",
              summary: "Publish a sample post for the approval integration test",
              resource: "test-content",
              destination: "test channel (no real account connected)",
              consequences: "The sample would become publicly visible if a real publishing service were connected."
            },
            taskId: activeTaskId
          });
          reply = "Security approval test: REQUEST RECORDED" +
            "\nGateway status: " + approvalResult.status.toUpperCase() +
            "\nReason: " + approvalResult.reasonCode +
            "\nRequest ID: " + approvalResult.requestId +
            "\nNo trusted approval was issued. No action was executed.";
        }
      } else {
        reply = getReply(userMessage);
      }
      const replyTime = getTime();

      thinking.remove();

      conversation.push({
        text: reply,
        sender: "assistant",
        time: replyTime
      });

      saveMemory();
      addMessage(reply, "assistant", replyTime);

      emitSecurityActivity({
        category: "Assistant",
        type: "assistant.response.completed",
        taskId: activeTaskId,
        severity: "info",
        status: "Completed",
        title: "Assistant response completed",
        detail: "AEVIS generated a response. Message content was not included."
      });
    } catch (error) {
      thinking.remove();

      emitSecurityActivity({
        category: "Error",
        type: "assistant.response.failed",
        taskId: activeTaskId,
        severity: "warning",
        status: "Failed",
        title: "Assistant response failed",
        detail: "An error occurred while generating the assistant response."
      });

      console.error("AEVIS response generation failed:", error);
    } finally {
      sendButton.disabled = false;
      messageInput.focus();
      pendingReplyTimer = null;
      activeTaskId = null;
    }
  }, 1000);
}

// SEND BUTTON

sendButton.addEventListener("click", sendMessage);

// ENTER KEY

messageInput.addEventListener("keydown", function(event) {
  if (event.key === "Enter") {
    sendMessage();
  }
});

// CLEAR CHAT

if (clearChatButton) clearChatButton.addEventListener("click", function() {
  const confirmClear = confirm(
    "Are you sure you want to clear this conversation?"
  );

  if (confirmClear) {
    if (pendingReplyTimer !== null) {
      clearTimeout(pendingReplyTimer);
      pendingReplyTimer = null;

      emitSecurityActivity({
        category: "Assistant",
        type: "assistant.task.cancelled",
        taskId: activeTaskId,
        severity: "info",
        status: "Cancelled",
        title: "Pending assistant response cancelled",
        detail: "The pending response was cancelled because the conversation was cleared."
      });

      activeTaskId = null;
    }

    conversation = [];

    saveMemory();

    chat.innerHTML = "";
    sendButton.disabled = false;
    messageInput.focus();

    emitSecurityActivity({
      category: "Assistant",
      type: "conversation.cleared",
      severity: "info",
      status: "Completed",
      title: "Conversation cleared",
      detail: "The local conversation history was cleared by the user."
    });
  }
});

// SMART GREETING

function updateGreeting() {
  const greetingElement = document.querySelector(".message");
  const hour = new Date().getHours();

  let greeting = "";

  if (hour < 12) {
    greeting = "Good morning!";
  } else if (hour < 17) {
    greeting = "Good afternoon!";
  } else {
    greeting = "Good evening!";
  }

  if (!greetingElement) return;

  if (conversation.length > 0) {
    greetingElement.textContent =
      greeting +
      " Welcome back! I remember our previous conversation. How can I assist you today?";
  } else {
    greetingElement.textContent =
      greeting +
      " I am AEVIS. How can I assist you today?";
  }
}

// SETTINGS PANEL

if (settingsButton && settingsPanel) settingsButton.addEventListener("click", function() {
  settingsPanel.classList.remove("hidden");
  updateMemoryStatus();

  settingsPanel.scrollIntoView({
    behavior: "smooth",
    block: "nearest"
  });
});

if (closeSettingsButton && settingsPanel) closeSettingsButton.addEventListener("click", function() {
  settingsPanel.classList.add("hidden");
});

// APPEARANCE CONTROL

if (themeButton) themeButton.addEventListener("click", function() {
  document.body.classList.toggle("bright-mode");

  if (document.body.classList.contains("bright-mode")) {
    themeButton.textContent = "NORMAL MODE";
  } else {
    themeButton.textContent = "BRIGHT MODE";
  }
});

// REGISTER SERVICE WORKER

if ("serviceWorker" in navigator) {
  window.addEventListener("load", function() {
    navigator.serviceWorker.register("./service-worker.js")
      .then(function() {
        console.log("AEVIS offline system activated.");
      })
      .catch(function(error) {
        console.error("Service worker registration failed:", error);
      });
  });
}

// START AEVIS

loadMemory();
restoreMemory();
updateMemoryStatus();
updateGreeting();

console.log("AEVIS 0.2 - Version 4.0 online.");


// HYBRID WORKSPACE NAVIGATION
(function initWorkspaceNavigation() {
  const navItems = Array.from(document.querySelectorAll(".nav-item[data-screen]"));
  const screens = Array.from(document.querySelectorAll("[data-screen-panel]"));

  function showScreen(name) {
    screens.forEach(screen => {
      const active = screen.dataset.screenPanel === name;
      screen.classList.toggle("active-screen", active);
      screen.setAttribute("aria-hidden", String(!active));
    });
    navItems.forEach(item => {
      const active = item.dataset.screen === name;
      item.classList.toggle("active", active);
      if (active) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    });
    if (name === "memory") {
      const count = document.querySelector("#memoryPageCount");
      if (count) count.textContent = conversation.length;
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  navItems.forEach(item => {
    item.addEventListener("click", () => showScreen(item.dataset.screen));
  });

  document.querySelectorAll("[data-go-screen]").forEach(button => {
    button.addEventListener("click", () => showScreen(button.dataset.goScreen));
  });

  const count = document.querySelector("#memoryPageCount");
  if (count) count.textContent = conversation.length;
})();


// AEVIS top menu, chat history and settings
function renderConversationMenu() {
  const chatsList = document.querySelector("#recentChatsList");
  const projectsList = document.querySelector("#recentProjectsList");
  if (chatsList) {
    chatsList.innerHTML = "";
    const chats = savedChats.slice().sort((a,b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 12);
    if (!chats.length) chatsList.innerHTML = '<p class="recent-empty">No previous chats yet</p>';
    chats.forEach(item => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "recent-chat-item" + (item.id === activeChatId ? " active" : "");
      button.textContent = item.title || "New chat";
      button.title = button.textContent;
      button.addEventListener("click", () => openSavedChat(item.id));
      chatsList.appendChild(button);
    });
  }
  if (projectsList) {
    projectsList.innerHTML = "";
    if (!savedProjects.length) projectsList.innerHTML = '<p class="recent-empty">No projects yet</p>';
    savedProjects.slice().reverse().forEach(project => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "recent-chat-item project-item";
      button.textContent = project.name;
      button.addEventListener("click", () => {
        createNewChat(project.id);
      });
      projectsList.appendChild(button);
    });
  }
}

function openSavedChat(id) {
  document.body.classList.remove("main-menu-active");
  document.body.dataset.aevisScreen = "chat";
  const navigationMenu = document.querySelector("#mainMenu");
  const navigationBackdrop = document.querySelector("#menuBackdrop");
  navigationMenu?.classList.add("hidden");
  navigationBackdrop?.classList.add("hidden");
  navigationBackdrop?.setAttribute("aria-hidden", "true");
  document.querySelector("#menuButton")?.setAttribute("aria-expanded", "false");
  const selected = savedChats.find(item => item.id === id);
  if (!selected) return;
  activeChatId = selected.id;
  conversation = Array.isArray(selected.messages) ? selected.messages.slice() : [];
  localStorage.setItem(ACTIVE_CHAT_KEY, activeChatId);
  restoreMemory();
  const mainChat = document.querySelector("#mainChatScreen");
  const placeholder = document.querySelector("#workspacePlaceholder");
  if (mainChat) mainChat.classList.remove("hidden");
  if (placeholder) placeholder.classList.add("hidden");
  const mainMenuScreen = document.querySelector("#mainMenuScreen");
  if (!document.body.dataset.aevisScreen) document.body.dataset.aevisScreen = document.body.classList.contains("main-menu-active") ? "main" : "chat";
  if (mainMenuScreen) mainMenuScreen.classList.add("hidden");
  const voiceScreen = document.querySelector("#voiceModeScreen");
  if (voiceScreen) voiceScreen.classList.add("hidden");
  renderConversationMenu();
}

function createNewChat(title = "New chat", projectId = null) {
  document.body.classList.remove("main-menu-active");
  document.body.dataset.aevisScreen = "chat";
  const navigationMenu = document.querySelector("#mainMenu");
  const navigationBackdrop = document.querySelector("#menuBackdrop");
  navigationMenu?.classList.add("hidden");
  navigationBackdrop?.classList.add("hidden");
  navigationBackdrop?.setAttribute("aria-hidden", "true");
  document.querySelector("#menuButton")?.setAttribute("aria-expanded", "false");
  if (conversation.length) saveMemory();
  activeChatId = "chat-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2,6);
  conversation = [];
  savedChats.unshift({ id: activeChatId, title: title.trim().slice(0, 50) || "New chat", messages: [], updatedAt: Date.now(), projectId });
  localStorage.setItem(ACTIVE_CHAT_KEY, activeChatId);
  saveMemory();
  restoreMemory();
  const mainChat = document.querySelector("#mainChatScreen");
  const placeholder = document.querySelector("#workspacePlaceholder");
  if (mainChat) mainChat.classList.remove("hidden");
  if (placeholder) placeholder.classList.add("hidden");
  const mainMenuScreen = document.querySelector("#mainMenuScreen");
  if (mainMenuScreen) mainMenuScreen.classList.add("hidden");
  const voiceScreen = document.querySelector("#voiceModeScreen");
  if (voiceScreen) voiceScreen.classList.add("hidden");
  const input = document.querySelector("#messageInput");
  if (input) input.focus();
  renderConversationMenu();
}

(function initAevIsTopNavigation() {
  const menuButton = document.querySelector("#menuButton");
  const mainMenuFixedMoreButton = document.querySelector("#mainMenuFixedMoreButton");
  // Keep the active page identity in sync with the top navigation.
  document.body.dataset.aevisScreen = document.body.dataset.aevisScreen || "chat";
  const menu = document.querySelector("#mainMenu");
  const menuBackdrop = document.querySelector("#menuBackdrop");
  const settingsButton = document.querySelector("#settingsButton");
  const settingsOverlay = document.querySelector("#settingsOverlay");
  const closeSettingsButton = document.querySelector("#closeSettingsButton");
  const themeChoices = Array.from(document.querySelectorAll("[data-theme-choice]"));
  const mainChat = document.querySelector("#mainChatScreen");
  const placeholder = document.querySelector("#workspacePlaceholder");
  const workspaceTitle = document.querySelector("#workspaceTitle");
  const returnToChat = document.querySelector("#returnToChat");
  const newChatButton = document.querySelector("#newChatButton");
  let settingsReturnScreen = "chat";

  function setMenuExpanded(expanded) {
    [menuButton, mainMenuFixedMoreButton].forEach(button => {
      if (button) button.setAttribute("aria-expanded", String(expanded));
    });
  }
  function closeMenu() {
    if (!menu) return;
    menu.classList.add("hidden");
    if (menuBackdrop) {
      menuBackdrop.classList.add("hidden");
      menuBackdrop.setAttribute("aria-hidden", "true");
    }
    setMenuExpanded(false);
  }
  function openMenu() {
    if (!menu) return;
    renderConversationMenu();
    menu.classList.remove("hidden");
    if (menuBackdrop) {
      menuBackdrop.classList.remove("hidden");
      menuBackdrop.setAttribute("aria-hidden", "false");
    }
    setMenuExpanded(true);
  }
  function toggleMenu(event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    if (!menu) return;
    if (menu.classList.contains("hidden")) openMenu();
    else closeMenu();
  }
  function setTheme(theme, save = true) {
    const allowedThemes = ["dark", "light", "blue", "cyan", "red"];
    if (!allowedThemes.includes(theme)) theme = "dark";
    document.body.classList.toggle("aevis-light", theme === "light");
    ["blue", "cyan", "red"].forEach(colour => {
      document.body.classList.toggle("aevis-" + colour, theme === colour);
    });
    themeChoices.forEach(choice => {
      const selected = choice.dataset.themeChoice === theme;
      choice.classList.toggle("selected", selected);
      choice.setAttribute("aria-pressed", String(selected));
    });
    if (save) {
      try { localStorage.setItem("AEVIS_APPEARANCE_THEME", theme); } catch (error) {}
    }
  }

  let savedTheme = "dark";
  try {
    const storedTheme = localStorage.getItem("AEVIS_APPEARANCE_THEME");
    if (["dark", "light", "blue", "cyan", "red"].includes(storedTheme)) savedTheme = storedTheme;
  } catch (error) {}
  setTheme(savedTheme, false);
  renderConversationMenu();

  if (menuButton) menuButton.addEventListener("click", toggleMenu);
  if (mainMenuFixedMoreButton) mainMenuFixedMoreButton.addEventListener("click", toggleMenu);
  if (menuBackdrop) menuBackdrop.addEventListener("click", event => {
    event.stopPropagation();
    closeMenu();
  });
  document.addEventListener("click", event => {
    const target = event.target;
    if (!menu || menu.classList.contains("hidden")) return;
    if (menu.contains(target) ||
        (menuButton && menuButton.contains(target)) ||
        (mainMenuFixedMoreButton && mainMenuFixedMoreButton.contains(target)) ||
        (menuBackdrop && menuBackdrop.contains(target))) return;
    closeMenu();
  });
  const voiceScreen = document.querySelector("#voiceModeScreen");
  const voiceBackButton = document.querySelector("#voiceBackButton");
  const voiceStartButton = document.querySelector("#voiceStartButton");
  const voiceStatus = document.querySelector("#voiceStatus");
  const mainMenuScreen = document.querySelector("#mainMenuScreen");
  function showChatScreen() {
    document.body.classList.remove("main-menu-active");
    document.body.dataset.aevisScreen = "chat";
    if (placeholder) delete placeholder.dataset.workspace;
    if (mainMenuScreen) mainMenuScreen.classList.add("hidden");
    if (mainChat) mainChat.classList.remove("hidden");
    if (placeholder) placeholder.classList.add("hidden");
    if (voiceScreen) voiceScreen.classList.add("hidden");
  }
  function showMainMenuScreen() {
    document.body.classList.add("main-menu-active");
    document.body.dataset.aevisScreen = "main";
    closeMenu();
    if (mainChat) mainChat.classList.add("hidden");
    if (placeholder) placeholder.classList.add("hidden");
    if (voiceScreen) voiceScreen.classList.add("hidden");
    if (settingsOverlay) settingsOverlay.classList.add("hidden");
    if (mainMenuScreen) mainMenuScreen.classList.remove("hidden");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function openSettingsScreen(returnTo) {
    settingsReturnScreen = returnTo || (mainMenuScreen && !mainMenuScreen.classList.contains("hidden") ? "main" : "chat");
    closeMenu();
    document.body.dataset.aevisScreen = "settings";
    if (mainChat) mainChat.classList.add("hidden");
    if (placeholder) placeholder.classList.add("hidden");
    if (voiceScreen) voiceScreen.classList.add("hidden");
    if (mainMenuScreen) mainMenuScreen.classList.add("hidden");
    if (settingsOverlay) settingsOverlay.classList.remove("hidden");
  }
  function closeSettingsScreen() {
    if (settingsOverlay) settingsOverlay.classList.add("hidden");
    if (settingsReturnScreen === "main") showMainMenuScreen();
    else showChatScreen();
  }
  if (new URLSearchParams(window.location.search).get("open") === "menu") {
    showMainMenuScreen();
    // The Main Menu link from Security Gateway is a one-time navigation.
    // Remove the flag so refreshing the page always returns to Chat.
    window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
  } else {
    showChatScreen();
  }
  document.querySelectorAll("[data-destination='main']").forEach(item => item.addEventListener("click", showMainMenuScreen));
  document.querySelectorAll("[data-open-destination]").forEach(item => item.addEventListener("click", () => {
    const destination = item.dataset.openDestination;
    if (destination === "chat") { showChatScreen(); return; }
    if (destination === "voice") {
      document.body.dataset.aevisScreen = "voice";
      if (mainMenuScreen) mainMenuScreen.classList.add("hidden");
      if (mainChat) mainChat.classList.add("hidden");
      if (placeholder) placeholder.classList.add("hidden");
      if (voiceScreen) voiceScreen.classList.remove("hidden");
      if (voiceStatus) voiceStatus.textContent = "Ready to listen";
      return;
    }
    if (destination === "settings") {
      openSettingsScreen("main");
      return;
    }
    if (destination === "security") { window.location.href = "./security.html"; return; }
    const titles = {
      command: "Command Center",
      memory: "Memory Center",
      agents: "Agent Control Center",
      tasks: "Task & Automation Center",
      research: "Research Center"
    };
    if (mainMenuScreen) mainMenuScreen.classList.add("hidden");
    if (mainChat) mainChat.classList.add("hidden");
    if (voiceScreen) voiceScreen.classList.add("hidden");
    if (workspaceTitle) workspaceTitle.textContent = titles[destination] || "AEVIS Workspace";
    document.body.dataset.aevisScreen = destination;
    if (placeholder) {
      placeholder.classList.remove("hidden");
      placeholder.dataset.workspace = destination;
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }));
  document.querySelectorAll("[data-destination='plugins'],[data-destination='customize']").forEach(item => {
    item.addEventListener("click", () => {
      const destination = item.dataset.destination;
      const titles = { plugins: "Plugins", customize: "Customize" };
      closeMenu();
      if (workspaceTitle) workspaceTitle.textContent = titles[destination];
      document.body.dataset.aevisScreen = destination;
      if (placeholder) placeholder.dataset.workspace = destination;
      if (mainChat) mainChat.classList.add("hidden");
      if (mainMenuScreen) mainMenuScreen.classList.add("hidden");
      if (voiceScreen) voiceScreen.classList.add("hidden");
      if (placeholder) placeholder.classList.remove("hidden");
    });
  });
  document.querySelectorAll("[data-destination='voice']").forEach(item => item.addEventListener("click", () => {
    closeMenu();
    document.body.dataset.aevisScreen = "voice";
    if (mainChat) mainChat.classList.add("hidden");
    if (placeholder) placeholder.classList.add("hidden");
    if (voiceScreen) voiceScreen.classList.remove("hidden");
    if (voiceStatus) voiceStatus.textContent = "Ready to listen";
  }));
  if (voiceBackButton) voiceBackButton.addEventListener("click", () => {
    // Return to the chat context with the navigation sidebar open.
    showChatScreen();
    openMenu();
  });
  if (voiceStartButton) voiceStartButton.addEventListener("click", () => {
    if (voiceStatus) voiceStatus.textContent = "Voice service is not connected yet";
  });
  function askForName(kind, onSave) {
    const isProject = kind === "project";
    const overlay = document.createElement("div");
    overlay.className = "name-dialog-overlay";
    overlay.innerHTML = `
      <form class="name-dialog" role="dialog" aria-modal="true" aria-labelledby="nameDialogTitle">
        <div class="name-dialog-mark">${isProject ? "▦" : "✎"}</div>
        <h2 id="nameDialogTitle">${isProject ? "New Project" : "New Chat"}</h2>
        <p>${isProject ? "Give your project a name to get started." : "What would you like to call this chat?"}</p>
        <label for="aevisNameInput">${isProject ? "Project name" : "Chat name"}</label>
        <input id="aevisNameInput" type="text" maxlength="50" placeholder="${isProject ? "Enter project name" : "Enter chat name"}" autocomplete="off" required>
        <div class="name-dialog-actions">
          <button type="button" class="name-dialog-cancel">Cancel</button>
          <button type="submit" class="name-dialog-save">Save</button>
        </div>
      </form>`;
    document.body.appendChild(overlay);
    const form = overlay.querySelector("form");
    const input = overlay.querySelector("input");
    const close = () => overlay.remove();
    overlay.addEventListener("click", event => { if (event.target === overlay) close(); });
    overlay.querySelector(".name-dialog-cancel").addEventListener("click", close);
    form.addEventListener("submit", event => {
      event.preventDefault();
      const name = input.value.trim();
      if (!name) { input.focus(); return; }
      close();
      onSave(name.slice(0, 50));
    });
    input.focus();
  }

  if (newChatButton) newChatButton.addEventListener("click", () => {
    closeMenu();
    askForName("chat", name => createNewChat(name));
  });
  if (returnToChat) returnToChat.addEventListener("click", showMainMenuScreen);
  if (settingsButton && settingsOverlay) settingsButton.addEventListener("click", () => openSettingsScreen("chat"));
  if (closeSettingsButton && settingsOverlay) closeSettingsButton.addEventListener("click", closeSettingsScreen);
  if (settingsOverlay) settingsOverlay.addEventListener("click", event => {
    if (event.target === settingsOverlay) closeSettingsScreen();
  });
  // Settings navigation and locally saved preferences.
  const settingsNavItems = Array.from(document.querySelectorAll("[data-settings-section]"));
  const settingsPanels = Array.from(document.querySelectorAll("[data-settings-panel]"));
  const settingsHeading = document.querySelector("#settingsHeading");
  const settingsDescription = document.querySelector("#settingsDescription");
  const settingsDescriptions = { appearance:["Appearance","Personalize how AEVIS looks on this device."], personalization:["Personalization","Set your assistant identity and response preferences."], language:["Language & Region","Choose language and regional formats."], privacy:["Privacy & Security","Review privacy preferences and protection status."], memory:["Memory","Manage local memory preferences."], notifications:["Notifications","Choose notification preferences."], ai:["AI & Model","Set preferred AI behaviour and model options."], storage:["Data & Storage","Review local storage and data portability."], developer:["Developer Options","Configure experimental and diagnostic preferences."], about:["About AEVIS","Application information and project links."] };
  function showSettingsSection(name) {
    settingsNavItems.forEach(item => { const active=item.dataset.settingsSection===name; item.classList.toggle("active",active); item.setAttribute("aria-current",active?"page":"false"); });
    settingsPanels.forEach(panel => panel.classList.toggle("active",panel.dataset.settingsPanel===name));
    const info=settingsDescriptions[name]||settingsDescriptions.appearance;
    if(settingsHeading) settingsHeading.textContent=info[0];
    if(settingsDescription) settingsDescription.textContent=info[1];
    const content=document.querySelector(".settings-content"); if(content) content.scrollTop=0;
  }
  settingsNavItems.forEach(item => item.addEventListener("click",()=>showSettingsSection(item.dataset.settingsSection)));
  const preferenceControls=Array.from(document.querySelectorAll("[data-setting]"));
  preferenceControls.forEach(control => {
    const key="AEVIS_SETTING_"+control.dataset.setting;
    try { const saved=localStorage.getItem(key); if(saved!==null){if(control.type==="checkbox") control.checked=saved==="true"; else control.value=saved;} } catch(error) {}
    control.addEventListener("change",()=>{try{localStorage.setItem(key,control.type==="checkbox"?String(control.checked):control.value);}catch(error){}});
  });
  const exportSettingsButton=document.querySelector("#exportSettingsButton");
  if(exportSettingsButton) exportSettingsButton.addEventListener("click",()=>{
    const preferences={}; preferenceControls.forEach(control=>{preferences[control.dataset.setting]=control.type==="checkbox"?control.checked:control.value;});
    const blob=new Blob([JSON.stringify({app:"AEVIS",exportedAt:new Date().toISOString(),preferences},null,2)],{type:"application/json"});
    const url=URL.createObjectURL(blob); const link=document.createElement("a"); link.href=url; link.download="aevis-preferences.json"; link.click(); URL.revokeObjectURL(url);
  });
  const settingsStorageUsage=document.querySelector("#settingsStorageUsage");
  function refreshSettingsStorageUsage(){if(!settingsStorageUsage)return;let bytes=0;try{for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);bytes+=(key.length+(localStorage.getItem(key)||"").length)*2;}}catch(error){} settingsStorageUsage.textContent=(bytes/1024).toFixed(1)+" KB estimated local storage";}
  const refreshStorageButton=document.querySelector("#refreshStorageButton"); if(refreshStorageButton) refreshStorageButton.addEventListener("click",refreshSettingsStorageUsage); refreshSettingsStorageUsage();
  const showDiagnosticsButton=document.querySelector("#showDiagnosticsButton"); const settingsDiagnostics=document.querySelector("#settingsDiagnostics");
  if(showDiagnosticsButton&&settingsDiagnostics) showDiagnosticsButton.addEventListener("click",()=>{settingsDiagnostics.textContent=["Language: "+navigator.language,"Online: "+navigator.onLine,"User agent: "+navigator.userAgent,"Service worker supported: "+("serviceWorker" in navigator)].join(String.fromCharCode(10));settingsDiagnostics.classList.toggle("hidden");});
  themeChoices.forEach(choice => choice.addEventListener("click", () => setTheme(choice.dataset.themeChoice)));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      if (settingsOverlay && !settingsOverlay.classList.contains("hidden")) closeSettingsScreen();
      else closeMenu();
    }
  });
})();

// LOCAL ATTACHMENT PICKER (selection and preview only; no upload service connected)
(function initAttachmentPicker() {
  const pickers = {
    photos: document.querySelector("#photoPicker"),
    camera: document.querySelector("#cameraPicker"),
    video: document.querySelector("#videoPicker"),
    files: document.querySelector("#filePicker")
  };
  function renderAttachmentPreview() {
    if (!attachmentPreview) return;
    attachmentPreview.innerHTML = "";
    attachmentPreview.classList.toggle("hidden", selectedAttachments.length === 0);
    selectedAttachments.forEach((file, index) => {
      const chip = document.createElement("div");
      chip.className = "attachment-chip";
      const icon = document.createElement("span");
      icon.className = "attachment-chip-icon";
      icon.textContent = file.type.startsWith("image/") ? "▧" : file.type.startsWith("video/") ? "▶" : "▤";
      const name = document.createElement("span");
      name.className = "attachment-chip-name";
      name.textContent = file.name;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "attachment-remove";
      remove.setAttribute("aria-label", "Remove " + file.name);
      remove.textContent = "×";
      remove.addEventListener("click", () => {
        selectedAttachments.splice(index, 1);
        renderAttachmentPreview();
      });
      chip.append(icon, name, remove);
      attachmentPreview.appendChild(chip);
    });
  }
  if (attachButton && attachMenu) {
    attachButton.addEventListener("click", () => {
      const opening = attachMenu.classList.contains("hidden");
      attachMenu.classList.toggle("hidden", !opening);
      attachButton.setAttribute("aria-expanded", String(opening));
    });
    attachMenu.querySelectorAll("[data-picker]").forEach(item => {
      item.addEventListener("click", () => {
        const picker = pickers[item.dataset.picker];
        attachMenu.classList.add("hidden");
        attachButton.setAttribute("aria-expanded", "false");
        if (picker) picker.click();
      });
    });
    document.addEventListener("click", event => {
      if (!attachMenu.contains(event.target) && !attachButton.contains(event.target)) {
        attachMenu.classList.add("hidden");
        attachButton.setAttribute("aria-expanded", "false");
      }
    });
  }
  Object.values(pickers).forEach(picker => {
    if (!picker) return;
    picker.addEventListener("change", () => {
      Array.from(picker.files || []).forEach(file => selectedAttachments.push(file));
      renderAttachmentPreview();
      picker.value = "";
    });
  });
})();


/* Workspace screens: local, usable MVP modules; no false claims of live AI integration. */
(function initAevisWorkspaceScreens(){
 const screen=document.getElementById("workspaceScreen"),content=document.getElementById("workspaceContent"),chat=document.getElementById("mainChatScreen"),menu=document.getElementById("mainMenuScreen"),voice=document.getElementById("voiceModeScreen"),settings=document.getElementById("settingsOverlay"),back=document.getElementById("workspaceBack");
 if(!screen||!content)return;
 const titles={command:"COMMAND CENTER",memory:"MEMORY CENTER",agents:"AGENT CONTROL CENTER",tasks:"TASKS & AUTOMATION",research:"RESEARCH CENTER",projects:"PROJECTS"};
 const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const read=k=>{try{return JSON.parse(localStorage.getItem("AEVIS_WORKSPACE_"+k)||"[]")}catch(e){return[]}};
 const write=(k,v)=>{try{localStorage.setItem("AEVIS_WORKSPACE_"+k,JSON.stringify(v))}catch(e){alert("Could not save. Browser storage may be full.")}};
 function itemList(items,kind){if(!items.length)return '<div class="ws-empty">Nothing saved here yet. Add your first item above.</div>';return '<div class="ws-list">'+items.map((x,i)=>'<article class="ws-item"><div class="ws-item-main"><b>'+esc(x.title)+'</b>'+(x.detail?'<small>'+esc(x.detail)+'</small>':'')+(x.done!==undefined?'<small>'+(x.done?'Completed':'In progress')+'</small>':'')+'</div>'+(kind==="tasks"?'<button type="button" data-task-toggle="'+i+'" aria-label="Toggle task status">'+(x.done?'↺':'✓')+'</button>':'')+'<button type="button" data-remove="'+kind+'" data-index="'+i+'" aria-label="Delete item">×</button></article>').join("")+'</div>'}
 function render(dest){document.body.dataset.aevisScreen=dest;document.body.classList.remove("main-menu-active");menu?.classList.add("hidden");chat?.classList.add("hidden");voice?.classList.add("hidden");settings?.classList.add("hidden");document.getElementById("workspacePlaceholder")?.classList.add("hidden");screen.classList.remove("hidden");document.getElementById("workspaceBrandTitle").textContent=titles[dest]||"AEVIS WORKSPACE";let body='';
 if(dest==="projects"){const projects=Array.isArray(savedProjects)?savedProjects:[];const projectCards=projects.map(p=>{const count=savedChats.filter(c=>c.projectId===p.id).length;const date=p.createdAt?new Date(p.createdAt).toLocaleDateString():"";return '<button type="button" class="ws-project-card" data-project-open="'+esc(p.id)+'"><span class="ws-project-icon">▣</span><span class="ws-project-copy"><b>'+esc(p.name)+'</b><small>'+count+' '+(count===1?"chat":"chats")+(date?' · Created '+esc(date):'')+'</small></span><strong>→</strong></button>'}).join("");body='<div class="ws-project-heading"><div><p class="ws-eyebrow">YOUR WORKSPACE</p><h1 class="ws-title">Projects</h1><p class="ws-subtitle">All your projects, together in one place.</p></div><button type="button" class="ws-button" id="wsNewProject">＋ New Project</button></div>'+(projectCards?'<div class="ws-project-list">'+projectCards+'</div>':'<div class="ws-empty ws-project-empty">No projects yet. Create your first project to get started.</div>');}
 if(dest==="command"){const tasks=read("tasks"),mem=read("memory"),research=read("research");body='<p class="ws-eyebrow">SYSTEM OVERVIEW</p><h1 class="ws-title">Your command space.</h1><p class="ws-subtitle">A single overview of your AEVIS workspace and its available modules.</p><div class="ws-grid"><article class="ws-card"><p class="ws-eyebrow">TASKS</p><div class="ws-stat">'+tasks.filter(x=>!x.done).length+'</div><h3>Open tasks</h3><p>'+tasks.length+' tasks saved on this device.</p></article><article class="ws-card"><p class="ws-eyebrow">MEMORY</p><div class="ws-stat">'+mem.length+'</div><h3>Saved notes</h3><p>Personal knowledge items stored locally.</p></article><article class="ws-card"><p class="ws-eyebrow">RESEARCH</p><div class="ws-stat">'+research.length+'</div><h3>Research entries</h3><p>Questions and findings saved locally.</p></article><article class="ws-card"><p class="ws-eyebrow">AI CONNECTION</p><div class="ws-status">NOT CONNECTED</div><h3>Assistant engine</h3><p>Live AI reasoning, tools and background agents require backend integration.</p></article></div><div class="ws-actions"><button class="ws-button" data-go="tasks">Open Tasks</button><button class="ws-button secondary" data-go="memory">Open Memory</button><button class="ws-button secondary" data-go="agents">Agent status</button></div>'}
 if(dest==="memory"){const items=read("memory");const history=savedChats.slice().sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0)).slice(0,12);const historyCards=history.map(c=>'<button type="button" class="ws-project-card" data-memory-chat="'+esc(c.id)+'"><span class="ws-project-icon">◷</span><span class="ws-project-copy"><b>'+esc(c.title||"New chat")+'</b><small>'+c.messages.length+' saved messages · '+(c.updatedAt?esc(new Date(c.updatedAt).toLocaleString()):"Saved conversation")+'</small></span><strong>→</strong></button>').join("");body='<p class="ws-eyebrow">LOCAL KNOWLEDGE</p><h1 class="ws-title">Memory Center</h1><p class="ws-subtitle">Review your saved conversations and keep useful notes locally on this device. This is local storage, not an AI long-term memory engine.</p><section class="ws-card"><h3>Conversation History</h3><p>Recent saved chats on this device. Select one to continue the conversation.</p><div class="ws-project-list" style="margin-top:14px">'+(historyCards||'<div class="ws-empty">No saved conversations yet.</div>')+'</div></section><h3 style="margin:24px 0 8px">Personal Notes</h3><form class="ws-form" id="wsMemoryForm"><input name="title" maxlength="90" placeholder="Memory title" required><input name="detail" maxlength="500" placeholder="Useful detail (optional)"><button>Save note</button></form>'+itemList(items,"memory")+'<p class="ws-note">Saved notes and conversations remain in this browser&#39;s local storage. Clearing browser data may remove them. The assistant does not automatically extract facts from conversations yet.</p>'}
 if(dest==="tasks"){const items=read("tasks");body='<p class="ws-eyebrow">PERSONAL PRODUCTIVITY</p><h1 class="ws-title">Tasks & Automation</h1><p class="ws-subtitle">Create and track personal tasks locally. Background automation is not connected.</p><form class="ws-form" id="wsTaskForm"><input name="title" maxlength="100" placeholder="What needs to be done?" required><button>Add task</button></form>'+itemList(items,"tasks")+'<p class="ws-note">Task creation and completion are functional locally. Scheduled reminders and autonomous execution are not connected.</p>'}
 if(dest==="research"){const items=read("research");body='<p class="ws-eyebrow">DISCOVER & ORGANIZE</p><h1 class="ws-title">Research Center</h1><p class="ws-subtitle">Save research questions, links and findings in your local workspace.</p><form class="ws-form" id="wsResearchForm"><input name="title" maxlength="120" placeholder="Research topic or question" required><input name="detail" maxlength="700" placeholder="Finding, source URL or note"><button>Save</button></form>'+itemList(items,"research")+'<p class="ws-note">This is a local research notebook. Web research and source verification will be connected in a later integration.</p>'}
 if(dest==="agents"){const agents=[["Task Planner","Breaks a request into manageable steps."],["Research Agent","Finds and organizes information."],["Coding Agent","Works with code and project files."],["Memory Agent","Retrieves and organizes saved knowledge."],["Execution Agent","Carries out approved actions."],["Security Agent","Checks permissions and potential risks."]];body='<p class="ws-eyebrow">MULTI-AGENT ARCHITECTURE</p><h1 class="ws-title">Agent Control Center</h1><p class="ws-subtitle">Review the specialist-agent architecture and current connection status.</p><div class="ws-grid">'+agents.map(a=>'<article class="ws-card"><div class="ws-status">PLANNED · OFFLINE</div><h3 style="margin-top:12px">'+esc(a[0])+'</h3><p>'+esc(a[1])+'</p></article>').join("")+'</div><p class="ws-note">These are planned specialist roles, not running agents. No agent is currently executing tasks in the background.</p>'}
 content.innerHTML=body;
 }
 function showMain(){screen.classList.add("hidden");document.body.classList.add("main-menu-active");document.body.dataset.aevisScreen="main";menu?.classList.add("hidden");chat?.classList.add("hidden");voice?.classList.add("hidden");settings?.classList.add("hidden");document.getElementById("mainMenuScreen")?.classList.remove("hidden");window.scrollTo({top:0,behavior:"smooth"})}
 back?.addEventListener("click",showMain);
 document.addEventListener("click",e=>{const newProject=e.target.closest("#wsNewProject");if(newProject){const name=window.prompt("Enter project name");if(name&&name.trim()){const project={id:"project-"+Date.now().toString(36),name:name.trim().slice(0,50),createdAt:Date.now()};savedProjects.push(project);try{localStorage.setItem(PROJECTS_KEY,JSON.stringify(savedProjects))}catch(error){alert("Could not save project. Browser storage may be full.");savedProjects.pop()}render("projects")}return}const memoryChat=e.target.closest("[data-memory-chat]");if(memoryChat){openSavedChat(memoryChat.dataset.memoryChat);screen.classList.add("hidden");return}const projectOpen=e.target.closest("[data-project-open]");if(projectOpen){const project=savedProjects.find(p=>p.id===projectOpen.dataset.projectOpen);if(project){const existing=savedChats.find(c=>c.projectId===project.id);if(existing){activeChatId=existing.id;conversation=Array.isArray(existing.messages)?existing.messages.slice():[];localStorage.setItem(ACTIVE_CHAT_KEY,activeChatId);saveMemory();restoreMemory();screen.classList.add("hidden");chat?.classList.remove("hidden");document.body.dataset.aevisScreen="chat";document.body.classList.remove("main-menu-active");}else{screen.classList.add("hidden");createNewChat(project.name,project.id)}}return}const go=e.target.closest("[data-go]");if(go){render(go.dataset.go);return}const del=e.target.closest("[data-remove]");if(del){const k=del.dataset.remove,arr=read(k);arr.splice(Number(del.dataset.index),1);write(k,arr);render(document.body.dataset.aevisScreen);return}const toggle=e.target.closest("[data-task-toggle]");if(toggle){const arr=read("tasks"),i=Number(toggle.dataset.taskToggle);if(arr[i])arr[i].done=!arr[i].done;write("tasks",arr);render("tasks")}});
 document.addEventListener("submit",e=>{const forms={wsMemoryForm:"memory",wsTaskForm:"tasks",wsResearchForm:"research"};const kind=forms[e.target.id];if(!kind)return;e.preventDefault();const data=new FormData(e.target),title=String(data.get("title")||"").trim();if(!title)return;const arr=read(kind),item={id:Date.now(),title,detail:String(data.get("detail")||"").trim()};if(kind==="tasks")item.done=false;arr.unshift(item);write(kind,arr);render(kind)});
 document.querySelectorAll('[data-destination="projects"]').forEach(target=>target.addEventListener("click",()=>{menu?.classList.add("hidden");document.getElementById("menuBackdrop")?.classList.add("hidden");render("projects");window.scrollTo({top:0,behavior:"smooth"})}));
 document.querySelectorAll("[data-open-destination]").forEach(target=>target.addEventListener("click",()=>{const dest=target.dataset.openDestination;if(!["command","memory","agents","tasks","research","projects","chat","voice","settings","security"].includes(dest))return;if(dest==="security"){window.location.href="./security.html";return}if(dest==="settings"){return}if(dest==="chat"){screen.classList.add("hidden");document.body.classList.remove("main-menu-active");document.body.dataset.aevisScreen="chat";menu?.classList.add("hidden");voice?.classList.add("hidden");chat?.classList.remove("hidden");return}if(dest==="voice"){screen.classList.add("hidden");document.body.classList.remove("main-menu-active");document.body.dataset.aevisScreen="voice";menu?.classList.add("hidden");chat?.classList.add("hidden");voice?.classList.remove("hidden");return}render(dest);window.scrollTo({top:0,behavior:"smooth"})}));
})();
