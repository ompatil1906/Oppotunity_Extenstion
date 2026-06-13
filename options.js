import {
  PROVIDER_IDS,
  clearAppState,
  getProviderModelOptions,
  getProviderPreset,
  getSettings,
  normalizeSettings,
  saveSettings
} from "./src/storage.js";
import { fetchProviderModels } from "./src/openai.js";

const form = document.getElementById("settingsForm");
const statusText = document.getElementById("statusText");
const clearStateButton = document.getElementById("clearStateButton");
const refreshModelsButton = document.getElementById("refreshModelsButton");
const modelSourceNote = document.getElementById("modelSourceNote");
const apiKeyLabel = document.getElementById("apiKeyLabel");

const providerInputs = Array.from(document.querySelectorAll("input[name='provider']"));

const fields = {
  apiKey: document.getElementById("apiKey"),
  modelSelect: document.getElementById("modelSelect"),
  customModel: document.getElementById("customModel"),
  temperature: document.getElementById("temperature"),
  resumeLatex: document.getElementById("resumeLatex"),
  profileInfo: document.getElementById("profileInfo"),
  extraInstructions: document.getElementById("extraInstructions")
};

let currentSettings = normalizeSettings();
let activeProvider = currentSettings.provider;

function setStatus(message) {
  statusText.textContent = message;
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function providerConfig(providerId = activeProvider) {
  return currentSettings.providers[providerId];
}

function readActiveModel() {
  return fields.customModel.value.trim() || fields.modelSelect.value.trim() || getProviderPreset(activeProvider).defaultModel;
}

function saveActiveProviderFields() {
  currentSettings.providers[activeProvider] = {
    ...providerConfig(),
    apiKey: fields.apiKey.value.trim(),
    model: readActiveModel()
  };
}

function renderProviderCards() {
  for (const input of providerInputs) {
    const selected = input.value === activeProvider;
    input.checked = selected;
    input.closest(".provider-card")?.classList.toggle("active", selected);
  }
}

function renderModelSelect() {
  const options = getProviderModelOptions(currentSettings, activeProvider);
  const selectedModel = providerConfig().model || getProviderPreset(activeProvider).defaultModel;

  fields.modelSelect.innerHTML = options
    .map((model) => `<option value="${escapeHtml(model)}">${escapeHtml(model)}</option>`)
    .join("");

  if (options.includes(selectedModel)) {
    fields.modelSelect.value = selectedModel;
    fields.customModel.value = "";
  } else {
    fields.modelSelect.value = options[0] || "";
    fields.customModel.value = selectedModel;
  }

  const fetchedCount = providerConfig().models?.length || 0;
  modelSourceNote.textContent = fetchedCount
    ? `${fetchedCount} fetched models saved for ${getProviderPreset(activeProvider).label}.`
    : `Showing presets for ${getProviderPreset(activeProvider).label}.`;
}

function renderProviderControls() {
  const preset = getProviderPreset(activeProvider);
  const config = providerConfig();

  apiKeyLabel.textContent = preset.apiKeyLabel;
  fields.apiKey.placeholder = preset.apiKeyPlaceholder;
  fields.apiKey.value = config.apiKey || "";
  renderModelSelect();
  renderProviderCards();
}

function renderStaticFields() {
  fields.temperature.value = String(currentSettings.temperature ?? 0.25);
  fields.resumeLatex.value = currentSettings.resumeLatex || "";
  fields.profileInfo.value = currentSettings.profileInfo || "";
  fields.extraInstructions.value = currentSettings.extraInstructions || "";
}

function readForm() {
  saveActiveProviderFields();

  return normalizeSettings({
    ...currentSettings,
    provider: activeProvider,
    temperature: Number(fields.temperature.value || 0.25),
    resumeLatex: fields.resumeLatex.value,
    profileInfo: fields.profileInfo.value,
    extraInstructions: fields.extraInstructions.value
  });
}

function switchProvider(providerId) {
  if (!PROVIDER_IDS.includes(providerId) || providerId === activeProvider) {
    return;
  }

  saveActiveProviderFields();
  activeProvider = providerId;
  currentSettings.provider = providerId;
  renderProviderControls();
  setStatus(`${getProviderPreset(providerId).label} selected.`);
}

async function loadSettings() {
  currentSettings = await getSettings();
  activeProvider = currentSettings.provider;
  renderProviderControls();
  renderStaticFields();
}

async function refreshProviderModels() {
  try {
    saveActiveProviderFields();
    refreshModelsButton.disabled = true;
    setStatus(`Refreshing ${getProviderPreset(activeProvider).label} models...`);

    const modelIds = await fetchProviderModels(activeProvider, providerConfig().apiKey);
    if (!modelIds.length) {
      throw new Error("No compatible text models were returned.");
    }

    currentSettings.providers[activeProvider] = {
      ...providerConfig(),
      models: modelIds,
      model: modelIds.includes(providerConfig().model) ? providerConfig().model : modelIds[0]
    };

    renderModelSelect();
    setStatus(`Loaded ${modelIds.length} ${getProviderPreset(activeProvider).label} models.`);
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error));
  } finally {
    refreshModelsButton.disabled = false;
  }
}

for (const input of providerInputs) {
  input.addEventListener("change", () => switchProvider(input.value));
}

fields.modelSelect.addEventListener("change", () => {
  fields.customModel.value = "";
  saveActiveProviderFields();
});

fields.customModel.addEventListener("input", () => {
  saveActiveProviderFields();
});

fields.apiKey.addEventListener("input", () => {
  currentSettings.providers[activeProvider] = {
    ...providerConfig(),
    apiKey: fields.apiKey.value.trim()
  };
});

refreshModelsButton.addEventListener("click", refreshProviderModels);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  currentSettings = await saveSettings(readForm());
  activeProvider = currentSettings.provider;
  renderProviderControls();
  setStatus("Settings saved.");
});

clearStateButton.addEventListener("click", async () => {
  await clearAppState();
  setStatus("Generated output cleared.");
});

loadSettings();
