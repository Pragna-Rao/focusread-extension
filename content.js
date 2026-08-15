// FocusRead content script — injected only after an explicit user action.
(function () {
  if (window.__focusReadInjected) return;
  window.__focusReadInjected = true;

  let active = false;
  let settings = null;
  let utterance = null;
  let requestId = 0;
  let paragraphs = [];
  let currentIndex = -1;
  let panelEl = null;

  const SELECTOR = "p, li, blockquote, article h1, article h2, article h3, main h1, main h2, main h3";

  function collectParagraphs() {
    const nodes = Array.from(document.querySelectorAll(SELECTOR));
    return nodes.filter((el) => {
      if (!el.isConnected) return false;
      const txt = (el.innerText || "").trim();
      if (txt.length < 40) return false;
      if (el.closest("nav, footer, aside, header")) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width < 100 || rect.height < 10) return false;
      return true;
    });
  }

  function markParagraphs() {
    paragraphs = collectParagraphs();
    paragraphs.forEach((el, idx) => {
      el.classList.add("fr-clickable");
      el.dataset.frIdx = String(idx);
    });
  }

  function unmarkParagraphs() {
    paragraphs.forEach((el) => {
      el.classList.remove("fr-clickable", "fr-active");
      delete el.dataset.frIdx;
    });
    paragraphs = [];
  }

  function ensurePanel() {
    if (panelEl) return panelEl;
    panelEl = document.createElement("div");
    panelEl.id = "fr-panel";
    panelEl.innerHTML = `
      <div class="fr-panel-hdr" role="dialog" aria-label="FocusRead controls">
        <div class="fr-logo">FR</div>
        <div class="fr-title-wrap">
          <div class="fr-title">FocusRead</div>
          <div class="fr-sub" id="fr-status">Click any highlighted paragraph to start</div>
        </div>
        <button class="fr-close" id="fr-close" type="button" aria-label="Close">×</button>
      </div>
      <div class="fr-body">
        <div class="fr-section">
          <div class="fr-section-lbl">Now reading</div>
          <div class="fr-now" id="fr-now">—</div>
        </div>
        <div class="fr-section">
          <div class="fr-section-lbl">Study summary</div>
          <div class="fr-summary" id="fr-summary">Nothing yet. Click a paragraph.</div>
        </div>
        <div class="fr-controls">
          <button class="fr-btn" id="fr-prev" type="button">◀ Prev</button>
          <button class="fr-btn fr-btn-primary" id="fr-toggle" type="button">Pause</button>
          <button class="fr-btn" id="fr-next" type="button">Next ▶</button>
        </div>
      </div>
    `;
    document.documentElement.appendChild(panelEl);

    panelEl.querySelector("#fr-close").addEventListener("click", stop);
    panelEl.querySelector("#fr-toggle").addEventListener("click", togglePlayPause);
    panelEl.querySelector("#fr-prev").addEventListener("click", () => jump(-1));
    panelEl.querySelector("#fr-next").addEventListener("click", () => jump(1));
    return panelEl;
  }

  function setStatus(msg) {
    const s = panelEl?.querySelector("#fr-status");
    if (s) s.textContent = msg;
  }

  function setNow(text) {
    const n = panelEl?.querySelector("#fr-now");
    if (n) n.textContent = text ? (text.length > 220 ? text.slice(0, 220) + "…" : text) : "—";
  }

  function setSummary(text, opts = {}) {
    const el = panelEl?.querySelector("#fr-summary");
    if (!el) return;
    el.textContent = text;
    el.classList.toggle("fr-loading", Boolean(opts.loading));
    el.classList.toggle("fr-err", Boolean(opts.error));
  }

  function highlightIndex(idx) {
    paragraphs.forEach((el, i) => el.classList.toggle("fr-active", i === idx));
    const el = paragraphs[idx];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  function collectFromIndex(startIdx) {
    // Aggregate paragraphs from startIdx onwards, capped at 3500 chars for TTS
    const parts = [];
    let len = 0;
    const indices = [];
    for (let i = startIdx; i < paragraphs.length; i++) {
      const t = paragraphs[i].innerText.trim();
      if (len + t.length > 3500) break;
      parts.push(t);
      indices.push(i);
      len += t.length;
    }
    return { text: parts.join("\n\n"), indices };
  }

  function createStudySummary(text) {
    const cleaned = text.replace(/\s+/g, " ").trim();
    const sentences = cleaned.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [];
    const meaningful = sentences.map((sentence, index) => ({
      index,
      text: sentence.trim(),
    })).filter(({ text }) => text.length > 30);
    if (!meaningful.length) return "No study summary could be created from this selection.";

    const stopWords = new Set("a an and are as at be been but by for from had has have if in into is it its of on or that the their this to was were will with you your".split(" "));
    const words = cleaned.toLowerCase().match(/[a-z0-9][a-z0-9'-]*/g) || [];
    const frequency = new Map();
    words.forEach((word) => {
      if (word.length > 2 && !stopWords.has(word)) frequency.set(word, (frequency.get(word) || 0) + 1);
    });
    const selected = meaningful
      .map((sentence) => {
        const terms = sentence.text.toLowerCase().match(/[a-z0-9][a-z0-9'-]*/g) || [];
        const score = terms.reduce((total, term) => total + (frequency.get(term) || 0), 0) / Math.max(terms.length, 1);
        return { ...sentence, score };
      })
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, Math.min(3, meaningful.length))
      .sort((a, b) => a.index - b.index);
    return selected.map(({ text }) => `• ${text}`).join("\n");
  }

  function cancelSpeech() {
    requestId += 1;
    window.speechSynthesis.cancel();
    utterance = null;
  }

  function speak(text, id) {
    const nextUtterance = new SpeechSynthesisUtterance(text);
    const selectedVoice = settings.voice && window.speechSynthesis
      .getVoices()
      .find((voice) => voice.name === settings.voice);
    if (selectedVoice) nextUtterance.voice = selectedVoice;
    nextUtterance.rate = Math.max(0.5, Math.min(2, Number(settings.speed) || 1));
    nextUtterance.onstart = () => {
      if (id !== requestId || utterance !== nextUtterance) return;
      setStatus("Reading aloud");
      const btn = panelEl?.querySelector("#fr-toggle");
      if (btn) btn.textContent = "Pause";
    };
    nextUtterance.onend = () => {
      if (id !== requestId || utterance !== nextUtterance) return;
      setStatus("Finished. Click another paragraph or Next.");
      const btn = panelEl?.querySelector("#fr-toggle");
      if (btn) btn.textContent = "Play";
      utterance = null;
    };
    nextUtterance.onerror = (event) => {
      if (id !== requestId || utterance !== nextUtterance || event.error === "canceled") return;
      setStatus("Voice failed. Try another system voice.");
      const btn = panelEl?.querySelector("#fr-toggle");
      if (btn) btn.textContent = "Play";
      utterance = null;
    };
    utterance = nextUtterance;
    window.speechSynthesis.speak(nextUtterance);
  }

  function startFrom(idx) {
    if (!active) return;
    cancelSpeech();
    const id = requestId;
    currentIndex = idx;
    ensurePanel();
    highlightIndex(idx);

    const { text: readText, indices } = collectFromIndex(idx);
    setNow(readText);

    const wantsRead = settings.mode === "read_summary" || settings.mode === "read_only";
    const wantsSummary = settings.mode === "read_summary" || settings.mode === "summary_only";

    if (wantsSummary) {
      setSummary(createStudySummary(readText));
    } else {
      setSummary("Reading-only mode — study summary disabled.");
    }

    if (wantsRead) {
      setStatus("Starting voice…");
      speak(readText, id);
    } else {
      setStatus("Summary-only mode");
    }
  }

  function togglePlayPause() {
    if (!utterance) return;
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      setStatus("Reading aloud");
      const btn = panelEl?.querySelector("#fr-toggle");
      if (btn) btn.textContent = "Pause";
    } else {
      window.speechSynthesis.pause();
      setStatus("Paused");
      const btn = panelEl?.querySelector("#fr-toggle");
      if (btn) btn.textContent = "Play";
    }
  }

  function jump(delta) {
    if (currentIndex < 0) return;
    const next = Math.max(0, Math.min(paragraphs.length - 1, currentIndex + delta));
    if (next !== currentIndex) startFrom(next);
  }

  function onClickCapture(e) {
    if (!active) return;
    const target = e.target.closest("[data-fr-idx]");
    if (!target) return;
    if (e.target.closest("#fr-panel")) return;
    e.preventDefault();
    e.stopPropagation();
    const idx = parseInt(target.dataset.frIdx, 10);
    if (!Number.isNaN(idx)) startFrom(idx);
  }

  function activate(_settings) {
    settings = _settings;
    if (!active) {
      active = true;
      markParagraphs();
      document.addEventListener("click", onClickCapture, true);
    } else {
      // Re-scan in case DOM changed
      unmarkParagraphs();
      markParagraphs();
    }
    ensurePanel();
    setStatus("Ready — click any highlighted paragraph");
  }

  function stop() {
    active = false;
    cancelSpeech();
    unmarkParagraphs();
    document.removeEventListener("click", onClickCapture, true);
    if (panelEl) {
      panelEl.remove();
      panelEl = null;
    }
    currentIndex = -1;
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "FR_PING") {
      sendResponse({ ready: true });
      return;
    }
    if (msg?.type === "FR_ACTIVATE") activate(msg.settings);
    else if (msg?.type === "FR_STOP") stop();
  });
})();
