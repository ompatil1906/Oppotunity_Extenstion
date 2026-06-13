const CHAT_COMPLETIONS_URL = "https://api.openai.com/v1/chat/completions";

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

function readableApiError(data, fallback) {
  return data?.error?.message || data?.message || fallback;
}

export async function callOpenAI(settings, messages, options = {}) {
  const apiKey = settings?.apiKey?.trim();

  if (!apiKey) {
    throw new Error("Add your OpenAI API key in extension options first.");
  }

  const body = {
    model: settings.model || "gpt-4.1-mini",
    messages,
    temperature: Number(settings.temperature ?? 0.25)
  };

  if (options.json) {
    body.response_format = { type: "json_object" };
  }

  const response = await fetch(CHAT_COMPLETIONS_URL, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });

  let data = null;
  try {
    data = await response.json();
  } catch (_error) {
    data = null;
  }

  if (!response.ok) {
    throw new Error(readableApiError(data, `OpenAI request failed with ${response.status}.`));
  }

  return extractTextFromChatCompletion(data);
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
  const raw = await callOpenAI(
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

  return callOpenAI(settings, messages);
}
