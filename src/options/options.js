const STORAGE_KEY = "ytdl-preferences";
const DEFAULTS = {
  streamType: "video+audio",
  quality: "0",
};

function $(id) {
  return document.getElementById(id);
}

async function getPreferences() {
  return new Promise((resolve) => {
    chrome.storage.sync.get([STORAGE_KEY], (result) => {
      const stored = result?.[STORAGE_KEY];
      if (!stored) {
        resolve({ ...DEFAULTS });
        return;
      }
      resolve({ ...DEFAULTS, ...stored });
    });
  });
}

async function savePreferences(preferences) {
  return new Promise((resolve, reject) => {
    chrome.storage.sync.set({
      [STORAGE_KEY]: preferences,
    }, () => {
      if (chrome.runtime.lastError) {
        reject(chrome.runtime.lastError);
        return;
      }
      resolve();
    });
  });
}

function showStatus(message, isError = false) {
  const status = $("status");
  status.textContent = message;
  status.style.color = isError ? "#ff8a80" : "#a5d6a7";

  setTimeout(() => {
    status.textContent = "";
  }, 3200);
}

async function restoreOptions() {
  try {
    const preferences = await getPreferences();
    $("streamType").value = preferences.streamType;
    $("quality").value = preferences.quality;
  } catch (error) {
    showStatus("Failed to load preferences.", true);
    console.error("[yt-downloader:options] load error", error);
  }
}

async function handleSave() {
  const preferences = {
    streamType: $("streamType").value,
    quality: $("quality").value,
  };

  try {
    await savePreferences(preferences);
    showStatus("Preferences saved.");
  } catch (error) {
    showStatus("Failed to save preferences.", true);
    console.error("[yt-downloader:options] save error", error);
  }
}

function init() {
  restoreOptions();
  $("save").addEventListener("click", handleSave);
}

init();
