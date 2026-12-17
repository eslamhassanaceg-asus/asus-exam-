'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = 'exam_attempt_v1';
  const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

  const state = {
    info: null,
    token: null,
    questions: [],
    answers: {},
    index: 0,
    endsAt: 0,
    tick: null,
    busy: false,
    submitted: false,
  };

  function show(screen) {
    for (const id of ['screen-start', 'screen-exam', 'screen-result']) {
      $(id).hidden = id !== screen;
    }
    window.scrollTo(0, 0);
  }

  function saveSession() {
    try {
      if (state.token) {
        sessionStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ token: state.token, answers: state.answers, index: state.index })
        );
      } else {
        sessionStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      /* storage may be unavailable */
    }
  }

  function loadSession() {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed.token === 'string' ? parsed : null;
    } catch {
      return null;
    }
  }

  function clearSession() {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }

  function toast(message, isError) {
    const el = document.createElement('div');
    el.className = 'toast' + (isError ? ' err' : '');
    el.textContent = message;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  async function api(path, options) {
    const res = await fetch(path, {
      method: (options && options.method) || 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: options && options.body ? JSON.stringify(options.body) : undefined,
      credentials: 'same-origin',
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data: data || {} };
  }

  /* ---------------- start screen ---------------- */

  function paintInfo(info) {
    state.info = info;
    document.title = info.examTitle;
    $('brand-name').textContent = info.brandName;
    $('brand-name-2').textContent = info.brandName;
    $('brand-tag').textContent = info.brandTagline || '';
    $('exam-title').textContent = info.examTitle;
    $('exam-intro').textContent = info.examIntro;
    const facts = $('facts');
    facts.textContent = '';
    const items = [
      info.questionCount + ' questions',
      info.durationMinutes + ' minutes',
      'Multiple choice',
      'Result shown after submission',
    ];
    for (const text of items) {
      const li = document.createElement('li');
      li.textContent = text;
      facts.appendChild(li);
    }
    $('start-fine').textContent =
      'The timer starts the moment you press "Start exam". If you close the page by mistake, open it again in the same browser and your answers will still be there.';
  }

  function fieldError(wrapId, on) {
    const wrap = $(wrapId);
    if (wrap) wrap.classList.toggle('invalid', !!on);
  }

  function validateStart(payload) {
    const errors = {};
    if (payload.name.trim().length < 2) errors['wrap-name'] = true;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(payload.email.trim())) errors['wrap-email'] = true;
    if (!payload.account.trim()) errors['wrap-account'] = true;
    if (!payload.branch.trim()) errors['wrap-branch'] = true;
    for (const id of ['wrap-name', 'wrap-email', 'wrap-account', 'wrap-branch']) fieldError(id, !!errors[id]);
    return Object.keys(errors).length === 0;
  }

  async function onStart(event) {
    event.preventDefault();
    if (state.busy) return;
    const payload = {
      name: $('f-name').value,
      email: $('f-email').value,
      account: $('f-account').value,
      branch: $('f-branch').value,
    };
    if (!validateStart(payload)) return;

    state.busy = true;
    $('start-btn').disabled = true;
    $('start-btn').textContent = 'Preparing…';
    const errBox = $('start-error');
    errBox.hidden = true;

    const { ok, status, data } = await api('/api/exam/start', { method: 'POST', body: payload });

    state.busy = false;
    $('start-btn').disabled = false;
    $('start-btn').textContent = 'Start exam';

    if (!ok) {
      if (status === 409) {
        errBox.textContent = 'This email has already submitted the exam. If that is not right, contact the administrator.';
      } else if (status === 400 && data.fields) {
        errBox.textContent = 'Check your details: ' + Object.values(data.fields).join(' ');
      } else if (status === 503) {
        errBox.textContent = 'The exam is not ready yet. Contact the administrator.';
      } else {
        errBox.textContent = 'Connection problem. Please try again.';
      }
      errBox.hidden = false;
      return;
    }

    state.token = data.token;
    state.questions = data.questions;
    state.answers = {};
    state.index = 0;
    state.endsAt = data.endsAt;
    state.submitted = false;
    saveSession();
    startExam();
  }

  /* ---------------- exam screen ---------------- */

  function startExam() {
    show('screen-exam');
    renderQuestion();
    startTimer();
  }

  function renderQuestion() {
    const q = state.questions[state.index];
    if (!q) return;
    $('q-text').textContent = q.text;
    const box = $('options');
    box.textContent = '';
    q.options.forEach((text, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'option' + (state.answers[q.id] === i ? ' selected' : '');
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', state.answers[q.id] === i ? 'true' : 'false');
      const key = document.createElement('span');
      key.className = 'key';
      key.textContent = LETTERS[i] || String(i + 1);
      const label = document.createElement('span');
      label.className = 'txt';
      label.dir = 'auto';
      label.textContent = text;
      btn.appendChild(key);
      btn.appendChild(label);
      btn.addEventListener('click', () => choose(q.id, i));
      box.appendChild(btn);
    });

    $('q-counter').textContent = 'Question ' + (state.index + 1) + ' of ' + state.questions.length;
    const answered = Object.keys(state.answers).length;
    $('answered-count').textContent = 'Answered ' + answered + ' of ' + state.questions.length;
    $('progress-fill').style.width =
      Math.round(((state.index + 1) / state.questions.length) * 100) + '%';
    $('btn-prev').disabled = state.index === 0;
    const last = state.index === state.questions.length - 1;
    $('btn-next').textContent = last ? 'Finish and submit' : 'Next';
  }

  function choose(questionId, optionIndex) {
    state.answers[questionId] = optionIndex;
    saveSession();
    renderQuestion();
    api('/api/exam/answer', {
      method: 'POST',
      body: { token: state.token, questionId: questionId, chosen: optionIndex },
    }).catch(() => {});
  }

  function startTimer() {
    stopTimer();
    const paint = () => {
      const left = Math.max(0, state.endsAt - Date.now());
      const totalSeconds = Math.ceil(left / 1000);
      const minutes = Math.floor(totalSeconds / 60);
      const seconds = totalSeconds % 60;
      $('timer-value').textContent = String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0');
      $('timer').classList.toggle('low', left < 60 * 1000);
      if (left <= 0) {
        stopTimer();
        if (!state.submitted) submit(true);
      }
    };
    paint();
    state.tick = setInterval(paint, 500);
  }

  function stopTimer() {
    if (state.tick) clearInterval(state.tick);
    state.tick = null;
  }

  /* ---------------- submit ---------------- */

  function askSubmit() {
    const unanswered = state.questions.length - Object.keys(state.answers).length;
    const text = $('modal-text');
    if (unanswered > 0) {
      text.textContent =
        'You still have ' + unanswered + ' unanswered question' + (unanswered === 1 ? '' : 's') +
        '. If you submit now, they are marked wrong. Submit anyway?';
    } else {
      text.textContent = 'You answered every question. Nothing can be changed after you submit. Submit?';
    }
    $('modal-confirm').disabled = false;
    $('modal').hidden = false;
  }

  function closeModal() {
    $('modal').hidden = true;
  }

  async function submit(auto) {
    if (state.busy || state.submitted) return;
    state.busy = true;
    closeModal();
    $('btn-next').disabled = true;
    $('btn-next').textContent = 'Submitting…';
    const answers = state.questions.map((q) => ({
      id: q.id,
      chosen: Object.prototype.hasOwnProperty.call(state.answers, q.id) ? state.answers[q.id] : null,
    }));
    const { ok, status, data } = await api('/api/exam/submit', {
      method: 'POST',
      body: { token: state.token, answers: answers },
    });
    state.busy = false;
    stopTimer();

    if (status === 410) {
      state.submitted = true;
      clearSession();
      showResult(
        {
          percent: null,
          score: null,
          maxScore: null,
          correctCount: null,
          total: state.questions.length,
          durationSeconds: null,
        },
        { expired: true, auto: !!auto }
      );
      return;
    }
    if (!ok && !(status === 200 && data && data.alreadySubmitted)) {
      $('btn-next').disabled = false;
      $('btn-next').textContent = 'Finish and submit';
      toast('We could not submit right now. Please try again.', true);
      return;
    }
    state.submitted = true;
    clearSession();
    showResult(data, { auto: !!auto });
  }

  /* ---------------- result screen ---------------- */

  function formatDuration(seconds) {
    if (seconds === null || seconds === undefined) return '—';
    const m = Math.floor(seconds / 60);
    const s = Math.round(seconds % 60);
    return m + 'm ' + String(s).padStart(2, '0') + 's';
  }

  function showResult(data, flags) {
    const info = state.info || {};
    show('screen-result');
    const grid = $('result-grid');
    grid.textContent = '';
    const ring = $('score-ring');
    const badge = $('result-badge');
    const title = $('result-title');
    const line = $('result-line');

    if (flags.expired) {
      badge.className = 'result-badge fail';
      badge.textContent = 'Time is up';
      ring.style.setProperty('--p', '0');
      $('score-percent').textContent = '—';
      title.textContent = 'Time is up';
      line.textContent =
        'The time ran out before you submitted, so your saved answers were submitted. Contact the administrator if you need your result.';
      addCell(grid, 'Questions', String(data.total || state.questions.length));
      addCell(grid, 'Time', 'Ended');
      $('result-note').textContent = info.resultNote || '';
      return;
    }

    const percent = data.percent === null || data.percent === undefined ? null : Number(data.percent);
    const showScore = info.showScore !== false && percent !== null;

    if (!showScore) {
      badge.className = 'result-badge';
      badge.textContent = 'Submitted';
      ring.hidden = true;
      title.textContent = 'Your answers have been submitted';
      line.textContent = 'The result is with the administrator.';
      $('result-note').textContent = info.resultNote || '';
      return;
    }

    ring.hidden = false;
    ring.style.setProperty('--p', String(Math.max(0, Math.min(100, percent))));
    $('score-percent').textContent = percent + '%';
    if (data.passed) {
      badge.className = 'result-badge';
      badge.textContent = 'Passed';
      title.textContent = 'You passed';
    } else {
      badge.className = 'result-badge fail';
      badge.textContent = 'Not passed';
      title.textContent = 'Below the pass mark';
    }
    line.textContent = 'Your score is ' + data.score + ' out of ' + data.maxScore + '.';
    addCell(grid, 'Score', String(data.score) + ' / ' + data.maxScore, true);
    addCell(grid, 'Correct', String(data.correctCount) + ' of ' + data.total);
    addCell(grid, 'Time', formatDuration(data.durationSeconds));
    $('result-note').textContent = info.resultNote || '';
  }

  function addCell(grid, label, value, ltr) {
    const box = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    if (ltr) dd.className = 'ltr-num';
    dd.textContent = value;
    box.appendChild(dt);
    box.appendChild(dd);
    grid.appendChild(box);
  }

  /* ---------------- resume ---------------- */

  async function tryResume(saved) {
    const { ok, status, data } = await api('/api/exam/resume?token=' + encodeURIComponent(saved.token));
    if (!ok) {
      if (status === 409) {
        clearSession();
        const errBox = $('start-error');
        errBox.textContent = 'This exam has already been submitted.';
        errBox.hidden = false;
      }
      return false;
    }
    state.token = saved.token;
    state.questions = data.questions;
    state.answers = {};
    for (const [qid, chosen] of Object.entries(data.saved || {})) state.answers[Number(qid)] = chosen;
    state.index = Math.min(Math.max(0, Number(saved.index) || 0), data.questions.length - 1);
    state.endsAt = data.endsAt;
    if (Date.now() > state.endsAt) return false;
    startExam();
    return true;
  }

  /* ---------------- boot ---------------- */

  async function boot() {
    const { ok, data } = await api('/api/exam/info');
    if (!ok) {
      const errBox = $('start-error');
      errBox.textContent = 'This page is not available right now. Try refreshing in a moment.';
      errBox.hidden = false;
      return;
    }
    paintInfo(data);
    wire();

    const saved = loadSession();
    if (saved) {
      const resumed = await tryResume(saved);
      if (resumed) return;
    }

    show('screen-start');
  }

  function wire() {
    $('start-form').addEventListener('submit', onStart);
    $('btn-prev').addEventListener('click', () => {
      if (state.index > 0) {
        state.index -= 1;
        saveSession();
        renderQuestion();
      }
    });
    $('btn-next').addEventListener('click', () => {
      if (state.index < state.questions.length - 1) {
        state.index += 1;
        saveSession();
        renderQuestion();
      } else {
        askSubmit();
      }
    });
    $('modal-cancel').addEventListener('click', closeModal);
    $('modal-confirm').addEventListener('click', () => submit(false));
    $('modal').addEventListener('click', (event) => {
      if (event.target === $('modal')) closeModal();
    });
  }

  boot();
})();
