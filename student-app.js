/**
 * 學生端完整互動流程（第一至第五階段）
 * 支援：草稿本地保留、重整恢復進度、12/200 字即時檢核、白板輪詢與點選移動小卡、小組任務解鎖
 */

(function (global) {
  var STORAGE_SESSION_KEY = 'stroke_care_student_session_v1';
  var STORAGE_DRAFT_KEY = 'stroke_care_drafts_v1';

  var NOTE_COLORS = ['', 'sticky-note--pink', 'sticky-note--mint', 'sticky-note--lavender'];

  var state = {
    config: null,
    session: null,
    explorePromptText: '',
    summaryPromptText: '',
    boardData: null,
    placingMode: false,
    pollTimer: null
  };

  function $(id) { return document.getElementById(id); }

  function countChars(str) {
    return Array.from(String(str || '').trim()).length;
  }

  function showView(viewId) {
    var views = [
      'view-loading', 'view-entry', 'view-create', 'view-join',
      'view-video', 'view-observe', 'view-ai-explore', 'view-summary',
      'view-board', 'view-group-task'
    ];
    views.forEach(function (id) {
      var el = $(id);
      if (el) el.classList.toggle('hidden', id !== viewId);
    });

    var loggedIn = Boolean(state.session);
    $('switch-account-wrap').classList.toggle('hidden', !loggedIn);

    if (viewId === 'view-board') {
      startBoardPolling();
    } else {
      stopBoardPolling();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function showNotice(boxId, type, text) {
    var box = $(boxId);
    if (!box) return;
    if (!text) {
      box.classList.add('hidden');
      return;
    }
    box.className = 'notice notice--' + type;
    box.textContent = text;
    box.classList.remove('hidden');
  }

  function saveLocalSession(student) {
    try {
      localStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify({
        studentId: student.studentId,
        studentToken: student.studentToken
      }));
    } catch (e) {}
  }

  function loadLocalSession() {
    try {
      var raw = localStorage.getItem(STORAGE_SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function clearLocalSession() {
    try { localStorage.removeItem(STORAGE_SESSION_KEY); } catch (e) {}
  }

  function saveDraft(key, value) {
    try {
      var all = JSON.parse(localStorage.getItem(STORAGE_DRAFT_KEY) || '{}');
      all[key] = value;
      localStorage.setItem(STORAGE_DRAFT_KEY, JSON.stringify(all));
    } catch (e) {}
  }

  function loadDraft(key) {
    try {
      var all = JSON.parse(localStorage.getItem(STORAGE_DRAFT_KEY) || '{}');
      return all[key] || '';
    } catch (e) { return ''; }
  }

  async function copyText(text, noticeId, okMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        showNotice(noticeId, 'success', okMsg);
        return;
      }
    } catch (e) {}
    showNotice(noticeId, 'warning', '您的瀏覽器不支援自動複製，請手動長按全選文字複製。');
  }

  function authPayload(extra) {
    return Object.assign({
      studentId: state.session.student.studentId,
      studentToken: state.session.student.studentToken
    }, extra || {});
  }

  function renderVideoView() {
    var s = state.session;
    $('student-greeting').textContent = s.student.displayName + (s.student.isLeader ? '（組長）' : '（組員）');
    $('display-join-code').textContent = s.group.joinCode;
    $('video-title').textContent = (s.video && s.video.title) || '案例影片';

    var listEl = $('member-list');
    listEl.innerHTML = '';
    (s.group.members || []).forEach(function (m) {
      var li = document.createElement('li');
      li.style.marginBottom = '0.35rem';
      li.textContent = m.displayName + (m.isLeader ? '（組長）' : '');
      listEl.appendChild(li);
    });

    YouTubePlayer.renderPlayer($('student-video-player'), s.video);
    showView('view-video');
  }

  function routeByProgress() {
    var p = state.session && state.session.progress;
    if (p && p.hasExploration) {
      $('exp-topic').value = p.topic || '';
      $('exp-summary').value = p.summary || '';
      updateCharCounters();
      openBoardView();
    } else if (p && p.hasObservation && p.explorePrompt) {
      state.explorePromptText = p.explorePrompt.promptText || '';
      $('explore-prompt-text').textContent = state.explorePromptText;
      showView('view-ai-explore');
    } else {
      renderVideoView();
    }
  }

  async function init() {
    showView('view-loading');
    try {
      var config = await ApiClient.get('getPublicConfig');
      state.config = config;
      if (config && config.courseName) {
        $('course-title').textContent = config.courseName;
        document.title = config.courseName;
      }
      if (config && config.teacherAnnouncement) {
        showNotice('announcement-box', 'warning', config.teacherAnnouncement);
      }
      if (config && config.courseOpen === false) {
        showNotice('entry-notice', 'warning', '目前課程尚未開放加入，請等候老師開啟。');
      }
    } catch (err) {
      showNotice('entry-notice', 'error', '無法連線至課程伺服器：' + (err.message || err));
      showView('view-entry');
      return;
    }

    var saved = loadLocalSession();
    if (saved && saved.studentId && saved.studentToken) {
      try {
        state.session = await ApiClient.post('resumeStudentSession', saved);
        routeByProgress();
        return;
      } catch (e) {
        clearLocalSession();
      }
    }
    showView('view-entry');
  }

  // ===== 建立 / 加入小組 =====
  async function handleCreateGroup(e) {
    e.preventDefault();
    showNotice('create-notice', '', '');
    var btn = $('btn-submit-create');
    btn.disabled = true;
    btn.textContent = '正在建立小組…';
    try {
      state.session = await ApiClient.post('createGroup', {
        displayName: $('create-name').value.trim(),
        studentCode: '',
        expectedSize: Number($('create-size').value || 5)
      });
      saveLocalSession(state.session.student);
      renderVideoView();
    } catch (err) {
      showNotice('create-notice', 'error', err.message || '建立小組失敗');
    } finally {
      btn.disabled = false;
      btn.textContent = '建立小組並取得加入碼';
    }
  }

  async function handleJoinGroup(e) {
    e.preventDefault();
    showNotice('join-notice', '', '');
    var btn = $('btn-submit-join');
    btn.disabled = true;
    btn.textContent = '正在加入小組…';
    try {
      state.session = await ApiClient.post('joinGroup', {
        joinCode: $('join-group-code').value.replace(/\s+/g, ''),
        displayName: $('join-name').value.trim(),
        studentCode: ''
      });
      saveLocalSession(state.session.student);
      routeByProgress();
    } catch (err) {
      showNotice('join-notice', 'error', err.message || '加入小組失敗');
    } finally {
      btn.disabled = false;
      btn.textContent = '加入小組';
    }
  }

  // ===== 第三階段：原始觀察與 AI 提示詞 =====
  async function handleSubmitObservation(e) {
    e.preventDefault();
    showNotice('observe-notice', '', '');
    var obs = $('obs-input').value.trim();
    var q = $('question-input').value.trim();
    if (!obs || !q) {
      showNotice('observe-notice', 'error', '請先填寫你的觀察與疑問。');
      return;
    }

    var btn = $('btn-submit-obs');
    btn.disabled = true;
    btn.textContent = '正在儲存觀察並產生提示詞…';
    try {
      var res = await ApiClient.post('submitObservation', authPayload({
        observation: obs,
        question: q
      }));
      state.explorePromptText = (res.explorePrompt && res.explorePrompt.promptText) || '';
      $('explore-prompt-text').textContent = state.explorePromptText;
      showView('view-ai-explore');
    } catch (err) {
      showNotice('observe-notice', 'error', '儲存失敗（您的文字已保留）：' + (err.message || err));
    } finally {
      btn.disabled = false;
      btn.textContent = '繼續探索';
    }
  }

  async function handleFinishAiExplore() {
    var btn = $('btn-finish-ai');
    btn.disabled = true;
    btn.textContent = '正在載入 AI 彙整提示詞…';
    try {
      var res = await ApiClient.post('getSummaryPrompt', authPayload());
      state.summaryPromptText = res.promptText || '';
      $('summary-prompt-text').textContent = state.summaryPromptText;
      if (!$('exp-topic').value) $('exp-topic').value = loadDraft('exp_topic');
      if (!$('exp-summary').value) $('exp-summary').value = loadDraft('exp_summary');
      updateCharCounters();
      showView('view-summary');
    } catch (err) {
      showNotice('explore-notice', 'error', err.message || '無法取得彙整提示詞');
    } finally {
      btn.disabled = false;
      btn.textContent = '我已經跟 AI 探討完，準備整理';
    }
  }

  function tryAutoSplitAiOutput(rawText) {
    var text = String(rawText || '');
    var m = text.match(/【主題】\s*([\s\S]*?)\s*【探索摘要】\s*([\s\S]*)/);
    if (m) {
      var topic = m[1].trim().replace(/^（|）$/g, '');
      var summary = m[2].trim().replace(/^（|）$/g, '');
      $('exp-topic').value = topic;
      $('exp-summary').value = summary;
      saveDraft('exp_topic', topic);
      saveDraft('exp_summary', summary);
      updateCharCounters();
      showNotice('summary-notice', 'success', '已自動幫您拆分填入「主題」與「探索摘要」，請確認字數後點擊提交！');
      return true;
    }
    return false;
  }

  function updateCharCounters() {
    var tLen = countChars($('exp-topic').value);
    var sLen = countChars($('exp-summary').value);
    var tc = $('topic-counter');
    var sc = $('summary-counter');
    tc.textContent = tLen + ' / 12 字' + (tLen > 12 ? '（請精簡 ' + (tLen - 12) + ' 字）' : '');
    tc.classList.toggle('char-counter--over', tLen > 12);
    sc.textContent = sLen + ' / 300 字' + (sLen > 300 ? '（請精簡 ' + (sLen - 300) + ' 字）' : '');
    sc.classList.toggle('char-counter--over', sLen > 300);
  }

  async function handleSubmitSummary(e) {
    e.preventDefault();
    showNotice('summary-notice', '', '');
    var topic = $('exp-topic').value.trim();
    var summary = $('exp-summary').value.trim();
    var tLen = countChars(topic);
    var sLen = countChars(summary);

    if (tLen === 0) {
      showNotice('summary-notice', 'error', '請先填寫「主題」（12 字以內）。');
      return;
    }
    if (tLen > 12) {
      showNotice('summary-notice', 'error', '主題目前 ' + tLen + ' 字，超過 12 字上限，請先精簡再提交。');
      return;
    }
    if (sLen === 0) {
      showNotice('summary-notice', 'error', '請先填寫「探索摘要」（300 字以內）。');
      return;
    }
    if (sLen > 300) {
      showNotice('summary-notice', 'error', '探索摘要目前 ' + sLen + ' 字，超過 300 字上限，請先精簡再提交。');
      return;
    }

    var btn = $('btn-submit-summary');
    btn.disabled = true;
    btn.textContent = '正在提交探索成果…';
    try {
      await ApiClient.post('submitExploration', authPayload({ topic: topic, summary: summary }));
      openBoardView();
    } catch (err) {
      showNotice('summary-notice', 'error', '提交失敗（您的文字已保留）：' + (err.message || err));
    } finally {
      btn.disabled = false;
      btn.textContent = '提交探索成果';
    }
  }

  // ===== 第四階段：小組便利貼白板 =====
  async function openBoardView() {
    showView('view-board');
    await fetchAndRenderBoard();
  }

  async function fetchAndRenderBoard() {
    if (!state.session) return;
    try {
      var data = await ApiClient.post('getGroupBoard', authPayload());
      state.boardData = data;
      renderBoard(data);
    } catch (err) {
      showNotice('board-notice', 'error', '同步白板失敗：' + (err.message || err));
    }
  }

  function renderBoard(data) {
    $('board-progress-text').textContent =
      '小組完成進度：' + data.completedCount + ' / ' + data.totalMembers + ' 位組員已完成個人探索' +
      (data.manualUnlocked ? '（老師已手動開啟小組任務）' : '');

    $('btn-reveal-task').classList.toggle('hidden', !data.canUnlock);

    var canvas = $('board-canvas');
    canvas.innerHTML = '';

    (data.cards || []).forEach(function (card, idx) {
      var el = document.createElement('div');
      var colorClass = NOTE_COLORS[idx % NOTE_COLORS.length];
      el.className = 'sticky-note board-card ' + colorClass + (card.isMine ? ' board-card--mine' : '');
      el.style.left = card.x + '%';
      el.style.top = card.y + '%';

      el.innerHTML =
        '<div class="board-card__name">' + escapeHtml(card.displayName) + (card.isMine ? '（我）' : '') + '</div>' +
        '<div class="board-card__topic">' + escapeHtml(card.topic) + '</div>';

      el.addEventListener('click', function (ev) {
        if (state.placingMode) return;
        ev.stopPropagation();
        openCardModal(card);
      });
      canvas.appendChild(el);
    });
  }

  function openCardModal(card) {
    $('modal-card-author').textContent = card.displayName + (card.isLeader ? '（組長）' : '');
    $('modal-card-topic').textContent = card.topic;
    $('modal-card-summary').textContent = card.summary;
    $('card-modal').classList.remove('hidden');
  }

  async function handleCanvasClick(ev) {
    if (!state.placingMode) return;
    var canvas = $('board-canvas');
    var rect = canvas.getBoundingClientRect();
    var xPct = Math.round(((ev.clientX - rect.left) / rect.width) * 100);
    var yPct = Math.round(((ev.clientY - rect.top) / rect.height) * 100);
    xPct = Math.max(2, Math.min(72, xPct));
    yPct = Math.max(2, Math.min(75, yPct));

    state.placingMode = false;
    canvas.classList.remove('board-canvas--placing');
    $('btn-toggle-place-mode').textContent = '點選白板調整我的便利貼位置';

    try {
      await ApiClient.post('updateCardPosition', authPayload({ x: xPct, y: yPct }));
      showNotice('board-notice', 'success', '已更新您的便利貼位置。');
      await fetchAndRenderBoard();
    } catch (err) {
      showNotice('board-notice', 'error', err.message || '移動便利貼失敗');
    }
  }

  function startBoardPolling() {
    stopBoardPolling();
    var sec = (state.config && state.config.boardPollSeconds) || 8;
    state.pollTimer = setInterval(fetchAndRenderBoard, sec * 1000);
  }

  function stopBoardPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  // ===== 第五階段：揭曉小組討論視角與提交小組成果 =====
  async function handleRevealTask() {
    var btn = $('btn-reveal-task');
    btn.disabled = true;
    btn.textContent = '正在揭曉小組任務…';
    try {
      var task = await ApiClient.post('revealGroupTask', authPayload());
      $('task-perspective-title').textContent = task.perspective;
      $('task-perspective-guide').textContent = task.guide;

      var isLeader = state.session.student.isLeader;
      var roleLabelMap = {
        '病人視角': '病人（先生）',
        '家屬視角': '照顧者（太太）',
        '護理視角': '護理師'
      };
      var roleLabel = roleLabelMap[task.perspective] || task.perspective;
      $('task-role-hint').innerHTML = isLeader
        ? '請與組員討論後，由組長代表填寫並提交以下三項小組共同成果。<br><strong style="color: var(--color-pink-accent);">提醒：填答時請緊扣「' + escapeHtml(roleLabel) + '」的觀點作答！</strong>'
        : '請與組員一起依「<strong>' + escapeHtml(roleLabel) + '</strong>」的觀點討論，最後由組長代表提交小組共同成果（組員可檢視已提交內容）。';

      var existing = state.boardData && state.boardData.groupResult;
      if (existing) {
        $('grp-topic').value = existing.topic || '';
        $('grp-finding').value = existing.finding || '';
        $('grp-action').value = existing.action || '';
      }

      $('grp-topic').disabled = !isLeader;
      $('grp-finding').disabled = !isLeader;
      $('grp-action').disabled = !isLeader;
      $('btn-submit-group-result').classList.toggle('hidden', !isLeader);

      showView('view-group-task');
    } catch (err) {
      showNotice('board-notice', 'error', err.message || '無法揭曉小組任務');
    } finally {
      btn.disabled = false;
      btn.textContent = '揭曉小組任務';
    }
  }

  async function handleSubmitGroupResult(e) {
    e.preventDefault();
    showNotice('task-notice', '', '');
    var btn = $('btn-submit-group-result');
    btn.disabled = true;
    btn.textContent = '正在提交小組成果…';
    try {
      await ApiClient.post('submitGroupResult', authPayload({
        topic: $('grp-topic').value.trim(),
        finding: $('grp-finding').value.trim(),
        careAction: $('grp-action').value.trim()
      }));
      showNotice('task-notice', 'success', '已成功提交小組共同成果！全班報告時將顯示這份成果。');
    } catch (err) {
      showNotice('task-notice', 'error', err.message || '提交小組成果失敗');
    } finally {
      btn.disabled = false;
      btn.textContent = '提交小組共同成果';
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function bindEvents() {
    $('btn-go-create').addEventListener('click', function () { showView('view-create'); });
    $('btn-go-join').addEventListener('click', function () { showView('view-join'); });
    $('btn-back-from-create').addEventListener('click', function () { showView('view-entry'); });
    $('btn-back-from-join').addEventListener('click', function () { showView('view-entry'); });
    $('form-create').addEventListener('submit', handleCreateGroup);
    $('form-join').addEventListener('submit', handleJoinGroup);

    $('btn-copy-join-code').addEventListener('click', function () {
      if (state.session) copyText(state.session.group.joinCode, 'video-notice', '已複製 6 位數加入碼：' + state.session.group.joinCode);
    });
    $('btn-refresh-members').addEventListener('click', async function () {
      try {
        state.session = await ApiClient.post('resumeStudentSession', authPayload());
        renderVideoView();
      } catch (err) {
        showNotice('video-notice', 'error', err.message || '更新失敗');
      }
    });
    $('btn-next-observe').addEventListener('click', function () {
      if (!$('obs-input').value) $('obs-input').value = loadDraft('obs_input');
      if (!$('question-input').value) $('question-input').value = loadDraft('question_input');
      showView('view-observe');
    });
    $('btn-back-to-video').addEventListener('click', renderVideoView);

    $('obs-input').addEventListener('input', function (e) { saveDraft('obs_input', e.target.value); });
    $('question-input').addEventListener('input', function (e) { saveDraft('question_input', e.target.value); });
    $('form-observe').addEventListener('submit', handleSubmitObservation);

    $('btn-copy-explore-prompt').addEventListener('click', function () {
      copyText(state.explorePromptText, 'explore-notice', '已複製提示詞！請貼到 ChatGPT 或 Gemini 開始探索。');
    });
    $('btn-finish-ai').addEventListener('click', handleFinishAiExplore);

    $('btn-copy-summary-prompt').addEventListener('click', function () {
      copyText(state.summaryPromptText, 'summary-notice', '已複製 AI 彙整提示詞！請貼回剛才的 AI 對話。');
    });
    ['input', 'change'].forEach(function (evt) {
      $('exp-topic').addEventListener(evt, function (e) {
        if (!tryAutoSplitAiOutput(e.target.value)) {
          saveDraft('exp_topic', e.target.value);
          updateCharCounters();
        }
      });
      $('exp-summary').addEventListener(evt, function (e) {
        if (!tryAutoSplitAiOutput(e.target.value)) {
          saveDraft('exp_summary', e.target.value);
          updateCharCounters();
        }
      });
    });
    ['exp-topic', 'exp-summary'].forEach(function (id) {
      $(id).addEventListener('paste', function () {
        setTimeout(function () {
          if (!tryAutoSplitAiOutput($(id).value)) {
            saveDraft(id === 'exp-topic' ? 'exp_topic' : 'exp_summary', $(id).value);
            updateCharCounters();
          }
        }, 0);
      });
    });
    $('form-summary').addEventListener('submit', handleSubmitSummary);
    $('btn-back-to-explore').addEventListener('click', function () { showView('view-ai-explore'); });

    $('btn-toggle-place-mode').addEventListener('click', function () {
      state.placingMode = !state.placingMode;
      $('board-canvas').classList.toggle('board-canvas--placing', state.placingMode);
      $('btn-toggle-place-mode').textContent = state.placingMode
        ? '請直接點選下方白板空白處放置您的便利貼（按此取消）'
        : '點選白板調整我的便利貼位置';
    });
    $('board-canvas').addEventListener('click', handleCanvasClick);
    $('btn-close-modal').addEventListener('click', function () { $('card-modal').classList.add('hidden'); });
    $('card-modal').addEventListener('click', function (e) {
      if (e.target === $('card-modal')) $('card-modal').classList.add('hidden');
    });
    $('btn-edit-my-summary').addEventListener('click', handleFinishAiExplore);
    $('btn-refresh-board').addEventListener('click', fetchAndRenderBoard);
    $('btn-reveal-task').addEventListener('click', handleRevealTask);

    $('form-group-result').addEventListener('submit', handleSubmitGroupResult);
    $('btn-back-to-board').addEventListener('click', openBoardView);

    $('btn-switch-account').addEventListener('click', function () {
      if (window.confirm('確定要切換身分並返回首頁嗎？（原紀錄仍會保留在系統中）')) {
        stopBoardPolling();
        clearLocalSession();
        state.session = null;
        showView('view-entry');
      }
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    bindEvents();
    init();
  });
})(window);
