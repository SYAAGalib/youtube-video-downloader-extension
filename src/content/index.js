const APP_ROOT_ID = "yt-downloader-root";
const REQUEST_EVENT = "ytdl:request-player";
const RESPONSE_EVENT = "ytdl:player-data";
const NAVIGATION_EVENTS = ["yt-navigate-finish", "yt-page-data-updated", "spfdone"];
const WATCH_PATH = "/watch";
const STORAGE_KEY = "ytdl-preferences";
const DEFAULT_PREFERENCES = {
  streamType: "video+audio",
  quality: "0",
};

let preferences = { ...DEFAULT_PREFERENCES };

const state = {
  loading: false,
  open: false,
  options: [],
  error: null,
  videoDetails: null,
  playerUrl: null,
  requestId: null,
  status: null,
};

let appRoot = null;
let triggerButton = null;
let chevron = null;
let menu = null;
let outsideClickListener = null;
let currentUrl = location.href;
let cleanupNavigation = null;
let statusLabel = null;
let statusTimeout = null;

function log(...args) {
  console.debug("[yt-downloader]", ...args);
}

function injectPageBridge() {
  if (document.documentElement.dataset.ytdlBridgeInjected === "true") {
    return;
  }
  const script = document.createElement("script");
  script.src = chrome.runtime.getURL("src/page/page-bridge.js");
  script.type = "module";
  script.onload = () => {
    script.remove();
  };
  document.documentElement.dataset.ytdlBridgeInjected = "true";
  document.documentElement.appendChild(script);
}

function isWatchPage() {
  return location.pathname === WATCH_PATH && location.search.includes("v=");
}

function waitForElement(selector, timeout = 10000) {
  return new Promise((resolve) => {
    const existing = document.querySelector(selector);
    if (existing) {
      resolve(existing);
      return;
    }

    const observer = new MutationObserver(() => {
      const element = document.querySelector(selector);
      if (element) {
        observer.disconnect();
        resolve(element);
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });

    setTimeout(() => {
      observer.disconnect();
      resolve(null);
    }, timeout);
  });
}

function ensureAppRoot(parent) {
  if (appRoot?.isConnected) {
    return;
  }

  appRoot = document.createElement("div");
  appRoot.id = APP_ROOT_ID;
  appRoot.className = "yt-downloader-root";

  triggerButton = document.createElement("button");
  triggerButton.type = "button";
  triggerButton.className = "yt-downloader-trigger";
  triggerButton.innerHTML = `
    <span class="yt-downloader-label">Download</span>
    <span class="yt-downloader-chevron" aria-hidden="true"></span>
  `;
  triggerButton.addEventListener("click", onToggleMenu);

  chevron = triggerButton.querySelector(".yt-downloader-chevron");

  menu = document.createElement("div");
  menu.className = "yt-downloader-menu";
  menu.hidden = true;

  appRoot.appendChild(triggerButton);
  appRoot.appendChild(menu);

  statusLabel = document.createElement("div");
  statusLabel.className = "yt-downloader-status";
  statusLabel.setAttribute("role", "status");
  statusLabel.setAttribute("aria-live", "polite");
  statusLabel.hidden = true;
  appRoot.appendChild(statusLabel);

  parent.insertBefore(appRoot, parent.firstChild);

  outsideClickListener = (event) => {
    if (!state.open) {
      return;
    }
    if (appRoot && !appRoot.contains(event.target)) {
      closeMenu();
    }
  };

  document.addEventListener("click", outsideClickListener, true);

  render();
}

function destroyAppRoot() {
  if (outsideClickListener) {
    document.removeEventListener("click", outsideClickListener, true);
    outsideClickListener = null;
  }

  if (appRoot?.isConnected) {
    appRoot.remove();
  }
  appRoot = null;
  triggerButton = null;
  chevron = null;
  menu = null;
  statusLabel = null;

  state.open = false;
  state.options = [];
  state.error = null;
  state.loading = false;
  state.videoDetails = null;
  state.playerUrl = null;
  state.requestId = null;
  state.status = null;
}

function onToggleMenu() {
  if (!state.open) {
    openMenu();
  } else {
    closeMenu();
  }
}

function openMenu() {
  state.open = true;
  render();
}

function closeMenu() {
  state.open = false;
  render();
}

function setLoading(loading) {
  state.loading = loading;
  if (triggerButton) {
    triggerButton.disabled = loading;
  }
  render();
}

function render() {
  if (!appRoot || !menu) {
    return;
  }

  if (state.open) {
    menu.hidden = false;
    chevron?.classList.add("open");
  } else {
    menu.hidden = true;
    chevron?.classList.remove("open");
  }

  if (statusLabel) {
    if (state.status) {
      statusLabel.hidden = false;
      statusLabel.textContent = state.status.message;
      statusLabel.dataset.type = state.status.type;
    } else {
      statusLabel.hidden = true;
      statusLabel.textContent = "";
      statusLabel.removeAttribute("data-type");
    }
  }

  menu.innerHTML = "";

  if (state.loading) {
    const loading = document.createElement("div");
    loading.className = "yt-downloader-loading";
    loading.textContent = "Loading streams…";
    menu.appendChild(loading);
    return;
  }

  if (state.error) {
    const error = document.createElement("div");
    error.className = "yt-downloader-error";
    error.textContent = state.error;
    menu.appendChild(error);
    return;
  }

  if (!state.options.length) {
    const empty = document.createElement("div");
    empty.className = "yt-downloader-empty";
    empty.textContent = "No downloadable streams found.";
    menu.appendChild(empty);
    return;
  }

  const grouped = groupOptions(state.options);

  for (const group of grouped) {
    const title = document.createElement("div");
    title.className = "yt-downloader-section-title";
    title.textContent = group.label;
    menu.appendChild(title);

    for (const option of group.items) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "yt-downloader-option";
      button.dataset.itag = String(option.itag);

      const label = document.createElement("div");
      label.textContent = option.displayLabel;

      const meta = document.createElement("div");
      meta.className = "yt-downloader-option-meta";
      meta.textContent = option.metaLabel;

      const type = document.createElement("div");
      type.className = "yt-downloader-option-type";
      type.textContent = option.kindLabel;

      const left = document.createElement("div");
      left.appendChild(label);
      left.appendChild(meta);

      button.appendChild(left);
      button.appendChild(type);

      if (isPreferredOption(option)) {
        button.classList.add("preferred");
      }

      button.addEventListener("click", () => onSelectOption(option));
      menu.appendChild(button);
    }
  }
}

function loadPreferences() {
  return new Promise((resolve) => {
    if (!chrome?.storage?.sync) {
      resolve({ ...DEFAULT_PREFERENCES });
      return;
    }
    chrome.storage.sync.get([STORAGE_KEY], (result) => {
      if (chrome.runtime.lastError) {
        log("Failed to read preferences", chrome.runtime.lastError);
        resolve({ ...DEFAULT_PREFERENCES });
        return;
      }
      const stored = result?.[STORAGE_KEY];
      preferences = stored ? { ...DEFAULT_PREFERENCES, ...stored } : { ...DEFAULT_PREFERENCES };
      resolve(preferences);
    });
  });
}

function setStatus(message, type = "info", ttl = 4000) {
  if (statusTimeout) {
    clearTimeout(statusTimeout);
    statusTimeout = null;
  }
  if (!message) {
    state.status = null;
    render();
    return;
  }
  state.status = { message, type };
  render();
  if (ttl > 0) {
    statusTimeout = setTimeout(() => {
      state.status = null;
      render();
    }, ttl);
  }
}

function handleRuntimeMessage(message) {
  if (!message || typeof message !== "object") {
    return;
  }
  if (message.type === "YTDL_DOWNLOAD_STARTED") {
    const name = message.payload?.filename || state.videoDetails?.title || "Download";
    setStatus(`Download started: ${name}`, "success");
  } else if (message.type === "YTDL_DOWNLOAD_FAILED") {
    const reason = message.payload?.message || "Download failed.";
    setStatus(reason, "error", 6000);
  }
}

function preferenceTypeScore(kindLabel) {
  const normalized = preferences.streamType;
  switch (normalized) {
    case "video+audio":
      return kindLabel === "Video + Audio" ? 2 : kindLabel === "Video Only" ? 1 : 0;
    case "video":
      return kindLabel === "Video Only" ? 2 : kindLabel === "Video + Audio" ? 1 : 0;
    case "audio":
      return kindLabel === "Audio Only" ? 2 : 0;
    default:
      return kindLabel === "Video + Audio" ? 2 : kindLabel === "Video Only" ? 1 : 0;
  }
}

function preferenceQualityScore(value) {
  const preferred = Number(preferences.quality || "0");
  if (!preferred) {
    return value;
  }
  if (value >= preferred) {
    return 10000 + value;
  }
  return value;
}

function compareOptions(a, b) {
  const typeScoreDiff = preferenceTypeScore(b.kindLabel) - preferenceTypeScore(a.kindLabel);
  if (typeScoreDiff !== 0) {
    return typeScoreDiff;
  }
  const qa = extractQualityValue(a.qualityLabel);
  const qb = extractQualityValue(b.qualityLabel);
  const qualityDiff = preferenceQualityScore(qb) - preferenceQualityScore(qa);
  if (qualityDiff !== 0) {
    return qualityDiff;
  }
  return (b.bitrate || 0) - (a.bitrate || 0);
}

function friendlyQualityLabel(format) {
  if (format.qualityLabel) {
    return format.qualityLabel;
  }
  if (format.audioQuality) {
    return format.audioQuality
      .replace(/^AUDIO_QUALITY_/i, "")
      .toLowerCase()
      .replace(/_/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }
  if (format.height) {
    return `${format.height}p`;
  }
  if (format.bitrate) {
    return `${Math.round(format.bitrate / 1000)}kbps`;
  }
  return "Unknown";
}

function isPreferredOption(option) {
  const preferredType = preferences.streamType;
  const typeMatch =
    (preferredType === "video+audio" && option.kindLabel === "Video + Audio") ||
    (preferredType === "video" && option.kindLabel === "Video Only") ||
    (preferredType === "audio" && option.kindLabel === "Audio Only");

  const minQuality = Number(preferences.quality || "0");
  if (!typeMatch) {
    return false;
  }
  if (!minQuality) {
    return typeMatch;
  }
  const optionQuality = extractQualityValue(option.qualityLabel);
  return optionQuality >= minQuality;
}

function groupOptions(options) {
  const order = ["Video + Audio", "Video Only", "Audio Only"];
  const groups = new Map(order.map((label) => [label, []]));
  for (const option of options) {
    const key = groups.has(option.kindLabel) ? option.kindLabel : "Video + Audio";
    groups.get(key).push(option);
  }

  return order
    .filter((label) => groups.get(label)?.length)
    .map((label) => ({
      label,
      items: groups.get(label),
    }));
}

function onSelectOption(option) {
  closeMenu();
  setStatus("Preparing download…", "info", 0);
  chrome.runtime
    .sendMessage({
      type: "YTDL_REQUEST_DOWNLOAD",
      payload: {
        option,
        videoDetails: state.videoDetails,
        playerUrl: state.playerUrl,
      },
    })
    .then((response) => {
      if (response?.ok) {
        const filename = response.filename || state.videoDetails?.title || "Download";
        setStatus(`Download started: ${filename}`, "success");
      } else {
        setStatus(response?.message || "Download failed.", "error", 6000);
      }
    })
    .catch((error) => {
      log("Failed to send download request", error);
      setStatus("Unable to contact background script.", "error", 6000);
    });
}

function createRequestId() {
  if (crypto && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).slice(2);
}

function requestPlayerData() {
  if (!isWatchPage()) {
    return;
  }

  const requestId = createRequestId();
  state.requestId = requestId;
  setLoading(true);

  window.dispatchEvent(
    new CustomEvent(REQUEST_EVENT, {
      detail: {
        requestId,
      },
    })
  );
}

function handlePlayerData(event) {
  const detail = event.detail || {};
  if (!detail.requestId || detail.requestId !== state.requestId) {
    return;
  }

  if (!detail.success) {
    state.error = detail.message || "Unable to read stream data.";
    state.options = [];
    setLoading(false);
    return;
  }

  const { playerResponse, playerUrl } = detail;
  const parsed = parseStreamingData(playerResponse?.streamingData);

  state.videoDetails = safelyClone(playerResponse?.videoDetails || null);
  state.playerUrl = playerUrl || null;
  state.options = parsed;
  state.error = null;
  setLoading(false);
  render();
}

function parseStreamingData(streamingData) {
  if (!streamingData) {
    return [];
  }

  const combined = [...(streamingData.formats || []), ...(streamingData.adaptiveFormats || [])];
  const unique = new Map();

  for (const format of combined) {
    if (!format || typeof format.itag === "undefined") {
      continue;
    }
    const itag = Number(format.itag);
    if (unique.has(itag)) {
      continue;
    }

    const mimeType = typeof format.mimeType === "string" ? format.mimeType.split(";")[0] : "";
  const hasVideo = Boolean(format.qualityLabel || (mimeType && mimeType.startsWith("video/")));
  const hasAudio = Boolean(format.audioQuality || (mimeType && mimeType.startsWith("audio/")) || format.audioChannels);
    const kindLabel = hasVideo && hasAudio ? "Video + Audio" : hasVideo ? "Video Only" : "Audio Only";
  const qualityLabel = friendlyQualityLabel(format);
    const container = mimeType ? mimeType.split("/")[1] || "" : "";
    const bitrate = format.bitrate || format.averageBitrate || 0;
    const size = format.contentLength ? humanFileSize(Number(format.contentLength)) : null;
    const fps = format.fps ? `${format.fps}fps` : null;

    const displayLabel = `${qualityLabel}${fps ? ` · ${fps}` : ""}`;
    const metaParts = [];
    if (mimeType) {
      metaParts.push(mimeType.toUpperCase());
    }
    if (size) metaParts.push(size);
    if (bitrate) metaParts.push(`${Math.round(bitrate / 1000)}kbps`);

    unique.set(itag, {
      itag,
      mimeType,
      url: format.url || null,
      signatureCipher: format.signatureCipher || null,
      kindLabel,
      qualityLabel,
      container,
      bitrate,
      fps: format.fps || null,
      displayLabel,
      metaLabel: metaParts.filter(Boolean).join(" · "),
      raw: safelyClone(format),
    });
  }

  const list = Array.from(unique.values());
  list.sort(compareOptions);

  return list;
}

function extractQualityValue(label) {
  if (!label) {
    return 0;
  }
  const videoMatch = label.match(/(\d{3,4})p/);
  if (videoMatch) {
    return Number(videoMatch[1]);
  }
  const audioMatch = label.match(/(\d+)kbps/i);
  if (audioMatch) {
    return Number(audioMatch[1]);
  }
  return 0;
}

function humanFileSize(bytes) {
  if (!bytes || Number.isNaN(bytes)) {
    return null;
  }
  const thresh = 1024;
  if (Math.abs(bytes) < thresh) {
    return `${bytes} B`;
  }
  const units = ["KB", "MB", "GB", "TB"];
  let u = -1;
  let size = bytes;
  do {
    size /= thresh;
    ++u;
  } while (Math.abs(size) >= thresh && u < units.length - 1);
  return `${size.toFixed(1)} ${units[u]}`;
}

function safelyClone(value) {
  try {
    return value ? JSON.parse(JSON.stringify(value)) : null;
  } catch (error) {
    log("Failed to clone value", error);
    return null;
  }
}

function handleNavigationIfNeeded() {
  if (currentUrl === location.href) {
    return;
  }
  currentUrl = location.href;
  handleNavigation();
}

async function handleNavigation() {
  if (!isWatchPage()) {
    destroyAppRoot();
    return;
  }

  const target = await waitForElement("#top-level-buttons-computed", 15000);
  if (!target) {
    state.error = "Controls not found.";
    return;
  }

  ensureAppRoot(target);
  requestPlayerData();
}

function setupNavigationObservers() {
  let lastPath = location.href;
  const observer = new MutationObserver(() => {
    if (lastPath !== location.href) {
      lastPath = location.href;
      handleNavigation();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  for (const event of NAVIGATION_EVENTS) {
    window.addEventListener(event, handleNavigation, { passive: true });
  }

  window.addEventListener("popstate", handleNavigation, { passive: true });
  window.addEventListener("yt-player-updated", handleNavigation, { passive: true });

  const locationObserver = setInterval(handleNavigationIfNeeded, 1000);

  return () => {
    observer.disconnect();
    clearInterval(locationObserver);
    for (const event of NAVIGATION_EVENTS) {
      window.removeEventListener(event, handleNavigation);
    }
    window.removeEventListener("popstate", handleNavigation);
    window.removeEventListener("yt-player-updated", handleNavigation);
  };
}

async function init() {
  injectPageBridge();
  await loadPreferences();

  window.addEventListener(RESPONSE_EVENT, handlePlayerData);
  cleanupNavigation = setupNavigationObservers();
  handleNavigation();

  if (chrome?.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener(handleRuntimeMessage);
  }

  if (chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "sync" || !changes[STORAGE_KEY]) {
        return;
      }
      preferences = { ...DEFAULT_PREFERENCES, ...(changes[STORAGE_KEY].newValue || {}) };
      render();
    });
  }
}

init().catch((error) => {
  log("Failed to initialise content script", error);
});
