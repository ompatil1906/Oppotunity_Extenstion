# Opportunity Extension

A Chrome Manifest V3 extension that reads the current job/application page, tailors your LaTeX resume against the job description, drafts answers for detected application questions, and provides a JD-aware chatbot.

## What it does

- Captures the active tab's visible text, full rendered page text, headings, URL, and likely application questions.
- Supports OpenAI, Groq, and Gemini with separate API keys and model selection.
- Uses your saved LaTeX resume and personal profile notes to generate a tailored resume `.tex`.
- Drafts paste-ready answers for questions detected on the current screen.
- Provides a chatbot grounded in your resume, profile, and the current job description.
- Keeps settings local in `chrome.storage.local`.

## Setup

1. Open Chrome and go to `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this folder:
   `/Users/ompatil/.codex/worktrees/4e00/Oppotunity_Extenstion`
5. Open the extension options page.
6. Choose OpenAI, Groq, or Gemini.
7. Add the API key for that provider, choose or refresh the model list, then add your current LaTeX resume and profile/background notes.

## Use

1. Open a job description or application page.
2. Click the extension icon to open the side panel.
3. Click **Analyze Page**.
4. Review the tailored LaTeX, application answers, and use the chatbot for JD-specific questions.

## Notes

- The extension is designed to optimize truthful fit. It should not invent experience, dates, degrees, employers, certifications, or metrics.
- API calls are made directly from your browser to the selected provider using the API key you save locally.
- Some sites block extension scripts. If extraction fails, reload the page and click the extension icon again.
