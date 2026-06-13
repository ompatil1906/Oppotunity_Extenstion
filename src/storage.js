export const PROVIDER_PRESETS = {
  openai: {
    id: "openai",
    label: "OpenAI",
    shortLabel: "OpenAI",
    apiKeyLabel: "OpenAI API Key",
    apiKeyPlaceholder: "sk-...",
    defaultModel: "gpt-4.1-mini",
    models: ["gpt-4.1-mini", "gpt-4.1", "gpt-4o-mini"]
  },
  groq: {
    id: "groq",
    label: "Groq",
    shortLabel: "Groq",
    apiKeyLabel: "Groq API Key",
    apiKeyPlaceholder: "gsk_...",
    defaultModel: "llama-3.3-70b-versatile",
    models: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "openai/gpt-oss-20b"]
  },
  gemini: {
    id: "gemini",
    label: "Gemini",
    shortLabel: "Gemini",
    apiKeyLabel: "Gemini API Key",
    apiKeyPlaceholder: "AIza...",
    defaultModel: "gemini-2.5-flash",
    models: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"]
  }
};

export const PROVIDER_IDS = Object.keys(PROVIDER_PRESETS);

export const DEFAULT_SETTINGS = {
  provider: "openai",
  providers: {
    openai: {
      apiKey: "",
      model: PROVIDER_PRESETS.openai.defaultModel,
      models: []
    },
    groq: {
      apiKey: "",
      model: PROVIDER_PRESETS.groq.defaultModel,
      models: []
    },
    gemini: {
      apiKey: "",
      model: PROVIDER_PRESETS.gemini.defaultModel,
      models: []
    }
  },
  resumeLatex: "",
  profileInfo: "",
  extraInstructions: "",
  temperature: 0.25
};

export const DEFAULT_APP_STATE = {
  lastSnapshot: null,
  lastAnalysis: null,
  chatHistory: [],
  updatedAt: null
};

const FALLBACK_SETTINGS_KEY = "opportunity-extension-settings";
const FALLBACK_APP_STATE_KEY = "opportunity-extension-state";

function hasChromeStorage() {
  return typeof chrome !== "undefined" && Boolean(chrome.storage?.local);
}

function readFallback(key, defaultValue) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? { ...defaultValue, ...JSON.parse(raw) } : defaultValue;
  } catch (_error) {
    return defaultValue;
  }
}

function writeFallback(key, value) {
  window.localStorage.setItem(key, JSON.stringify(value));
}

function normalizeProviderConfig(providerId, settings) {
  const preset = PROVIDER_PRESETS[providerId];
  const providerSettings = settings?.providers?.[providerId] || {};
  const legacyApiKey = providerId === "openai" ? settings?.apiKey : "";
  const legacyModel = providerId === "openai" ? settings?.model : "";
  const models = Array.isArray(providerSettings.models)
    ? providerSettings.models.filter(Boolean).map(String)
    : [];

  return {
    apiKey: String(providerSettings.apiKey || legacyApiKey || ""),
    model: String(providerSettings.model || legacyModel || preset.defaultModel),
    models
  };
}

export function normalizeSettings(settings = {}) {
  const provider = PROVIDER_IDS.includes(settings.provider) ? settings.provider : DEFAULT_SETTINGS.provider;
  const providers = PROVIDER_IDS.reduce((accumulator, providerId) => {
    accumulator[providerId] = normalizeProviderConfig(providerId, settings);
    return accumulator;
  }, {});

  return {
    ...DEFAULT_SETTINGS,
    ...settings,
    provider,
    providers,
    temperature: Number(settings.temperature ?? DEFAULT_SETTINGS.temperature)
  };
}

export function getProviderPreset(providerId) {
  return PROVIDER_PRESETS[PROVIDER_PRESETS[providerId] ? providerId : DEFAULT_SETTINGS.provider];
}

export function getActiveProvider(settings = {}) {
  const normalized = normalizeSettings(settings);
  const preset = getProviderPreset(normalized.provider);

  return {
    ...preset,
    ...normalized.providers[normalized.provider]
  };
}

export function getProviderModelOptions(settings = {}, providerId = settings.provider) {
  const normalized = normalizeSettings(settings);
  const preset = getProviderPreset(providerId);
  const savedModels = normalized.providers[preset.id]?.models || [];
  const currentModel = normalized.providers[preset.id]?.model || preset.defaultModel;

  return Array.from(new Set([currentModel, ...savedModels, ...preset.models].filter(Boolean)));
}

export async function getSettings() {
  let settings;

  if (!hasChromeStorage()) {
    settings = readFallback(FALLBACK_SETTINGS_KEY, DEFAULT_SETTINGS);
    return normalizeSettings(settings);
  }

  settings = await chrome.storage.local.get(DEFAULT_SETTINGS);
  return normalizeSettings(settings);
}

export async function saveSettings(settings) {
  const nextSettings = normalizeSettings(settings);

  if (!hasChromeStorage()) {
    writeFallback(FALLBACK_SETTINGS_KEY, nextSettings);
    return nextSettings;
  }

  await chrome.storage.local.set(nextSettings);
  return nextSettings;
}

export async function getAppState() {
  if (!hasChromeStorage()) {
    return readFallback(FALLBACK_APP_STATE_KEY, DEFAULT_APP_STATE);
  }

  const { appState } = await chrome.storage.local.get({ appState: DEFAULT_APP_STATE });
  return {
    ...DEFAULT_APP_STATE,
    ...appState
  };
}

export async function saveAppState(patch) {
  const current = await getAppState();
  const nextState = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString()
  };

  if (!hasChromeStorage()) {
    writeFallback(FALLBACK_APP_STATE_KEY, nextState);
    return nextState;
  }

  await chrome.storage.local.set({ appState: nextState });
  return nextState;
}

export async function clearAppState() {
  if (!hasChromeStorage()) {
    writeFallback(FALLBACK_APP_STATE_KEY, DEFAULT_APP_STATE);
    return;
  }

  await chrome.storage.local.set({ appState: DEFAULT_APP_STATE });
}

export function settingsAreReady(settings) {
  const activeProvider = getActiveProvider(settings);

  return Boolean(
    activeProvider?.apiKey?.trim() &&
    activeProvider?.model?.trim() &&
    settings?.resumeLatex?.trim() &&
    settings?.profileInfo?.trim()
  );
}
