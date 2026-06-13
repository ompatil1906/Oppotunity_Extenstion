import { getActiveProvider, getAppState, getSettings, saveAppState, settingsAreReady } from "./src/storage.js";
import { chatWithContext, generateApplicationKit } from "./src/openai.js";

const state = {
  settings: null,
  snapshot: null,
  analysis: null,
  chatHistory: []
};

const elements = {
  optionsButton: document.getElementById("optionsButton"),
  setupWarning: document.getElementById("setupWarning"),
  analyzeButton: document.getElementById("analyzeButton"),
  refreshButton: document.getElementById("refreshButton"),
  statusText: document.getElementById("statusText"),
  providerName: document.getElementById("providerName"),
  providerModel: document.getElementById("providerModel"),
  tabTitle: document.getElementById("tabTitle"),
  tabUrl: document.getElementById("tabUrl"),
  snapshotPanel: document.getElementById("snapshotPanel"),
  questionCount: document.getElementById("questionCount"),
  detectedQuestions: document.getElementById("detectedQuestions"),
  resumeOutput: document.getElementById("resumeOutput"),
  answersOutput: document.getElementById("answersOutput"),
  copyResumeButton: document.getElementById("copyResumeButton"),
  downloadResumeButton: document.getElementById("downloadResumeButton"),
  copyAnswersButton: document.getElementById("copyAnswersButton"),
  chatMessages: document.getElementById("chatMessages"),
  chatForm: document.getElementById("chatForm"),
  chatInput: document.getElementById("chatInput"),
  sendChatButton: document.getElementById("sendChatButton")
};

function setStatus(message) {
  elements.statusText.textContent = message;
}

function openOptionsPage() {
  if (typeof chrome !== "undefined" && chrome.runtime?.openOptionsPage) {
    chrome.runtime.openOptionsPage();
    return;
  }

  window.location.href = "options.html";
}

function setBusy(isBusy, message = "") {
  elements.analyzeButton.disabled = isBusy;
  elements.refreshButton.disabled = isBusy;
  elements.sendChatButton.disabled = isBusy;
  if (message) {
    setStatus(message);
  }
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function currentTabUrlIsInjectable(url) {
  return /^https?:\/\//i.test(url || "");
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    throw new Error("No active browser tab found.");
  }

  if (!currentTabUrlIsInjectable(tab.url)) {
    throw new Error("Open a normal http or https job page before analyzing.");
  }

  return tab;
}

async function sendSnapshotMessage(tabId) {
  return chrome.tabs.sendMessage(tabId, { type: "OPP_COLLECT_SNAPSHOT" });
}

async function collectCurrentTabSnapshot() {
  const tab = await getActiveTab();
  let response = null;

  try {
    response = await sendSnapshotMessage(tab.id);
  } catch (_error) {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"]
    });
    response = await sendSnapshotMessage(tab.id);
  }

  if (!response?.ok) {
    throw new Error(response?.error || "Could not read the current page.");
  }

  return {
    ...response.snapshot,
    browserTab: {
      id: tab.id,
      title: tab.title,
      url: tab.url
    }
  };
}

function renderSettingsStatus() {
  const ready = settingsAreReady(state.settings);
  const provider = getActiveProvider(state.settings);

  elements.providerName.textContent = provider.label;
  elements.providerModel.textContent = provider.model || provider.defaultModel;
  elements.setupWarning.hidden = ready;
}

function renderSnapshot() {
  const snapshot = state.snapshot;

  if (!snapshot) {
    elements.tabTitle.textContent = "No page captured yet";
    elements.tabUrl.textContent = "";
    elements.snapshotPanel.hidden = true;
    return;
  }

  elements.tabTitle.textContent = snapshot.likelyJob?.title || snapshot.title || snapshot.browserTab?.title || "Current page";
  elements.tabUrl.textContent = snapshot.url || snapshot.browserTab?.url || "";

  const questions = Array.isArray(snapshot.questions) ? snapshot.questions : [];
  elements.snapshotPanel.hidden = false;
  elements.questionCount.textContent = String(questions.length);

  if (!questions.length) {
    elements.detectedQuestions.innerHTML = '<div class="empty-state">No questions detected on the visible page.</div>';
    return;
  }

  elements.detectedQuestions.innerHTML = questions
    .slice(0, 8)
    .map((item) => {
      const visibility = item.visibleOnScreen ? "visible" : "page";
      const required = item.required ? "required" : "optional";
      return `
        <div class="question-item">
          ${escapeHtml(item.question)}
          <small>${escapeHtml(item.type)} · ${visibility} · ${required}</small>
        </div>
      `;
    })
    .join("");
}

function answerText(answer) {
  const missing = answer.needs_user_input && answer.missing_info
    ? `\nMissing info: ${answer.missing_info}`
    : "";

  return [
    `Q: ${answer.question}`,
    `A: ${answer.answer}${missing}`
  ].join("\n");
}

function renderAnalysis() {
  const analysis = state.analysis;
  elements.resumeOutput.value = analysis?.tailored_resume_latex || "";

  const answers = Array.isArray(analysis?.answers) ? analysis.answers : [];
  if (!answers.length) {
    elements.answersOutput.className = "answers-list empty-state";
    elements.answersOutput.textContent = "No answers generated yet.";
    return;
  }

  elements.answersOutput.className = "answers-list";
  elements.answersOutput.innerHTML = answers
    .map((answer) => {
      const needsInput = answer.needs_user_input ? " needs-input" : "";
      const confidence = answer.confidence || "medium";
      const missing = answer.needs_user_input && answer.missing_info
        ? `<span class="answer-meta">Missing info: ${escapeHtml(answer.missing_info)}</span>`
        : "";
      const why = answer.why_this_works
        ? `<span class="answer-meta">${escapeHtml(answer.why_this_works)}</span>`
        : "";

      return `
        <article class="answer-item${needsInput}">
          <h3>${escapeHtml(answer.question)}</h3>
          <p>${escapeHtml(answer.answer)}</p>
          <span class="answer-meta">Confidence: ${escapeHtml(confidence)}</span>
          ${missing}
          ${why}
        </article>
      `;
    })
    .join("");
}

function renderChat() {
  if (!state.chatHistory.length) {
    elements.chatMessages.innerHTML = '<div class="empty-state">Ask about the JD, fit, keywords, or a specific application answer.</div>';
    return;
  }

  elements.chatMessages.innerHTML = state.chatHistory
    .map((message) => `<div class="chat-bubble ${message.role}">${escapeHtml(message.content)}</div>`)
    .join("");
  elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;
}

function renderAll() {
  renderSettingsStatus();
  renderSnapshot();
  renderAnalysis();
  renderChat();
}

async function refreshSettings() {
  state.settings = await getSettings();
  renderSettingsStatus();
}

async function refreshSnapshot() {
  setBusy(true, "Reading the current page...");
  state.snapshot = await collectCurrentTabSnapshot();
  await saveAppState({ lastSnapshot: state.snapshot });
  renderSnapshot();
  setStatus("Snapshot refreshed.");
  setBusy(false);
}

async function analyzeCurrentPage() {
  try {
    await refreshSettings();

    if (!settingsAreReady(state.settings)) {
      openOptionsPage();
      setStatus("Add settings first, then analyze the page.");
      return;
    }

    setBusy(true, "Reading the page and preparing the job context...");
    state.snapshot = await collectCurrentTabSnapshot();
    renderSnapshot();
    await saveAppState({ lastSnapshot: state.snapshot });

    setBusy(true, "Generating tailored resume and answers...");
    state.analysis = await generateApplicationKit(state.settings, state.snapshot);
    state.chatHistory = [];
    await saveAppState({
      lastSnapshot: state.snapshot,
      lastAnalysis: state.analysis,
      chatHistory: state.chatHistory
    });
    renderAnalysis();
    renderChat();
    setStatus("Application kit generated.");
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error));
  } finally {
    setBusy(false);
  }
}

async function copyText(value, successMessage) {
  const text = String(value || "").trim();
  if (!text) {
    setStatus("Nothing to copy yet.");
    return;
  }

  await navigator.clipboard.writeText(text);
  setStatus(successMessage);
}

function downloadResume() {
  const value = elements.resumeOutput.value.trim();
  if (!value) {
    setStatus("No tailored LaTeX to download yet.");
    return;
  }

  const blob = new Blob([value], { type: "application/x-tex" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "tailored-resume.tex";
  link.click();
  URL.revokeObjectURL(url);
  setStatus("Downloaded tailored-resume.tex.");
}

async function sendChatMessage(event) {
  event.preventDefault();

  const message = elements.chatInput.value.trim();
  if (!message) {
    return;
  }

  try {
    await refreshSettings();

    if (!settingsAreReady(state.settings)) {
      openOptionsPage();
      setStatus("Add settings first, then chat.");
      return;
    }

    if (!state.snapshot) {
      setBusy(true, "Reading the current page before chat...");
      state.snapshot = await collectCurrentTabSnapshot();
      await saveAppState({ lastSnapshot: state.snapshot });
      renderSnapshot();
    }

    elements.chatInput.value = "";
    state.chatHistory.push({ role: "user", content: message });
    renderChat();
    setBusy(true, "Thinking through the JD context...");

    const answer = await chatWithContext(
      state.settings,
      state.snapshot,
      state.analysis,
      state.chatHistory.slice(0, -1),
      message
    );

    state.chatHistory.push({ role: "assistant", content: answer });
    await saveAppState({ chatHistory: state.chatHistory });
    renderChat();
    setStatus("Chat updated.");
  } catch (error) {
    state.chatHistory.push({
      role: "assistant",
      content: error instanceof Error ? error.message : String(error)
    });
    renderChat();
    setStatus("Chat request failed.");
  } finally {
    setBusy(false);
  }
}

function bindTabs() {
  for (const button of document.querySelectorAll(".tab-button")) {
    button.addEventListener("click", () => {
      for (const tab of document.querySelectorAll(".tab-button")) {
        tab.classList.toggle("active", tab === button);
      }

      for (const panel of document.querySelectorAll(".panel")) {
        panel.classList.toggle("active", panel.id === button.dataset.panel);
      }
    });
  }
}

async function loadInitialState() {
  state.settings = await getSettings();
  const appState = await getAppState();
  state.snapshot = appState.lastSnapshot;
  state.analysis = appState.lastAnalysis;
  state.chatHistory = Array.isArray(appState.chatHistory) ? appState.chatHistory : [];
  renderAll();
}

elements.optionsButton.addEventListener("click", openOptionsPage);
elements.analyzeButton.addEventListener("click", analyzeCurrentPage);
elements.refreshButton.addEventListener("click", async () => {
  try {
    await refreshSnapshot();
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error));
    setBusy(false);
  }
});
elements.copyResumeButton.addEventListener("click", () => copyText(elements.resumeOutput.value, "Tailored LaTeX copied."));
elements.downloadResumeButton.addEventListener("click", downloadResume);
elements.copyAnswersButton.addEventListener("click", () => {
  const answers = Array.isArray(state.analysis?.answers) ? state.analysis.answers : [];
  return copyText(answers.map(answerText).join("\n\n"), "Application answers copied.");
});
elements.chatForm.addEventListener("submit", sendChatMessage);

bindTabs();
loadInitialState();
