/**
 * 前端 YouTube 網址解析與播放器元件
 * 支援：watch?v=、youtu.be、shorts、embed 與 11 碼影片 ID
 */

(function (global) {
  function parseYouTubeUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') {
      return { valid: false, videoId: '', embedUrl: '', error: '尚未填寫 YouTube 連結' };
    }
    var trimmed = rawUrl.trim();
    if (!trimmed) {
      return { valid: false, videoId: '', embedUrl: '', error: '尚未填寫 YouTube 連結' };
    }

    var idRegex = /^[a-zA-Z0-9_-]{11}$/;
    if (idRegex.test(trimmed)) {
      return buildResult(trimmed);
    }

    var patterns = [
      /(?:youtube\.com\/watch\?(?:.*&)?v=)([a-zA-Z0-9_-]{11})/,
      /(?:youtu\.be\/)([a-zA-Z0-9_-]{11})/,
      /(?:youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/,
      /(?:youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
      /(?:youtube-nocookie\.com\/embed\/)([a-zA-Z0-9_-]{11})/
    ];

    for (var i = 0; i < patterns.length; i++) {
      var match = trimmed.match(patterns[i]);
      if (match && match[1] && idRegex.test(match[1])) {
        return buildResult(match[1]);
      }
    }

    return {
      valid: false,
      videoId: '',
      embedUrl: '',
      error: '無法辨識的 YouTube 連結格式，請確認網址是否正確。'
    };
  }

  function buildResult(videoId) {
    return {
      valid: true,
      videoId: videoId,
      embedUrl: 'https://www.youtube-nocookie.com/embed/' + videoId + '?rel=0&modestbranding=1',
      watchUrl: 'https://www.youtube.com/watch?v=' + videoId,
      error: ''
    };
  }

  /**
   * 將影片渲染到指定容器，若無法播放則顯示友善提示
   */
  function renderPlayer(containerEl, video) {
    containerEl.innerHTML = '';
    var wrapper = document.createElement('div');
    wrapper.className = 'video-frame-wrapper';

    if (!video || !video.urlValid || !video.embedUrl) {
      var fallback = document.createElement('div');
      fallback.className = 'video-fallback';
      fallback.innerHTML =
        '<p><strong>目前無法載入這部影片</strong></p>' +
        '<p class="text-secondary">' + escapeHtml((video && video.urlError) || '老師尚未設定影片連結，或影片目前無法播放。') + '</p>' +
        '<p class="text-secondary">請通知老師確認 Google Sheets「影片管理」中的 YouTube 連結是否已設為「不公開列出」並允許嵌入。</p>';
      wrapper.appendChild(fallback);
      containerEl.appendChild(wrapper);
      return;
    }

    var iframe = document.createElement('iframe');
    iframe.src = video.embedUrl;
    iframe.title = video.title || '教學案例影片';
    iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    wrapper.appendChild(iframe);
    containerEl.appendChild(wrapper);

    var hint = document.createElement('p');
    hint.className = 'text-secondary';
    hint.style.marginTop = '0.75rem';
    hint.innerHTML =
      '若播放器顯示「影片無法播放」或禁止嵌入，請通知老師確認 YouTube 隱私與嵌入設定。';
    containerEl.appendChild(hint);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  var exported = {
    parseYouTubeUrl: parseYouTubeUrl,
    renderPlayer: renderPlayer
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    global.YouTubePlayer = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
