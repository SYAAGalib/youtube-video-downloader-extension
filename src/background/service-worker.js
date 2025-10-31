import { resolveStreamUrl } from "./decipher.js";

console.info("[yt-downloader] background service worker ready");

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== "object") {
    return false;
  }

  if (message.type !== "YTDL_REQUEST_DOWNLOAD") {
    return false;
  }

  handleDownloadRequest(message.payload, sender)
    .then((result) => sendResponse(result))
    .catch((error) => {
      console.error("[yt-downloader] Download request failed", error);
      sendResponse({ ok: false, message: error.message || "Download failed." });
      if (sender?.tab?.id) {
        notifyTab(sender.tab.id, "YTDL_DOWNLOAD_FAILED", {
          message: error.message || "Download failed.",
        });
      }
    });

  return true;
});

async function handleDownloadRequest(payload, sender) {
  if (!payload) {
    throw new Error("Missing download payload.");
  }

  const { option, videoDetails, playerUrl } = payload;
  if (!option) {
    throw new Error("Missing stream option.");
  }

  const downloadUrl = await resolveStreamUrl(option, playerUrl);
  const filename = buildFilename(videoDetails, option);
  const downloadId = await triggerDownload(downloadUrl, filename);

  if (sender?.tab?.id) {
    notifyTab(sender.tab.id, "YTDL_DOWNLOAD_STARTED", {
      downloadId,
      filename,
      url: downloadUrl,
    });
  }

  return {
    ok: true,
    downloadId,
    filename,
  };
}

function notifyTab(tabId, type, payload) {
  chrome.tabs.sendMessage(
    tabId,
    {
      type,
      payload,
    },
    () => {
      if (chrome.runtime.lastError) {
        console.debug("[yt-downloader] Unable to notify tab", chrome.runtime.lastError.message);
      }
    }
  );
}

function buildFilename(videoDetails = {}, option = {}) {
  const title = sanitizeTitle(videoDetails.title || videoDetails.videoId || `youtube-${option.itag || "stream"}`);
  const quality = option.qualityLabel ? option.qualityLabel.replace(/\s+/g, "") : null;
  const kind = option.kindLabel ? option.kindLabel.toLowerCase().replace(/\s+/g, "-") : null;
  const extension = determineExtension(option);

  const parts = [title];
  if (quality || kind) {
    const suffix = [quality, kind].filter(Boolean).join("-") || "download";
    parts.push(`[${suffix}]`);
  }

  return `${parts.join(" ")}.${extension}`;
}

function determineExtension(option = {}) {
  const mimeType = option.mimeType || option.raw?.mimeType || "";
  const container = option.container || option.raw?.container || "";
  const mapping = {
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/3gpp": "3gp",
    "audio/webm": "webm",
    "audio/mp4": "m4a",
    "audio/mpeg": "mp3",
    "audio/ogg": "ogg",
  };

  if (mimeType && mapping[mimeType]) {
    return mapping[mimeType];
  }
  if (container) {
    return container;
  }
  return mimeType.includes("audio") ? "m4a" : "mp4";
}

function sanitizeTitle(title) {
  const cleaned = title
    .replace(/[<>:"/\\|?*]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return cleaned || "youtube-download";
}

function triggerDownload(url, filename) {
  return new Promise((resolve, reject) => {
    chrome.downloads.download(
      {
        url,
        filename,
        conflictAction: "uniquify",
        saveAs: false,
      },
      (downloadId) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(downloadId);
      }
    );
  });
}
