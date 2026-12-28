/**
 * SaveDock Frontend Application
 * Universal Link Downloader — Bilingual (English & Urdu RTL), AdSense-Ready
 */
(function () {
  "use strict";

  const CFG = window.SAVEDOCK_CONFIG || { brandName: "SaveDock", adsense: { enabled: false, slots: {} } };
  const I18N = window.SAVEDOCK_I18N;
  const HISTORY_KEY = "savedock_recent_links_v1";
  const LANG_KEY = "savedock_lang_v1";

  const state = {
    lang: localStorage.getItem(LANG_KEY) === "ur" ? "ur" : "en",
    route: normalizeRoute(window.location.pathname),
    loading: false,
    error: null,
    result: null,
    videoTab: "video",
    imgPreset: "original",
    imgMaxWidth: 0,
    imgFormat: "original",
    imgQuality: 90,
    customFilename: "",
    history: loadHistory(),
    toastTimer: null,
  };

  function normalizeRoute(path) {
    const clean = (path || "/").replace(/\/+$/, "") || "/";
    if (["/about", "/privacy", "/terms", "/dmca", "/contact"].includes(clean)) {
      return clean;
    }
    return "/";
  }

  function t(key) {
    return (I18N[state.lang] && I18N[state.lang][key]) ?? I18N.en[key] ?? key;
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function loadHistory() {
    try {
      const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
      return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
    } catch {
      return [];
    }
  }

  function saveHistoryItem(url, title, type) {
    const clean = String(url || "").trim();
    if (!clean) return;
    const filtered = state.history.filter((i) => i.url !== clean);
    filtered.unshift({ url: clean, title: (title || clean).slice(0, 56), type: type || "file" });
    state.history = filtered.slice(0, 6);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(state.history));
    } catch {
      // Ignore storage quota errors
    }
    renderHistory();
  }

  function clearHistory() {
    state.history = [];
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch {}
    renderHistory();
  }

  function showToast(message) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
  }

  function applyDirection() {
    const isUrdu = state.lang === "ur";
    document.documentElement.lang = isUrdu ? "ur" : "en";
    document.documentElement.dir = isUrdu ? "rtl" : "ltr";
    document.querySelectorAll(".lang-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.lang === state.lang);
    });
  }

  function buildDownloadUrl(params) {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    });
    return `/api/download?${qs.toString()}`;
  }

  function triggerDownload(url) {
    const a = document.createElement("a");
    a.href = url;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast(t("downloadingToast"));
  }

  function renderIcon(type) {
    if (type === "video") {
      return `<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 4 20 12 6 20 6 4"/></svg>`;
    }
    if (type === "audio") {
      return `<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`;
    }
    if (type === "image") {
      return `<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/></svg>`;
    }
    if (type === "archive") {
      return `<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="5" rx="1"/><path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/></svg>`;
    }
    return `<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>`;
  }

  function renderAdSlot(slotKey) {
    const adCfg = CFG.adsense || {};
    const slotId = (adCfg.slots && adCfg.slots[slotKey]) || "";
    if (adCfg.enabled && adCfg.clientId && slotId) {
      return `
        <div class="ad-slot-wrapper container">
          <span class="ad-label">${escapeHtml(t("adLabel"))}</span>
          <div class="ad-frame ad-live">
            <ins class="adsbygoogle"
              style="display:block;width:100%"
              data-ad-client="${escapeHtml(adCfg.clientId)}"
              data-ad-slot="${escapeHtml(slotId)}"
              data-ad-format="auto"
              data-full-width-responsive="true"></ins>
          </div>
        </div>
      `;
    }
    return `
      <div class="ad-slot-wrapper container">
        <span class="ad-label">${escapeHtml(t("adLabel"))}</span>
        <div class="ad-frame">
          <div class="ad-frame-placeholder">
            <strong>${escapeHtml(t("adPlaceholderTitle"))}</strong>
            <span>${escapeHtml(t("adPlaceholderSub"))}</span>
          </div>
        </div>
      </div>
    `;
  }

  function activateAdsenseUnits() {
    const adCfg = CFG.adsense || {};
    if (!adCfg.enabled || !adCfg.clientId) return;
    if (!document.querySelector('script[data-savedock-adsense]')) {
      const s = document.createElement("script");
      s.async = true;
      s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(adCfg.clientId)}`;
      s.crossOrigin = "anonymous";
      s.dataset.savedockAdsense = "1";
      document.head.appendChild(s);
    }
    document.querySelectorAll("ins.adsbygoogle").forEach((ins) => {
      if (!ins.dataset.filled) {
        ins.dataset.filled = "1";
        try {
          (window.adsbygoogle = window.adsbygoogle || []).push({});
        } catch {}
      }
    });
  }

  function renderHeaderText() {
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
  }

  function renderHome() {
    const dict = I18N[state.lang];
    const main = document.getElementById("app-main");
    main.innerHTML = `
      <section class="hero">
        <div class="container">
          <h1 class="hero-title">${escapeHtml(dict.heroTitle)}</h1>
          <p class="hero-subtitle">${escapeHtml(dict.heroSubtitle)}</p>

          <div class="downloader-shell">
            <form id="url-form" class="url-form" novalidate>
              <svg class="url-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
              </svg>
              <label for="url-input" class="sr-only">${escapeHtml(dict.urlPlaceholder)}</label>
              <input
                id="url-input"
                type="url"
                class="url-input"
                autocomplete="off"
                spellcheck="false"
                placeholder="${escapeHtml(dict.urlPlaceholder)}"
              />
              <button type="button" id="clear-btn" class="input-icon-btn btn-clear" title="Clear" aria-label="Clear URL" hidden>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
              <button type="button" id="paste-btn" class="input-icon-btn" aria-label="${escapeHtml(dict.pasteBtn)}">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                <span>${escapeHtml(dict.pasteBtn)}</span>
              </button>
              <button type="submit" id="submit-btn" class="btn-primary">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                <span id="submit-label">${escapeHtml(dict.downloadBtn)}</span>
              </button>
            </form>

            <div class="hero-meta-row">
              <span class="try-label">${escapeHtml(dict.tryLabel)}</span>
              <div class="sample-chips">
                <button type="button" class="sample-chip" data-sample="sample:photo">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4-4-6 6"/></svg>
                  ${escapeHtml(dict.samplePhoto)}
                </button>
                <button type="button" class="sample-chip" data-sample="sample:pdf">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>
                  ${escapeHtml(dict.samplePdf)}
                </button>
                <button type="button" class="sample-chip" data-sample="sample:audio">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>
                  ${escapeHtml(dict.sampleAudio)}
                </button>
              </div>
            </div>

            <div class="format-strip">${escapeHtml(dict.formatStrip)}</div>
          </div>

          <div id="status-mount"></div>
          <div id="result-mount"></div>
          <div id="history-mount"></div>
        </div>
      </section>

      ${renderAdSlot("topBanner")}

      <section id="features" class="content-section">
        <div class="container">
          <div class="section-header">
            <h2 class="section-title">${escapeHtml(dict.featuresTitle)}</h2>
            <p class="section-desc">${escapeHtml(dict.featuresDesc)}</p>
          </div>
          <div class="features-grid">
            ${[
              ["f1", `<polygon points="6 4 20 12 6 20 6 4"/>`],
              ["f2", `<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3-3a2 2 0 0 0-2.8 0L6 21"/>`],
              ["f3", `<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>`],
              ["f4", `<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>`],
              ["f5", `<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>`],
              ["f6", `<rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/>`],
            ]
              .map(
                ([id, svg]) => `
                <article class="feature-card">
                  <div class="feature-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${svg}</svg>
                  </div>
                  <h3>${escapeHtml(dict[id + "Title"])}</h3>
                  <p>${escapeHtml(dict[id + "Desc"])}</p>
                </article>`
              )
              .join("")}
          </div>
        </div>
      </section>

      <section id="how-it-works" class="content-section">
        <div class="container">
          <div class="section-header">
            <h2 class="section-title">${escapeHtml(dict.howTitle)}</h2>
            <p class="section-desc">${escapeHtml(dict.howDesc)}</p>
          </div>
          <div class="steps-grid">
            ${["1", "2", "3"]
              .map(
                (n) => `
                <div class="step-card">
                  <span class="step-num">0${n}</span>
                  <h3>${escapeHtml(dict["s" + n + "Title"])}</h3>
                  <p>${escapeHtml(dict["s" + n + "Desc"])}</p>
                </div>`
              )
              .join("")}
          </div>
        </div>
      </section>

      ${renderAdSlot("midBanner")}

      <section id="formats" class="content-section">
        <div class="container">
          <div class="section-header">
            <h2 class="section-title">${escapeHtml(dict.formatsTitle)}</h2>
            <p class="section-desc">${escapeHtml(dict.formatsDesc)}</p>
          </div>
          <div class="formats-table-wrap">
            <table class="formats-table">
              <thead>
                <tr>
                  <th>${escapeHtml(dict.thCategory)}</th>
                  <th>${escapeHtml(dict.thFormats)}</th>
                  <th>${escapeHtml(dict.thOptions)}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>${escapeHtml(dict.fmtVideo)}</td>
                  <td class="mono-list">MP4, WebM, MOV, MKV, Vimeo, Dailymotion, TikTok, X, Reddit &amp; more</td>
                  <td>${escapeHtml(dict.fmtVideoOpt)}</td>
                </tr>
                <tr>
                  <td>${escapeHtml(dict.fmtImage)}</td>
                  <td class="mono-list">JPG, JPEG, PNG, WebP, GIF, AVIF, SVG</td>
                  <td>${escapeHtml(dict.fmtImageOpt)}</td>
                </tr>
                <tr>
                  <td>${escapeHtml(dict.fmtAudio)}</td>
                  <td class="mono-list">MP3, M4A, WAV, OGG, FLAC, Opus</td>
                  <td>${escapeHtml(dict.fmtAudioOpt)}</td>
                </tr>
                <tr>
                  <td>${escapeHtml(dict.fmtDocs)}</td>
                  <td class="mono-list">PDF, DOC, DOCX, XLS, XLSX, PPT, PPTX, CSV, TXT, EPUB</td>
                  <td>${escapeHtml(dict.fmtDocsOpt)}</td>
                </tr>
                <tr>
                  <td>${escapeHtml(dict.fmtArchive)}</td>
                  <td class="mono-list">ZIP, RAR, 7Z, TAR, GZ, APK, DMG</td>
                  <td>${escapeHtml(dict.fmtArchiveOpt)}</td>
                </tr>
                <tr>
                  <td>${escapeHtml(dict.fmtWeb)}</td>
                  <td class="mono-list">HTTP / HTTPS public webpages</td>
                  <td>${escapeHtml(dict.fmtWebOpt)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section id="faq" class="content-section">
        <div class="container">
          <div class="section-header">
            <h2 class="section-title">${escapeHtml(dict.faqTitle)}</h2>
            <p class="section-desc">${escapeHtml(dict.faqDesc)}</p>
          </div>
          <div class="faq-list">
            ${dict.faqs
              .map(
                (f, idx) => `
                <details class="faq-item"${idx === 0 ? " open" : ""}>
                  <summary>
                    <span>${escapeHtml(f.q)}</span>
                    <svg class="faq-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                  </summary>
                  <div class="faq-answer">${escapeHtml(f.a)}</div>
                </details>`
              )
              .join("")}
          </div>
        </div>
      </section>

      ${renderAdSlot("bottomBanner")}
    `;

    bindHomeEvents();
    renderStatus();
    renderResult();
    renderHistory();
    activateAdsenseUnits();
  }

  function bindHomeEvents() {
    const form = document.getElementById("url-form");
    const input = document.getElementById("url-input");
    const clearBtn = document.getElementById("clear-btn");
    const pasteBtn = document.getElementById("paste-btn");

    if (!form || !input) return;

    const syncClear = () => {
      if (clearBtn) clearBtn.hidden = !input.value.trim();
    };
    input.addEventListener("input", syncClear);

    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        input.value = "";
        syncClear();
        state.error = null;
        state.result = null;
        renderStatus();
        renderResult();
        input.focus();
      });
    }

    if (pasteBtn) {
      pasteBtn.addEventListener("click", async () => {
        try {
          const text = await navigator.clipboard.readText();
          if (text) {
            input.value = text.trim();
            syncClear();
            input.focus();
          }
        } catch {
          showToast(t("pasteDeniedToast"));
          input.focus();
        }
      });
    }

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      inspectLink(input.value);
    });

    document.querySelectorAll("[data-sample]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const val = chip.dataset.sample;
        input.value = val;
        syncClear();
        inspectLink(val);
      });
    });
  }

  async function inspectLink(rawUrl) {
    const url = String(rawUrl || "").trim();
    if (!url) {
      state.error = state.lang === "ur" ? "براہ کرم پہلے کوئی لنک پیسٹ کریں۔" : "Please paste a link first.";
      state.result = null;
      renderStatus();
      renderResult();
      document.getElementById("url-input")?.focus();
      return;
    }

    state.loading = true;
    state.error = null;
    state.result = null;
    setSubmitBusy(true);
    renderStatus();
    renderResult();

    try {
      const resp = await fetch(`/api/inspect?url=${encodeURIComponent(url)}`);
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const fallbackMsg =
          state.lang === "ur"
            ? "اس لنک کی جانچ ممکن نہیں ہو سکی۔ براہ کرم لنک چیک کریں یا دوبارہ کوشش کریں۔"
            : "Unable to inspect that link.";
        throw new Error(data.detail || fallbackMsg);
      }

      state.result = data;
      state.videoTab = "video";
      state.imgPreset = "original";
      state.imgMaxWidth = 0;
      state.imgFormat = "original";
      state.imgQuality = 90;
      state.customFilename = data.filename || "";
      saveHistoryItem(url, data.title || data.filename || url, data.type);
    } catch (err) {
      state.error = err.message || "Could not process that link.";
    } finally {
      state.loading = false;
      setSubmitBusy(false);
      renderStatus();
      renderResult();
      if (state.result) {
        document.getElementById("result-mount")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
  }

  function setSubmitBusy(busy) {
    const btn = document.getElementById("submit-btn");
    const label = document.getElementById("submit-label");
    if (!btn || !label) return;
    btn.disabled = busy;
    label.textContent = busy ? t("analyzingBtn") : t("downloadBtn");
  }

  function renderStatus() {
    const mount = document.getElementById("status-mount");
    if (!mount) return;
    if (state.loading) {
      mount.innerHTML = `
        <div class="status-panel">
          <div class="loading-card" role="status">
            <span class="spinner" aria-hidden="true"></span>
            <span>${escapeHtml(t("analyzingText"))}</span>
          </div>
        </div>
      `;
      return;
    }
    if (state.error) {
      mount.innerHTML = `
        <div class="status-panel">
          <div class="error-card" role="alert">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" style="flex-shrink:0;margin-top:2px"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            <div>
              <strong>${escapeHtml(t("errorTitle"))}</strong>
              <p>${escapeHtml(state.error)}</p>
            </div>
          </div>
        </div>
      `;
      return;
    }
    mount.innerHTML = "";
  }

  function renderResult() {
    const mount = document.getElementById("result-mount");
    if (!mount || !state.result) {
      if (mount) mount.innerHTML = "";
      return;
    }

    const r = state.result;
    const typeLabel = (I18N[state.lang].typeLabels && I18N[state.lang].typeLabels[r.type]) || r.type;
    const thumbSrc = r.thumbnail
      ? r.thumbnail.startsWith("/static/")
        ? r.thumbnail
        : `/api/preview-image?url=${encodeURIComponent(r.thumbnail)}`
      : null;

    const previewHtml = thumbSrc
      ? `<img src="${escapeHtml(thumbSrc)}" alt="${escapeHtml(r.title || "")}" loading="lazy" onerror="this.remove()" />
         ${r.durationText ? `<span class="preview-duration">${escapeHtml(r.durationText)}</span>` : ""}`
      : `<div class="doc-preview-tile">
           ${renderIcon(r.type)}
           <span class="doc-ext-label">${escapeHtml(r.ext || r.type.toUpperCase())}</span>
         </div>`;

    const specs = [];
    if (r.resolution) specs.push(`<span class="mono">${escapeHtml(r.resolution)}</span>`);
    if (r.sizeText) specs.push(`<span class="mono">${escapeHtml(r.sizeText)}</span>`);
    if (r.author) specs.push(`<span>${escapeHtml(r.author)}</span>`);
    if (r.mime && r.type !== "video" && r.type !== "webpage") specs.push(`<span class="mono">${escapeHtml(r.mime)}</span>`);

    let bodyHtml = "";

    if (r.type === "video") {
      const videoList = r.formats || [];
      const audioList = r.audioFormats || [];
      const hasAudioTab = audioList.length > 0;
      const activeList = state.videoTab === "audio" && hasAudioTab ? audioList : videoList;

      bodyHtml = `
        <p class="section-mini-label">${escapeHtml(t("selectQuality"))}</p>
        ${
          hasAudioTab
            ? `<div class="format-tabs" role="tablist">
                 <button type="button" class="tab-btn ${state.videoTab === "video" ? "active" : ""}" data-vtab="video">${escapeHtml(t("videoTab"))} (${videoList.length})</button>
                 <button type="button" class="tab-btn ${state.videoTab === "audio" ? "active" : ""}" data-vtab="audio">${escapeHtml(t("audioTab"))} (${audioList.length})</button>
               </div>`
            : ""
        }
        <div class="quality-list">
          ${activeList
            .map((fmt) => {
              const isHd = /4K|2K|Full HD|HD|1080|720|2160/i.test(`${fmt.badge} ${fmt.label}`);
              return `
                <div class="quality-row">
                  <div class="quality-info">
                    <span class="quality-label">${escapeHtml(fmt.label)}</span>
                    <span class="quality-badge ${isHd ? "hd" : ""}">${escapeHtml(fmt.ext || "MP4")}</span>
                    ${fmt.badge ? `<span class="quality-badge">${escapeHtml(fmt.badge)}</span>` : ""}
                    <span class="quality-meta">${escapeHtml(fmt.note || fmt.resolution || "")}${fmt.fps ? ` · ${fmt.fps}fps` : ""}</span>
                  </div>
                  <div class="quality-right">
                    <span class="quality-size">${escapeHtml(fmt.sizeText || "Auto")}</span>
                    <button
                      type="button"
                      class="btn-dl-row"
                      data-dl-video="1"
                      data-mode="${escapeHtml(fmt.mode || "direct")}"
                      data-format-id="${escapeHtml(fmt.id || "")}"
                      data-ext="${escapeHtml((fmt.ext || "mp4").toLowerCase())}"
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                      ${escapeHtml(t("downloadNow"))}
                    </button>
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>
      `;
    } else if (r.type === "image") {
      const presets = r.formats || [{ id: "original", label: "Original", maxWidth: 0, width: r.width, height: r.height, sizeText: r.sizeText }];
      const canConvert = r.canTransform !== false;
      bodyHtml = `
        <p class="section-mini-label">${escapeHtml(t("imageOptionsTitle"))}</p>
        ${
          canConvert
            ? `<div class="image-controls-grid">
                 <div class="control-group">
                   <label><span>${escapeHtml(t("resolutionLabel"))}</span></label>
                   <div class="pill-select-row">
                     ${presets
                       .map(
                         (p) => `
                         <button type="button" class="option-pill ${state.imgPreset === p.id ? "active" : ""}" data-img-preset="${escapeHtml(p.id)}" data-max-width="${p.maxWidth || 0}">
                           ${escapeHtml(p.label)}${p.width ? ` (${p.width}×${p.height})` : ""}
                         </button>`
                       )
                       .join("")}
                   </div>
                 </div>
                 <div class="control-group">
                   <label><span>${escapeHtml(t("formatLabel"))}</span></label>
                   <div class="pill-select-row">
                     ${["original", "jpg", "png", "webp"]
                       .map(
                         (f) => `
                         <button type="button" class="option-pill ${state.imgFormat === f ? "active" : ""}" data-img-format="${f}">
                           ${f === "original" ? escapeHtml(r.origFormat || "Original") : f.toUpperCase()}
                         </button>`
                       )
                       .join("")}
                   </div>
                 </div>
               </div>
               <div class="control-group" style="margin-bottom:18px;max-width:380px;">
                 <label for="img-quality-slider">
                   <span>${escapeHtml(t("qualityLabel"))}</span>
                   <span class="mono" id="img-quality-val">${state.imgQuality}%</span>
                 </label>
                 <input id="img-quality-slider" class="range-slider" type="range" min="50" max="100" step="5" value="${state.imgQuality}" />
               </div>`
            : ""
        }
        <div class="filename-row">
          <label for="custom-filename" class="sr-only">${escapeHtml(t("filenameLabel"))}</label>
          <input id="custom-filename" class="text-input mono" type="text" value="${escapeHtml(state.customFilename)}" placeholder="${escapeHtml(t("filenameLabel"))}" />
        </div>
        <div class="result-actions-bar">
          <button type="button" id="btn-dl-image" class="btn-primary">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            ${escapeHtml(t("downloadImage"))}
          </button>
          ${
            !r.url.startsWith("sample:")
              ? `<button type="button" class="btn-secondary" data-copy-url="${escapeHtml(r.url)}">${escapeHtml(t("copyDirect"))}</button>`
              : ""
          }
        </div>
      `;
    } else if (r.type === "webpage") {
      const items = r.items || [];
      bodyHtml = `
        <p class="section-mini-label">${escapeHtml(t("mediaFoundTitle"))} (${items.length})</p>
        ${
          items.length === 0
            ? `<p style="color:var(--ink-secondary);margin:0;">${escapeHtml(t("noMediaFound"))}</p>`
            : `<div class="media-grid">
                 ${items
                   .map(
                     (item) => `
                     <div class="media-item">
                       <div class="media-thumb">
                         ${
                           item.type === "image"
                             ? `<img src="/api/preview-image?url=${encodeURIComponent(item.url)}" alt="${escapeHtml(item.label)}" loading="lazy" onerror="this.remove()" />`
                             : renderIcon(item.type)
                         }
                       </div>
                       <div class="media-name" title="${escapeHtml(item.label)}">${escapeHtml(item.label)}</div>
                       <div class="media-item-footer">
                         <span class="quality-badge">${escapeHtml(item.ext || item.type.toUpperCase())}</span>
                         <button type="button" class="btn-dl-row" style="padding:6px 12px;font-size:0.8rem;" data-direct-url="${escapeHtml(item.url)}" data-direct-name="${escapeHtml(item.filename)}">
                           ${escapeHtml(t("downloadNow"))}
                         </button>
                       </div>
                     </div>`
                   )
                   .join("")}
               </div>`
        }
      `;
    } else {
      // Document, audio, archive, generic direct file
      bodyHtml = `
        <p class="section-mini-label">${escapeHtml(t("filenameLabel"))}</p>
        <div class="filename-row">
          <input id="custom-filename" class="text-input mono" type="text" value="${escapeHtml(state.customFilename)}" />
        </div>
        ${r.note ? `<p style="margin:0 0 18px;font-size:0.9rem;color:var(--ink-secondary);">${escapeHtml(r.note)}</p>` : ""}
        <div class="result-actions-bar">
          <button type="button" id="btn-dl-direct" class="btn-primary">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            ${escapeHtml(t("downloadNow"))}${r.sizeText ? ` · ${escapeHtml(r.sizeText)}` : ""}
          </button>
          ${
            !r.url.startsWith("sample:")
              ? `<button type="button" class="btn-secondary" data-copy-url="${escapeHtml(r.url)}">${escapeHtml(t("copyDirect"))}</button>`
              : ""
          }
        </div>
      `;
    }

    mount.innerHTML = `
      <div class="result-section">
        <div class="result-card">
          <div class="result-header">
            <div class="result-preview">${previewHtml}</div>
            <div class="result-meta">
              <div class="result-kicker">
                <span class="type-tag">${escapeHtml(typeLabel)}</span>
                <span>${escapeHtml(r.host || "")}</span>
              </div>
              <h2 class="result-title">${escapeHtml(r.title || r.filename || "Download Ready")}</h2>
              <div class="result-specs">${specs.join("")}</div>
            </div>
          </div>
          <div class="result-body">${bodyHtml}</div>
        </div>
      </div>
    `;

    // Bind dynamic result interactions
    mount.querySelectorAll("[data-vtab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.videoTab = btn.dataset.vtab;
        renderResult();
      });
    });

    mount.querySelectorAll("[data-dl-video]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const stem = (r.title || "video").replace(/\.[^.]+$/, "");
        const ext = btn.dataset.ext || "mp4";
        const dlUrl = buildDownloadUrl({
          url: r.url,
          mode: btn.dataset.mode || "direct",
          format_id: btn.dataset.formatId || "",
          filename: `${stem}.${ext}`,
        });
        triggerDownload(dlUrl);
      });
    });

    mount.querySelectorAll("[data-img-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.imgPreset = btn.dataset.imgPreset;
        state.imgMaxWidth = Number(btn.dataset.maxWidth || 0);
        renderResult();
      });
    });

    mount.querySelectorAll("[data-img-format]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.imgFormat = btn.dataset.imgFormat;
        renderResult();
      });
    });

    const slider = document.getElementById("img-quality-slider");
    const sliderVal = document.getElementById("img-quality-val");
    if (slider && sliderVal) {
      slider.addEventListener("input", () => {
        state.imgQuality = Number(slider.value);
        sliderVal.textContent = `${state.imgQuality}%`;
      });
    }

    const nameInput = document.getElementById("custom-filename");
    if (nameInput) {
      nameInput.addEventListener("input", () => {
        state.customFilename = nameInput.value;
      });
    }

    const dlImgBtn = document.getElementById("btn-dl-image");
    if (dlImgBtn) {
      dlImgBtn.addEventListener("click", () => {
        const dlUrl = buildDownloadUrl({
          url: r.url,
          mode: r.canTransform === false ? "direct" : "image",
          img_format: state.imgFormat,
          max_width: state.imgMaxWidth,
          quality: state.imgQuality,
          filename: state.customFilename || r.filename || "image",
        });
        triggerDownload(dlUrl);
      });
    }

    const dlDirectBtn = document.getElementById("btn-dl-direct");
    if (dlDirectBtn) {
      dlDirectBtn.addEventListener("click", () => {
        const dlUrl = buildDownloadUrl({
          url: r.url,
          mode: "direct",
          filename: state.customFilename || r.filename || "download",
        });
        triggerDownload(dlUrl);
      });
    }

    mount.querySelectorAll("[data-direct-url]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const dlUrl = buildDownloadUrl({
          url: btn.dataset.directUrl,
          mode: "direct",
          filename: btn.dataset.directName || "download",
        });
        triggerDownload(dlUrl);
      });
    });

    mount.querySelectorAll("[data-copy-url]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(btn.dataset.copyUrl);
          showToast(t("copiedToast"));
        } catch {
          showToast(btn.dataset.copyUrl);
        }
      });
    });
  }

  function renderHistory() {
    const mount = document.getElementById("history-mount");
    if (!mount) return;
    if (!state.history.length) {
      mount.innerHTML = "";
      return;
    }
    mount.innerHTML = `
      <div class="history-strip">
        <div class="history-head">
          <span>${escapeHtml(t("recentTitle"))}</span>
          <button type="button" class="link-btn" id="clear-history-btn">${escapeHtml(t("clearHistory"))}</button>
        </div>
        <div class="history-list">
          ${state.history
            .map(
              (item) => `<button type="button" class="history-chip" data-history-url="${escapeHtml(item.url)}" title="${escapeHtml(item.url)}">${escapeHtml(item.title)}</button>`
            )
            .join("")}
        </div>
      </div>
    `;
    document.getElementById("clear-history-btn")?.addEventListener("click", clearHistory);
    mount.querySelectorAll("[data-history-url]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const input = document.getElementById("url-input");
        if (input) input.value = chip.dataset.historyUrl;
        inspectLink(chip.dataset.historyUrl);
      });
    });
  }

  function renderPolicyPage(route) {
    const main = document.getElementById("app-main");
    const isUr = state.lang === "ur";
    const arrow = isUr ? "→" : "←";
    const back = `<a href="/" data-route="/" class="back-link">${arrow} ${escapeHtml(t("backHome"))}</a>`;

    const pagesEn = {
      "/about": `
        <h1>${escapeHtml(t("linkAbout"))}</h1>
        <p class="page-updated">Updated December 2026</p>
        <p><strong>${escapeHtml(CFG.brandName)}</strong> is a free, privacy-focused universal link downloader designed to help users save direct media, images, audio tracks, and documents without cluttered popups, deceptive redirect buttons, or forced sign-ups.</p>
        <h2>Our Mission</h2>
        <p>Most free downloader tools bury simple downloads under aggressive pop-unders and broken redirect chains. We built SaveDock to feel like a clean, fast modern web utility — one input box, transparent format and quality choices, and direct downloads supported sustainably by standard display advertising.</p>
        <h2>What We Support</h2>
        <ul>
          <li>Direct video, audio, image, PDF, Office document, and archive links</li>
          <li>On-the-fly image resizing and conversion (JPG, PNG, WebP)</li>
          <li>Webpage media discovery for publicly embedded files and documents</li>
          <li>Full bilingual experience in English and Urdu (RTL)</li>
        </ul>
      `,
      "/privacy": `
        <h1>${escapeHtml(t("linkPrivacy"))}</h1>
        <p class="page-updated">Last updated: December 28, 2026</p>
        <p>Your privacy matters to us. This Privacy Policy explains how ${escapeHtml(CFG.brandName)} handles information when you use our website.</p>
        <h2>1. Files &amp; Submitted URLs</h2>
        <p>URLs submitted to SaveDock are used solely to inspect metadata and stream the requested file to your browser. We do not permanently store downloaded files on our servers, and recent history chips are saved locally in your browser's <code>localStorage</code> where you can clear them at any time.</p>
        <h2>2. Cookies &amp; Google AdSense</h2>
        <p>We may use third-party advertising partners, including <strong>Google AdSense</strong>, to display non-intrusive ads that keep SaveDock free of charge. Google and its partners may use cookies (including the DoubleClick/DART cookie) to serve ads based on a user's prior visits to this or other websites. You can opt out of personalized advertising by visiting <a href="https://adssettings.google.com" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:underline;">Google Ad Settings</a>.</p>
        <h2>3. Technical Logs &amp; Security</h2>
        <p>Standard server security logs (such as anonymized request counts for rate limiting) are maintained temporarily to prevent abuse and keep the service fast and available.</p>
        <h2>4. Contact</h2>
        <p>For privacy inquiries, please reach us via the <a href="/contact" data-route="/contact" style="color:var(--accent);text-decoration:underline;">Contact page</a> or email <strong>${escapeHtml(CFG.contactEmail)}</strong>.</p>
      `,
      "/terms": `
        <h1>${escapeHtml(t("linkTerms"))}</h1>
        <p class="page-updated">Last updated: December 28, 2026</p>
        <p>By accessing or using ${escapeHtml(CFG.brandName)}, you agree to be bound by these Terms of Service.</p>
        <h2>1. Lawful Use</h2>
        <p>SaveDock is a neutral technical tool for saving files and media from URLs you supply. You are solely responsible for ensuring that you own the rights to, or have explicit permission to download and use, any content you access through the service.</p>
        <h2>2. Prohibited Activities</h2>
        <ul>
          <li>Using the service to infringe copyright, trademark, or intellectual property rights</li>
          <li>Attempting to bypass paywalls, DRM protection, or private authentication</li>
          <li>Automated scraping, denial-of-service traffic, or probing internal network addresses</li>
        </ul>
        <h2>3. No Warranty</h2>
        <p>SaveDock is provided "as is" without warranties of any kind. External websites may change or restrict access to their files at any time.</p>
      `,
      "/dmca": `
        <h1>${escapeHtml(t("linkDmca"))}</h1>
        <p class="page-updated">Last updated: December 28, 2026</p>
        <p>${escapeHtml(CFG.brandName)} respects the intellectual property rights of creators and publishers worldwide. We do not host, index, or permanently store any third-party media files on our servers.</p>
        <h2>Submitting a Notice</h2>
        <p>If you believe a feature or domain accessible through SaveDock is being used improperly to infringe your copyright, please send a detailed notice containing:</p>
        <ul>
          <li>Identification of the copyrighted work claimed to be infringed</li>
          <li>The specific URL(s) or domain you would like blocked from processing</li>
          <li>Your full name, organization, and contact information</li>
          <li>A good-faith statement that the use is not authorized by the copyright owner</li>
        </ul>
        <p>Send takedown or domain-block requests to <strong>${escapeHtml(CFG.contactEmail)}</strong> or through our <a href="/contact" data-route="/contact" style="color:var(--accent);text-decoration:underline;">Contact form</a>. Verified requests are acted on promptly.</p>
      `,
      "/contact": `
        <h1>${escapeHtml(t("linkContact"))}</h1>
        <p class="page-updated">Questions, feedback, or copyright inquiries</p>
        <p>Have a suggestion, found a broken format, or need to submit a legal or advertising inquiry? Send us a message below and we will respond within 24–48 hours.</p>
        <div id="contact-status"></div>
        <form id="contact-form" class="contact-form">
          <div class="form-field">
            <label for="c-name">${escapeHtml(t("contactName"))}</label>
            <input id="c-name" class="text-input" required maxlength="120" />
          </div>
          <div class="form-field">
            <label for="c-email">${escapeHtml(t("contactEmail"))}</label>
            <input id="c-email" type="email" class="text-input" required maxlength="180" />
          </div>
          <div class="form-field">
            <label for="c-subject">${escapeHtml(t("contactSubject"))}</label>
            <input id="c-subject" class="text-input" maxlength="180" value="General Inquiry" />
          </div>
          <div class="form-field">
            <label for="c-message">${escapeHtml(t("contactMessage"))}</label>
            <textarea id="c-message" class="text-input" required minlength="5" maxlength="3000"></textarea>
          </div>
          <div>
            <button type="submit" class="btn-primary">${escapeHtml(t("contactSend"))}</button>
          </div>
        </form>
      `,
    };

    const pagesUr = {
      "/about": `
        <h1>${escapeHtml(t("linkAbout"))}</h1>
        <p class="page-updated">آخری اپڈیٹ: دسمبر 2026</p>
        <p><strong>${escapeHtml(CFG.brandName)}</strong> ایک مفت اور پرائیویسی دوست یونیورسل لنک ڈاؤن لوڈر ہے، جس سے صارفین بغیر کسی پاپ اپ، اضافی لنک یا اکاؤنٹ کے ویڈیوز، تصاویر، آڈیو اور ڈاکومنٹس ڈاؤن لوڈ کر سکتے ہیں۔</p>
        <h2>ہمارا مقصد</h2>
        <p>زیادہ تر مفت ڈاؤن لوڈ سائٹس میں پریشان کن اشتہارات اور غلط ڈاؤن لوڈ بٹن ہوتے ہیں۔ ہم نے SaveDock کو بالکل صاف اور پریمیم ویب ٹول کے طور پر بنایا ہے — صرف ایک باکس، واضح کوالٹی انتخاب، اور براہ راست ڈاؤن لوڈ۔</p>
        <h2>ہم کن چیزوں کو سپورٹ کرتے ہیں؟</h2>
        <ul>
          <li>ڈائریکٹ ویڈیو، آڈیو، تصویر، PDF، آفس ڈاکومنٹس اور ZIP لنکس</li>
          <li>تصویر کی کوالٹی، سائز اور JPG / PNG / WebP میں فوری تبدیلی</li>
          <li>ویب پیجز سے PDF، تصاویر اور دیگر میڈیا نکالنا</li>
          <li>مکمل انگلش اور اردو (RTL) سہولت</li>
        </ul>
      `,
      "/privacy": `
        <h1>${escapeHtml(t("linkPrivacy"))}</h1>
        <p class="page-updated">آخری اپڈیٹ: 28 دسمبر 2026</p>
        <p>آپ کی پرائیویسی ہمارے لیے نہایت اہم ہے۔ یہ پالیسی واضح کرتی ہے کہ ${escapeHtml(CFG.brandName)} آپ کی معلومات کو کس طرح محفوظ رکھتا ہے۔</p>
        <h2>1. فائلیں اور درج کردہ لنکس</h2>
        <p>جو لنک آپ SaveDock میں پیسٹ کرتے ہیں، وہ صرف فائل کی تفصیلات جانچنے اور اسے آپ کے براؤزر میں بھیجنے کے لیے استعمال ہوتا ہے۔ ہم کوئی بھی ڈاؤن لوڈ کی گئی فائل اپنے سرور پر مستقل محفوظ نہیں کرتے۔</p>
        <h2>2. کوکیز اور گوگل ایڈسینس</h2>
        <p>اس ویب سائٹ کو مفت رکھنے کے لیے ہم <strong>Google AdSense</strong> جیسے اشتہاری پارٹنرز کی مدد سے صاف ڈسپلے اشتہارات دکھا سکتے ہیں۔ گوگل کوکیز استعمال کر سکتا ہے تاکہ صارف کو اس کی دلچسپی کے مطابق اشتہارات دکھائے جائیں۔ آپ <a href="https://adssettings.google.com" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:underline;">Google Ad Settings</a> میں جا کر یہ سیٹنگ تبدیل کر سکتے ہیں۔</p>
        <h2>3. سیکیورٹی لاگز</h2>
        <p>سروس کو تیز اور محفوظ رکھنے کے لیے عارضی تکنیکی لاگز (جیسے ریٹ لمٹنگ) استعمال کیے جاتے ہیں۔</p>
        <h2>4. رابطہ</h2>
        <p>پرائیویسی سے متعلق کسی بھی سوال کے لیے <a href="/contact" data-route="/contact" style="color:var(--accent);text-decoration:underline;">رابطہ صفحے</a> پر پیغام بھیجیں یا ای میل کریں: <strong dir="ltr">${escapeHtml(CFG.contactEmail)}</strong>۔</p>
      `,
      "/terms": `
        <h1>${escapeHtml(t("linkTerms"))}</h1>
        <p class="page-updated">آخری اپڈیٹ: 28 دسمبر 2026</p>
        <p>${escapeHtml(CFG.brandName)} استعمال کر کے آپ ان شرائط و ضوابط سے اتفاق کرتے ہیں۔</p>
        <h2>1. جائز استعمال</h2>
        <p>SaveDock ایک تکنیکی ٹول ہے جو آپ کے فراہم کردہ لنکس سے فائلیں محفوظ کرتا ہے۔ صارف اس بات کا خود ذمہ دار ہے کہ وہ صرف وہی مواد ڈاؤن لوڈ کرے جس کی اسے اجازت یا ملکیت حاصل ہے۔</p>
        <h2>2. ممنوعہ سرگرمیاں</h2>
        <ul>
          <li>کاپی رائٹ یا ٹریڈ مارک حقوق کی خلاف ورزی</li>
          <li>پے وال، DRM یا پرائیویٹ اکاؤنٹ کی حفاظت توڑنے کی کوشش</li>
          <li>خودکار حملے یا سرور کے اندرونی نیٹ ورک تک رسائی کی کوشش</li>
        </ul>
        <h2>3. کوئی وارنٹی نہیں</h2>
        <p>یہ سروس "جیسی ہے ویسی" کی بنیاد پر فراہم کی جاتی ہے۔ بیرونی ویب سائٹس کسی بھی وقت اپنے لنکس تک رسائی محدود کر سکتی ہیں۔</p>
      `,
      "/dmca": `
        <h1>${escapeHtml(t("linkDmca"))}</h1>
        <p class="page-updated">آخری اپڈیٹ: 28 دسمبر 2026</p>
        <p>${escapeHtml(CFG.brandName)} دنیا بھر کے تخلیق کاروں کے کاپی رائٹ حقوق کا احترام کرتا ہے۔ ہم اپنے سرور پر کسی تیسرے فریق کی میڈیا فائلیں محفوظ یا ہوسٹ نہیں کرتے۔</p>
        <h2>شکایت یا درخواست بھیجنے کا طریقہ</h2>
        <p>اگر آپ سمجھتے ہیں کہ کوئی مخصوص لنک یا ڈومین آپ کے کاپی رائٹ کی خلاف ورزی کر رہا ہے، تو درج ذیل تفصیلات بھیجیں:</p>
        <ul>
          <li>کاپی رائٹ مواد کی واضح تفصیل</li>
          <li>وہ مخصوص URL یا ڈومین جسے بلاک کروانا چاہتے ہیں</li>
          <li>آپ کا نام، ادارہ اور رابطہ معلومات</li>
          <li>یہ بیان کہ آپ کاپی رائٹ مالک ہیں یا اس کے مجاز نمائندے ہیں</li>
        </ul>
        <p>اپنی درخواست ای میل <strong dir="ltr">${escapeHtml(CFG.contactEmail)}</strong> یا <a href="/contact" data-route="/contact" style="color:var(--accent);text-decoration:underline;">رابطہ فارم</a> کے ذریعے بھیجیں۔</p>
      `,
      "/contact": `
        <h1>${escapeHtml(t("linkContact"))}</h1>
        <p class="page-updated">سوالات، تجاویز یا کاپی رائٹ درخواستوں کے لیے</p>
        <p>اگر آپ کے پاس کوئی تجویز یا سوال ہے تو نیچے فارم پُر کر کے پیغام بھیجیں۔ ہم عام طور پر 24 سے 48 گھنٹے میں جواب دیتے ہیں۔</p>
        <div id="contact-status"></div>
        <form id="contact-form" class="contact-form">
          <div class="form-field">
            <label for="c-name">${escapeHtml(t("contactName"))}</label>
            <input id="c-name" class="text-input" required maxlength="120" />
          </div>
          <div class="form-field">
            <label for="c-email">${escapeHtml(t("contactEmail"))}</label>
            <input id="c-email" type="email" class="text-input" required maxlength="180" />
          </div>
          <div class="form-field">
            <label for="c-subject">${escapeHtml(t("contactSubject"))}</label>
            <input id="c-subject" class="text-input" maxlength="180" value="عام استفسار" />
          </div>
          <div class="form-field">
            <label for="c-message">${escapeHtml(t("contactMessage"))}</label>
            <textarea id="c-message" class="text-input" required minlength="5" maxlength="3000"></textarea>
          </div>
          <div>
            <button type="submit" class="btn-primary">${escapeHtml(t("contactSend"))}</button>
          </div>
        </form>
      `,
    };

    const activePages = isUr ? pagesUr : pagesEn;

    main.innerHTML = `
      <section class="page-view">
        <div class="container container-narrow">
          <div class="page-card">
            ${back}
            ${activePages[route] || activePages["/about"]}
          </div>
        </div>
      </section>
    `;

    const cForm = document.getElementById("contact-form");
    if (cForm) {
      cForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const statusEl = document.getElementById("contact-status");
        try {
          const res = await fetch("/api/contact", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: document.getElementById("c-name").value.trim(),
              email: document.getElementById("c-email").value.trim(),
              subject: document.getElementById("c-subject").value.trim(),
              message: document.getElementById("c-message").value.trim(),
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.detail || (isUr ? "پیغام نہیں بھیجا جا سکا۔" : "Could not send message."));
          const msg = isUr
            ? "شکریہ! آپ کا پیغام موصول ہو گیا ہے۔ ہم جلد آپ سے رابطہ کریں گے۔"
            : data.message;
          statusEl.innerHTML = `<div class="notice-success">${escapeHtml(msg)}</div>`;
          cForm.reset();
        } catch (err) {
          statusEl.innerHTML = `<div class="error-card"><div><strong>${isUr ? "خرابی" : "Error"}</strong><p>${escapeHtml(err.message)}</p></div></div>`;
        }
      });
    }
  }

  function render() {
    applyDirection();
    renderHeaderText();
    if (state.route === "/") {
      renderHome();
    } else {
      renderPolicyPage(state.route);
    }
  }

  function navigate(route, push = true) {
    const clean = normalizeRoute(route);
    if (clean !== state.route && clean === "/") {
      state.error = null;
      state.loading = false;
    }
    state.route = clean;
    if (push && window.location.pathname !== clean) {
      window.history.pushState({ route: clean }, "", clean);
    }
    document.getElementById("main-nav")?.classList.remove("open");
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function init() {
    // Language toggle buttons
    document.querySelectorAll(".lang-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextLang = btn.dataset.lang;
        if (nextLang === state.lang) return;
        state.lang = nextLang;
        localStorage.setItem(LANG_KEY, nextLang);
        render();
      });
    });

    // Mobile menu
    document.getElementById("mobile-menu-btn")?.addEventListener("click", () => {
      document.getElementById("main-nav")?.classList.toggle("open");
    });

    // Sticky header elevation
    const header = document.getElementById("site-header");
    window.addEventListener(
      "scroll",
      () => {
        header?.classList.toggle("scrolled", window.scrollY > 12);
      },
      { passive: true }
    );

    // Delegated SPA navigation
    document.addEventListener("click", (e) => {
      const link = e.target.closest("a[data-route]");
      if (link) {
        e.preventDefault();
        navigate(link.dataset.route);
        return;
      }
      const anchor = e.target.closest("a[data-anchor]");
      if (anchor) {
        e.preventDefault();
        const id = anchor.dataset.anchor;
        if (state.route !== "/") {
          navigate("/");
          setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }), 80);
        } else {
          document.getElementById("main-nav")?.classList.remove("open");
          document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
        }
      }
    });

    window.addEventListener("popstate", () => {
      state.route = normalizeRoute(window.location.pathname);
      render();
    });

    render();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
