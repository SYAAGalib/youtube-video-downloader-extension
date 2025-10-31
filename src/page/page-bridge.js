(() => {
  const REQUEST_EVENT = "ytdl:request-player";
  const RESPONSE_EVENT = "ytdl:player-data";

  function safeClone(value) {
    try {
      return value ? JSON.parse(JSON.stringify(value)) : null;
    } catch (error) {
      console.warn("[yt-downloader:bridge] Failed to clone value", error);
      return null;
    }
  }

  function normalizeUrl(url) {
    if (!url) return null;
    if (url.startsWith("//")) {
      return `https:${url}`;
    }
    if (!/^https?:/i.test(url)) {
      return `https://www.youtube.com${url}`;
    }
    return url;
  }

  function getPlayerResponse() {
    if (window.ytInitialPlayerResponse) {
      return window.ytInitialPlayerResponse;
    }

    const player = document.getElementById("movie_player");
    if (player && typeof player.getPlayerResponse === "function") {
      const response = player.getPlayerResponse();
      if (response) {
        return response;
      }
    }

    const ytplayerConfig = window.ytplayer?.config;
    if (ytplayerConfig?.args?.player_response) {
      try {
        return JSON.parse(ytplayerConfig.args.player_response);
      } catch (error) {
        console.warn("[yt-downloader:bridge] Failed to parse ytplayer.config player_response", error);
      }
    }

    return null;
  }

  function getPlayerJsUrl() {
    const ytcfg = window.ytcfg;
    if (ytcfg && typeof ytcfg.get === "function") {
      const playerUrl = ytcfg.get("PLAYER_JS_URL") || ytcfg.get("PLAYER_JS");
      if (playerUrl) {
        return normalizeUrl(playerUrl);
      }
    }

    const assetsUrl = window.ytplayer?.config?.assets?.js;
    if (assetsUrl) {
      return normalizeUrl(assetsUrl);
    }

    return null;
  }

  function dispatchResponse(detail) {
    window.dispatchEvent(
      new CustomEvent(RESPONSE_EVENT, {
        detail,
      })
    );
  }

  window.addEventListener(REQUEST_EVENT, (event) => {
    const requestId = event?.detail?.requestId;
    if (!requestId) {
      return;
    }

    try {
      const playerResponse = getPlayerResponse();
      if (!playerResponse) {
        dispatchResponse({
          requestId,
          success: false,
          message: "Player response not available yet.",
        });
        return;
      }

      const normalized = safeClone(playerResponse);
      const playerUrl = getPlayerJsUrl();

      dispatchResponse({
        requestId,
        success: true,
        playerResponse: normalized,
        playerUrl,
      });
    } catch (error) {
      console.error("[yt-downloader:bridge] Failed to collect player data", error);
      dispatchResponse({
        requestId,
        success: false,
        message: "Failed to access YouTube player data.",
      });
    }
  });
})();
