import { getActiveProvider } from "./storage.js";

const CHAT_COMPLETION_ENDPOINTS = {
  openai: "https://api.openai.com/v1/chat/completions",
  groq: "https://api.groq.com/openai/v1/chat/completions"
};

const MODEL_LIST_ENDPOINTS = {
  openai: "https://api.openai.com/v1/models",
  groq: "https://api.groq.com/openai/v1/models",
  gemini: "https://generativelanguage.googleapis.com/v1beta/models"
};

function truncate(value, maxLength) {
  const text = String(value || "").trim();

  if (text.length <= maxLength) {
    return text;
  }

  return `${text.slice(0, maxLength).trim()}\n[Truncated]`;
}

function compactSnapshot(snapshot) {
  return {
    capturedAt: snapshot?.capturedAt,
    url: snapshot?.url,
    title: snapshot?.title,
    likelyJob: snapshot?.likelyJob,
    viewport: snapshot?.viewport,
    visibleText: truncate(snapshot?.visibleText, 16000),
    pageText: truncate(snapshot?.pageText, 42000),
    questions: Array.isArray(snapshot?.questions) ? snapshot.questions.slice(0, 45) : []
  };
}

function extractTextFromChatCompletion(data) {
  return data?.choices?.[0]?.message?.content || "";
}

function extractTextFromGemini(data) {
  return (data?.candidates?.[0]?.content?.parts || [])
    .map((part) => part.text || "")
    .join("")
    .trim();
}

function readableApiError(data, fallback) {
  return data?.error?.message || data?.message || fallback;
}

function requireProviderCredentials(settings) {
  const provider = getActiveProvider(settings);
  const apiKey = provider?.apiKey?.trim();
  const model = provider?.model?.trim();

  if (!apiKey) {
    throw new Error(`Add your ${provider.label} API key in extension options first.`);
  }

  if (!model) {
    throw new Error(`Choose a ${provider.label} model in extension options first.`);
  }

  return {
    ...provider,
    apiKey,
    model
  };
}

function readTemperature(settings) {
  return Number(settings.temperature ?? 0.25);
}

async function postJson(url, headers, body, providerLabel) {
  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body)
  });

  let data = null;
  try {
    data = await response.json();
  } catch (_error) {
    data = null;
  }

  if (!response.ok) {
    throw new Error(readableApiError(data, `${providerLabel} request failed with ${response.status}.`));
  }

  return data;
}

async function callChatCompletions(settings, messages, options = {}) {
  const provider = requireProviderCredentials(settings);
  const body = {
    model: provider.model,
    messages,
    temperature: readTemperature(settings)
  };

  if (options.json && provider.id === "openai") {
    body.response_format = { type: "json_object" };
  }

  const data = await postJson(
    CHAT_COMPLETION_ENDPOINTS[provider.id],
    {
      "Authorization": `Bearer ${provider.apiKey}`,
      "Content-Type": "application/json"
    },
    body,
    provider.label
  );

  return extractTextFromChatCompletion(data);
}

function normalizeGeminiModel(model) {
  return String(model || "").replace(/^models\//, "");
}

function messagesToGemini(messages) {
  const systemText = messages
    .filter((message) => message.role === "system")
    .map((message) => String(message.content || ""))
    .filter(Boolean)
    .join("\n\n");
  const contents = messages
    .filter((message) => message.role !== "system")
    .map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: String(message.content || "") }]
    }))
    .filter((content) => content.parts[0].text.trim());

  return {
    systemText,
    contents: contents.length ? contents : [{ role: "user", parts: [{ text: "" }] }]
  };
}

async function callGemini(settings, messages, options = {}) {
  const provider = requireProviderCredentials(settings);
  const { systemText, contents } = messagesToGemini(messages);
  const model = normalizeGeminiModel(provider.model);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(provider.apiKey)}`;
  const generationConfig = {
    temperature: readTemperature(settings)
  };

  if (options.json) {
    generationConfig.response_mime_type = "application/json";
  }

  const body = {
    contents,
    generationConfig
  };

  if (systemText) {
    body.system_instruction = {
      parts: [{ text: systemText }]
    };
  }

  const data = await postJson(
    url,
    { "Content-Type": "application/json" },
    body,
    provider.label
  );

  return extractTextFromGemini(data);
}

export async function callModel(settings, messages, options = {}) {
  const provider = getActiveProvider(settings);

  if (provider.id === "gemini") {
    return callGemini(settings, messages, options);
  }

  return callChatCompletions(settings, messages, options);
}

export async function callOpenAI(settings, messages, options = {}) {
  return callModel(settings, messages, options);
}

export function parseJsonResponse(text) {
  const cleanText = String(text || "")
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();

  try {
    return JSON.parse(cleanText);
  } catch (_error) {
    const firstBrace = cleanText.indexOf("{");
    const lastBrace = cleanText.lastIndexOf("}");

    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(cleanText.slice(firstBrace, lastBrace + 1));
    }

    throw new Error("The model returned text instead of valid JSON.");
  }
}

function applicationSystemPrompt() {
  return [
    "You are an expert resume strategist, technical recruiter, and application coach.",
    "Your job is to tailor the user's LaTeX resume and answer application questions using only truthful information from the resume, profile notes, and job page.",
    "Do not fabricate employers, titles, dates, degrees, certifications, skills, locations, work authorization, salary, availability, metrics, or project details.",
    "If a strong answer needs information that is not provided, write the best safe answer and mark needs_user_input true with a short missing_info note.",
    "Optimize for ATS matching, recruiter scan speed, concrete impact, relevant keywords, and role-specific positioning.",
    "Keep LaTeX valid. Preserve the user's overall resume structure unless a targeted rewrite clearly improves relevance.",
    "Return only valid JSON. No markdown fences."
  ].join(" ");
}

function applicationUserPrompt(settings, snapshot) {
  const payload = {
    current_resume_latex: truncate(settings.resumeLatex, 60000),
    profile_info_about_user: truncate(settings.profileInfo, 35000),
    user_tailoring_rules: truncate(settings.extraInstructions, 12000),
    current_page_snapshot: compactSnapshot(snapshot)
  };

  return [
    "Create a complete application kit for the current role.",
    "JSON shape:",
    "{",
    '  "role_summary": {',
    '    "job_title": "string",',
    '    "company": "string",',
    '    "fit_summary": "2-4 sentences",',
    '    "priority_keywords": ["keyword"],',
    '    "resume_strategy": ["specific truthful change"]',
    "  },",
    '  "tailored_resume_latex": "complete LaTeX resume code",',
    '  "answers": [',
    "    {",
    '      "question": "exact or cleaned question from screen",',
    '      "answer": "paste-ready first-person answer",',
    '      "confidence": "high|medium|low",',
    '      "needs_user_input": false,',
    '      "missing_info": "",',
    '      "why_this_works": "short rationale"',
    "    }",
    "  ],",
    '  "chat_seed": "brief context summary for future chat"',
    "}",
    "For the answers array, prioritize questions visible on screen and form fields from current_page_snapshot.questions.",
    "Use concise, natural answers. For yes/no eligibility questions, answer only when the user's profile clearly supports it; otherwise mark needs_user_input true.",
    "Input:",
    JSON.stringify(payload)
  ].join("\n");
}

export async function generateApplicationKit(settings, snapshot) {
  const raw = await callModel(
    settings,
    [
      { role: "system", content: applicationSystemPrompt() },
      { role: "user", content: applicationUserPrompt(settings, snapshot) }
    ],
    { json: true }
  );

  const parsed = parseJsonResponse(raw);

  return {
    role_summary: parsed.role_summary || {},
    tailored_resume_latex: parsed.tailored_resume_latex || "",
    answers: Array.isArray(parsed.answers) ? parsed.answers : [],
    chat_seed: parsed.chat_seed || "",
    raw
  };
}

function chatSystemPrompt() {
  return [
    "You are a job-application assistant grounded in the user's resume, profile, and the current job description.",
    "Answer directly and helpfully.",
    "Do not invent facts. If information is missing, say what is missing and propose a safe next step.",
    "When drafting application text, write in first person and keep it ready to paste."
  ].join(" ");
}

function chatContext(settings, snapshot, analysis) {
  return JSON.stringify({
    current_resume_latex: truncate(settings.resumeLatex, 50000),
    profile_info_about_user: truncate(settings.profileInfo, 30000),
    user_tailoring_rules: truncate(settings.extraInstructions, 10000),
    current_page_snapshot: compactSnapshot(snapshot),
    latest_analysis: {
      role_summary: analysis?.role_summary || null,
      answers: Array.isArray(analysis?.answers) ? analysis.answers : [],
      chat_seed: analysis?.chat_seed || ""
    }
  });
}

export async function chatWithContext(settings, snapshot, analysis, history, userMessage) {
  const safeHistory = Array.isArray(history) ? history.slice(-10) : [];
  const messages = [
    { role: "system", content: chatSystemPrompt() },
    {
      role: "user",
      content: `Context for this job application:\n${chatContext(settings, snapshot, analysis)}`
    },
    ...safeHistory.map((message) => ({
      role: message.role === "assistant" ? "assistant" : "user",
      content: String(message.content || "")
    })),
    { role: "user", content: userMessage }
  ];

  return callModel(settings, messages);
}

async function fetchJson(url, headers, providerLabel) {
  const response = await fetch(url, { headers });
  let data = null;

  try {
    data = await response.json();
  } catch (_error) {
    data = null;
  }

  if (!response.ok) {
    throw new Error(readableApiError(data, `${providerLabel} model list failed with ${response.status}.`));
  }

  return data;
}

function sortModelIds(modelIds) {
  return Array.from(new Set(modelIds.filter(Boolean).map(String))).sort((a, b) => a.localeCompare(b));
}

function openAiModelIds(data) {
  const ids = (data?.data || []).map((model) => model.id);
  const likelyChatModels = ids.filter((id) => /^(gpt-|o\d|chatgpt-|codex-)/i.test(id));
  return sortModelIds(likelyChatModels.length ? likelyChatModels : ids);
}

function groqModelIds(data) {
  return sortModelIds((data?.data || []).map((model) => model.id));
}

function geminiModelIds(data) {
  return sortModelIds(
    (data?.models || [])
      .filter((model) => (model.supportedGenerationMethods || []).includes("generateContent"))
      .map((model) => model.baseModelId || String(model.name || "").replace(/^models\//, ""))
  );
}

export async function fetchProviderModels(providerId, apiKey) {
  const cleanKey = String(apiKey || "").trim();

  if (!cleanKey) {
    throw new Error("Enter an API key before refreshing models.");
  }

  if (providerId === "gemini") {
    const url = `${MODEL_LIST_ENDPOINTS.gemini}?key=${encodeURIComponent(cleanKey)}`;
    return geminiModelIds(await fetchJson(url, {}, "Gemini"));
  }

  if (providerId === "groq") {
    const data = await fetchJson(
      MODEL_LIST_ENDPOINTS.groq,
      { "Authorization": `Bearer ${cleanKey}`, "Content-Type": "application/json" },
      "Groq"
    );
    return groqModelIds(data);
  }

  const data = await fetchJson(
    MODEL_LIST_ENDPOINTS.openai,
    { "Authorization": `Bearer ${cleanKey}`, "Content-Type": "application/json" },
    "OpenAI"
  );
  return openAiModelIds(data);
}
