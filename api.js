/**
 * GitHub Pages ↔ Google Apps Script 跨網域通訊模組
 *
 * 為什麼 POST 使用 text/plain;charset=utf-8？
 * Google Apps Script Web App 不支援瀏覽器的 CORS Preflight (OPTIONS) 請求。
 * 使用 text/plain 屬於 CORS Simple Request，不會觸發 OPTIONS，
 * 搭配 redirect: 'follow' 即可正常接收 GAS 回傳的 JSON 資料。
 */

(function (global) {
  function getGasUrl() {
    var saved = '';
    try {
      saved = localStorage.getItem(global.APP_CONFIG.STORAGE_KEY_GAS_URL) || '';
    } catch (e) {}
    return (saved || global.APP_CONFIG.DEFAULT_GAS_URL || '').trim();
  }

  function setGasUrl(url) {
    var clean = String(url || '').trim();
    try {
      if (clean) {
        localStorage.setItem(global.APP_CONFIG.STORAGE_KEY_GAS_URL, clean);
      } else {
        localStorage.removeItem(global.APP_CONFIG.STORAGE_KEY_GAS_URL);
      }
    } catch (e) {}
    return clean;
  }

  async function fetchWithTimeout(url, options) {
    var controller = new AbortController();
    var timeoutMs = (global.APP_CONFIG && global.APP_CONFIG.REQUEST_TIMEOUT_MS) || 15000;
    var timer = setTimeout(function () {
      controller.abort();
    }, timeoutMs);

    try {
      var res = await fetch(url, Object.assign({}, options, {
        signal: controller.signal,
        redirect: 'follow'
      }));
      if (!res.ok) {
        throw new Error('伺服器回應異常（HTTP ' + res.status + '）');
      }
      var text = await res.text();
      try {
        return JSON.parse(text);
      } catch (parseErr) {
        throw new Error('後端回傳格式非 JSON，請確認 GAS Web App 已部署為「所有人皆可存取」。');
      }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('連線逾時，請檢查網路狀態後再試一次。');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function apiGet(action, params) {
    var baseUrl = getGasUrl();
    if (!baseUrl) {
      throw new Error('尚未設定 GAS 後端網址，請先於頁面上方填入部署網址。');
    }
    var query = new URLSearchParams();
    query.set('action', action);
    query.set('_t', String(Date.now()));
    if (params) {
      Object.keys(params).forEach(function (k) {
        if (params[k] !== undefined && params[k] !== null) {
          query.set(k, String(params[k]));
        }
      });
    }
    var sep = baseUrl.indexOf('?') === -1 ? '?' : '&';
    var data = await fetchWithTimeout(baseUrl + sep + query.toString(), {
      method: 'GET'
    });
    if (!data.ok) {
      throw new Error(data.error || '讀取資料失敗');
    }
    return data.data;
  }

  async function apiPost(action, payload) {
    var baseUrl = getGasUrl();
    if (!baseUrl) {
      throw new Error('尚未設定 GAS 後端網址，請先於頁面上方填入部署網址。');
    }
    var bodyObj = Object.assign({}, payload || {}, { action: action });
    var data = await fetchWithTimeout(baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify(bodyObj)
    });
    if (!data.ok) {
      throw new Error(data.error || '寫入資料失敗');
    }
    return data.data;
  }

  global.ApiClient = {
    getGasUrl: getGasUrl,
    setGasUrl: setGasUrl,
    get: apiGet,
    post: apiPost
  };
})(window);
