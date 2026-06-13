export const DEFAULT_SETTINGS = {
  apiKey: "",
  model: "gpt-4.1-mini",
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

export async function getSettings() {
  if (!hasChromeStorage()) {
    return readFallback(FALLBACK_SETTINGS_KEY, DEFAULT_SETTINGS);
  }

  return chrome.storage.local.get(DEFAULT_SETTINGS);
}

export async function saveSettings(settings) {
  const nextSettings = {
    ...DEFAULT_SETTINGS,
    ...settings,
    temperature: Number(settings.temperature ?? DEFAULT_SETTINGS.temperature)
  };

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
  return Boolean(
    settings?.apiKey?.trim() &&
    settings?.resumeLatex?.trim() &&
    settings?.profileInfo?.trim()
  );
}
