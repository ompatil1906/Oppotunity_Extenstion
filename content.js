(() => {
  if (window.__opportunityExtensionContentLoaded) {
    return;
  }

  window.__opportunityExtensionContentLoaded = true;

  const SKIPPED_TAGS = new Set([
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "SVG",
    "CANVAS",
    "IFRAME",
    "OBJECT",
    "VIDEO",
    "AUDIO"
  ]);

  function normalizeWhitespace(value) {
    return String(value || "")
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function trimText(value, maxLength) {
    const text = normalizeWhitespace(value);

    if (text.length <= maxLength) {
      return text;
    }

    const clipped = text.slice(0, maxLength);
    const lastBreak = Math.max(clipped.lastIndexOf("\n"), clipped.lastIndexOf(". "), clipped.lastIndexOf(" "));
    return `${clipped.slice(0, Math.max(lastBreak, maxLength - 200)).trim()}\n[Truncated]`;
  }

  function uniqueLines(value, maxLength) {
    const seen = new Set();
    const lines = normalizeWhitespace(value)
      .split("\n")
      .map((line) => normalizeWhitespace(line))
      .filter((line) => line.length > 1);
    const deduped = [];

    for (const line of lines) {
      const key = line.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(line);
      }
    }

    return trimText(deduped.join("\n"), maxLength);
  }

  function rectIntersectsViewport(rect) {
    const width = window.innerWidth || document.documentElement.clientWidth;
    const height = window.innerHeight || document.documentElement.clientHeight;

    return rect.bottom > 0 && rect.right > 0 && rect.left < width && rect.top < height;
  }

  function hasVisibleRect(element, viewportOnly) {
    const rects = Array.from(element.getClientRects());

    return rects.some((rect) => {
      const hasArea = rect.width > 0 && rect.height > 0;
      return hasArea && (!viewportOnly || rectIntersectsViewport(rect));
    });
  }

  function elementIsVisible(element, viewportOnly = false) {
    if (!element || element.nodeType !== Node.ELEMENT_NODE) {
      return false;
    }

    for (let current = element; current && current !== document.documentElement; current = current.parentElement) {
      if (SKIPPED_TAGS.has(current.tagName)) {
        return false;
      }

      const style = window.getComputedStyle(current);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.contentVisibility === "hidden" ||
        Number(style.opacity) === 0
      ) {
        return false;
      }
    }

    return hasVisibleRect(element, viewportOnly);
  }

  function collectViewportText(maxLength = 18000) {
    const walker = document.createTreeWalker(
      document.body || document.documentElement,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          const parent = node.parentElement;
          const text = normalizeWhitespace(node.nodeValue);

          if (!parent || text.length < 2 || !elementIsVisible(parent, true)) {
            return NodeFilter.FILTER_REJECT;
          }

          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    const chunks = [];
    let current = walker.nextNode();

    while (current) {
      chunks.push(current.nodeValue);
      if (chunks.join("\n").length > maxLength * 1.2) {
        break;
      }
      current = walker.nextNode();
    }

    return uniqueLines(chunks.join("\n"), maxLength);
  }

  function readMeta(name) {
    const selectors = [
      `meta[name="${name}"]`,
      `meta[property="${name}"]`,
      `meta[property="og:${name}"]`
    ];

    for (const selector of selectors) {
      const element = document.querySelector(selector);
      const content = element?.getAttribute("content");
      if (content) {
        return normalizeWhitespace(content);
      }
    }

    return "";
  }

  function textFromSelector(selector, maxItems = 8) {
    return Array.from(document.querySelectorAll(selector))
      .filter((element) => elementIsVisible(element))
      .slice(0, maxItems)
      .map((element) => normalizeWhitespace(element.innerText || element.textContent))
      .filter(Boolean);
  }

  function findLikelyJobInfo() {
    const titleSelectors = [
      "h1",
      "[data-testid*='job-title' i]",
      "[class*='job-title' i]",
      "[class*='jobTitle' i]",
      "[id*='job-title' i]"
    ];
    const companySelectors = [
      "[data-testid*='company' i]",
      "[class*='company' i]",
      "[class*='employer' i]",
      "[class*='organization' i]",
      "[itemprop='hiringOrganization']"
    ];

    const headings = textFromSelector("h1, h2, h3", 16);
    const title = titleSelectors.map((selector) => textFromSelector(selector, 3)[0]).find(Boolean) || document.title;
    const company = companySelectors.map((selector) => textFromSelector(selector, 3)[0]).find(Boolean) || "";

    return {
      title: trimText(title, 240),
      company: trimText(company, 180),
      headings,
      metaDescription: trimText(readMeta("description"), 1000)
    };
  }

  function cssEscape(value) {
    if (window.CSS?.escape) {
      return window.CSS.escape(value);
    }

    return String(value).replace(/"/g, '\\"');
  }

  function accessibleTextFromIds(ids) {
    return ids
      .split(/\s+/)
      .map((id) => document.getElementById(id))
      .filter(Boolean)
      .map((element) => normalizeWhitespace(element.innerText || element.textContent))
      .filter(Boolean)
      .join(" ");
  }

  function nearbyText(field) {
    const pieces = [];
    const previous = field.previousElementSibling;
    const parent = field.parentElement;
    const container = field.closest("fieldset, label, li, section, article, div");

    if (previous) {
      pieces.push(previous.innerText || previous.textContent || "");
    }

    if (parent && parent !== container) {
      pieces.push(parent.innerText || parent.textContent || "");
    }

    if (container) {
      pieces.push(container.innerText || container.textContent || "");
    }

    return pieces.map((piece) => normalizeWhitespace(piece)).filter(Boolean);
  }

  function labelForField(field) {
    const pieces = [];
    const id = field.getAttribute("id");
    const ariaLabel = field.getAttribute("aria-label");
    const ariaLabelledBy = field.getAttribute("aria-labelledby");
    const placeholder = field.getAttribute("placeholder");
    const name = field.getAttribute("name");
    const closestLabel = field.closest("label");

    if (id) {
      const explicitLabel = document.querySelector(`label[for="${cssEscape(id)}"]`);
      if (explicitLabel) {
        pieces.push(explicitLabel.innerText || explicitLabel.textContent || "");
      }
    }

    if (closestLabel) {
      pieces.push(closestLabel.innerText || closestLabel.textContent || "");
    }

    if (ariaLabelledBy) {
      pieces.push(accessibleTextFromIds(ariaLabelledBy));
    }

    pieces.push(ariaLabel || "", placeholder || "", name || "", ...nearbyText(field));

    function labelScore(value) {
      const text = normalizeWhitespace(value);
      const startsLikeQuestion = /^(why|what|how|when|where|which|who|tell|describe|explain|are you|do you|will you|can you|have you|please)\b/i.test(text);
      const readableLength = text.length >= 8 && text.length <= 240;

      return (
        Number(text.includes("?")) * 1000 +
        Number(startsLikeQuestion) * 500 +
        Number(readableLength) * 250 -
        text.length / 5
      );
    }

    const best = pieces
      .map((piece) => normalizeWhitespace(piece))
      .filter(Boolean)
      .sort((a, b) => labelScore(b) - labelScore(a))[0];

    return trimText(best || "", 700);
  }

  function fieldType(field) {
    if (field.tagName === "TEXTAREA") {
      return "textarea";
    }

    if (field.tagName === "SELECT") {
      return "select";
    }

    if (field.isContentEditable) {
      return "contenteditable";
    }

    return field.getAttribute("type") || "text";
  }

  function collectFieldQuestions() {
    const fields = Array.from(
      document.querySelectorAll("input:not([type='hidden']), textarea, select, [contenteditable='true']")
    );
    const seen = new Set();
    const questions = [];

    for (const field of fields) {
      if (!elementIsVisible(field)) {
        continue;
      }

      const label = labelForField(field);
      const normalized = normalizeWhitespace(label || field.getAttribute("name") || field.getAttribute("id"));
      const key = normalized.toLowerCase();

      if (!normalized || seen.has(key)) {
        continue;
      }

      seen.add(key);

      const options = field.tagName === "SELECT"
        ? Array.from(field.options).map((option) => normalizeWhitespace(option.text)).filter(Boolean).slice(0, 12)
        : [];

      questions.push({
        question: normalized,
        type: fieldType(field),
        required: Boolean(field.required || field.getAttribute("aria-required") === "true"),
        visibleOnScreen: hasVisibleRect(field, true),
        options
      });
    }

    return questions.slice(0, 35);
  }

  function collectQuestionLikeLines(visibleText) {
    const questionStarters = /^(why|what|how|when|where|which|who|tell|describe|explain|are you|do you|will you|can you|have you|please)\b/i;
    const seen = new Set();
    const questions = [];

    for (const line of visibleText.split("\n")) {
      const text = normalizeWhitespace(line);
      const key = text.toLowerCase();

      if (
        text.length > 8 &&
        text.length < 500 &&
        !seen.has(key) &&
        (text.endsWith("?") || questionStarters.test(text))
      ) {
        seen.add(key);
        questions.push({
          question: text,
          type: "visible-text",
          required: false,
          visibleOnScreen: true,
          options: []
        });
      }
    }

    return questions.slice(0, 25);
  }

  function mergeQuestions(fieldQuestions, textQuestions) {
    const seen = new Set();
    const merged = [];

    for (const question of [...fieldQuestions, ...textQuestions]) {
      const key = question.question.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (!key || seen.has(key)) {
        continue;
      }

      seen.add(key);
      merged.push(question);
    }

    return merged.slice(0, 45);
  }

  function collectSnapshot() {
    const visibleText = collectViewportText();
    const pageText = uniqueLines(document.body?.innerText || document.documentElement.innerText || "", 55000);
    const fieldQuestions = collectFieldQuestions();
    const textQuestions = collectQuestionLikeLines(visibleText);

    return {
      capturedAt: new Date().toISOString(),
      url: window.location.href,
      title: document.title,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        scrollX: window.scrollX,
        scrollY: window.scrollY
      },
      likelyJob: findLikelyJobInfo(),
      visibleText,
      pageText,
      questions: mergeQuestions(fieldQuestions, textQuestions)
    };
  }

  window.__opportunityExtensionCollectSnapshot = collectSnapshot;

  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message?.type !== "OPP_COLLECT_SNAPSHOT") {
        return false;
      }

      try {
        sendResponse({ ok: true, snapshot: collectSnapshot() });
      } catch (error) {
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : String(error)
        });
      }

      return false;
    });
  }
})();
