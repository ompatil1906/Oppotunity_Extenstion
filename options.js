import { clearAppState, getSettings, saveSettings } from "./src/storage.js";

const form = document.getElementById("settingsForm");
const statusText = document.getElementById("statusText");
const clearStateButton = document.getElementById("clearStateButton");

const fields = {
  apiKey: document.getElementById("apiKey"),
  model: document.getElementById("model"),
  temperature: document.getElementById("temperature"),
  resumeLatex: document.getElementById("resumeLatex"),
  profileInfo: document.getElementById("profileInfo"),
  extraInstructions: document.getElementById("extraInstructions")
};

function setStatus(message) {
  statusText.textContent = message;
}

function readForm() {
  return {
    apiKey: fields.apiKey.value.trim(),
    model: fields.model.value.trim() || "gpt-4.1-mini",
    temperature: Number(fields.temperature.value || 0.25),
    resumeLatex: fields.resumeLatex.value,
    profileInfo: fields.profileInfo.value,
    extraInstructions: fields.extraInstructions.value
  };
}

async function loadSettings() {
  const settings = await getSettings();

  fields.apiKey.value = settings.apiKey || "";
  fields.model.value = settings.model || "gpt-4.1-mini";
  fields.temperature.value = String(settings.temperature ?? 0.25);
  fields.resumeLatex.value = settings.resumeLatex || "";
  fields.profileInfo.value = settings.profileInfo || "";
  fields.extraInstructions.value = settings.extraInstructions || "";
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  await saveSettings(readForm());
  setStatus("Settings saved.");
});

clearStateButton.addEventListener("click", async () => {
  await clearAppState();
  setStatus("Generated output cleared.");
});

loadSettings();
