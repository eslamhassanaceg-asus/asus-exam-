'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const MAX_QUESTIONS = 20;

  const state = {
    me: null,
    permissions: {},
    settings: null,
    accounts: [],
    questions: [],
    attempts: [],
    attemptId: null,
    editing: null,
    editorOptions: [],
    editorCorrect: 0,
  };

  /* ---------------- helpers ---------------- */

  async function api(path, options) {
    const opts = options || {};
    const res = await fetch(path, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (res.status === 401 && path !== '/api/admin/login') {
      showLogin();
    }
    return { ok: res.ok, status: res.status, data: data || {} };
  }

  function toast(message, isError) {
    const el = document.createElement('div');
    el.className = 'toast' + (isError ? ' err' : '');
    el.textContent = message;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2800);
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function formatDate(ms) {
    if (!ms) return '—';
    return new Date(ms).toLocaleString('en-GB', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function confirmDialog(title, text, confirmLabel) {
    return new Promise((resolve) => {
      $('confirm-title').textContent = title;
      $('confirm-text').textContent = text;
      $('confirm-yes').textContent = confirmLabel || 'Confirm';
      $('confirm-modal').hidden = false;
      const done = (value) => {
        $('confirm-modal').hidden = true;
        $('confirm-yes').removeEventListener('click', onYes);
        $('confirm-no').removeEventListener('click', onNo);
        resolve(value);
      };
      const onYes = () => done(true);
      const onNo = () => done(false);
      $('confirm-yes').addEventListener('click', onYes);
      $('confirm-no').addEventListener('click', onNo);
    });
  }

  /* ---------------- auth ---------------- */

  function showLogin() {
    $('screen-login').hidden = false;
    $('screen-dash').hidden = true;
    $('l-password').value = '';
    setTimeout(() => $('l-username').focus(), 40);
  }

  function paintBrand(name) {
    $('brand-name').textContent = name;
    $('brand-name-2').textContent = name;
    document.title = 'Admin panel · ' + name;
  }

  async function onLogin(event) {
    event.preventDefault();
    const username = $('l-username').value.trim();
    const password = $('l-password').value;
    const errBox = $('login-error');
    errBox.hidden = true;
    if (!username || !password) {
      errBox.textContent = 'Enter your username and password.';
      errBox.hidden = false;
      return;
    }
    $('login-btn').disabled = true;
    $('login-btn').textContent = 'Signing in…';
    const { ok, status } = await api('/api/admin/login', { method: 'POST', body: { username, password } });
    $('login-btn').disabled = false;
    $('login-btn').textContent = 'Sign in';
    if (!ok) {
      if (status === 429) {
        errBox.textContent = 'Too many failed attempts. Wait 15 minutes and try again.';
      } else {
        errBox.textContent = 'Wrong username or password.';
      }
      errBox.hidden = false;
      $('l-password').value = '';
      return;
    }
    $('l-password').value = '';
    await enterDash();
  }

  function applyPermissions() {
    const perms = state.permissions || {};
    $('tab-btn-settings').hidden = !perms.canManageSettings;
    $('tab-btn-access').hidden = !perms.canManageAccounts;
    if (!perms.canManageSettings && !$('tab-settings').hidden) switchTab('results');
    if (!perms.canManageAccounts && !$('tab-access').hidden) switchTab('results');
  }

  async function enterDash() {
    const { ok, data } = await api('/api/admin/me');
    if (!ok) return showLogin();
    state.me = data.admin;
    state.permissions = data.permissions || {};
    state.settings = data.settings;
    paintBrand(data.settings.brandName);
    $('who').textContent = (data.admin.displayName || data.admin.username) +
      (data.admin.role === 'owner' ? ' · Owner' : '');
    $('screen-login').hidden = true;
    $('screen-dash').hidden = false;
    fillSettings();
    applyPermissions();
    await Promise.all([loadResults(), loadQuestions()]);
  }

  async function logout() {
    await api('/api/admin/logout', { method: 'POST' });
    state.attemptId = null;
    $('detail').textContent = '';
    showLogin();
  }

  /* ---------------- tabs ---------------- */

  function switchTab(name) {
    for (const tab of document.querySelectorAll('.tab')) {
      tab.classList.toggle('active', tab.dataset.tab === name);
    }
    for (const section of ['results', 'questions', 'settings', 'access', 'account']) {
      $('tab-' + section).hidden = section !== name;
    }
    if (name === 'results') loadResults();
    if (name === 'questions') loadQuestions();
    if (name === 'access') loadAccounts();
  }

  /* ---------------- results ---------------- */

  function renderStats(overview) {
    const box = $('stats');
    box.textContent = '';
    const rows = [
      ['Submissions', String(overview.total)],
      ['Average score', overview.total ? overview.avgPercent + '%' : '—'],
      ['Best score', overview.total ? overview.bestPercent + '%' : '—'],
      ['Passed', String(overview.passed)],
      ['In progress', String(overview.inProgress)],
      ['Questions', overview.questionCount + ' / ' + overview.maxQuestions],
    ];
    for (const [label, value] of rows) {
      const card = el('div', 'stat');
      card.appendChild(el('dt', null, label));
      const dd = el('dd');
      dd.appendChild(el('span', 'ltr-num', value));
      card.appendChild(dd);
      box.appendChild(card);
    }
  }

  function statusPill(attempt) {
    if (attempt.status === 'in_progress') return el('span', 'pill wait', 'In progress');
    if (attempt.passed) return el('span', 'pill ok', 'Passed');
    return el('span', 'pill no', 'Not passed');
  }

  function renderAttempts(list) {
    const wrap = $('attempts-wrap');
    wrap.textContent = '';
    if (!list.length) {
      wrap.appendChild(el('div', 'empty', 'No results yet.'));
      return;
    }
    const table = el('table');
    const thead = el('thead');
    const headRow = el('tr');
    for (const label of ['Name', 'Email', 'Account', 'Branch', 'Score', 'Percent', 'Status', 'Date']) {
      headRow.appendChild(el('th', null, label));
    }
    thead.appendChild(headRow);
    table.appendChild(thead);
    const tbody = el('tbody');
    for (const a of list) {
      const tr = el('tr');
      tr.appendChild(el('td', null, a.name));
      tr.appendChild(el('td', null, a.email));
      tr.appendChild(el('td', null, a.account || '—'));
      tr.appendChild(el('td', null, a.branch || '—'));
      const scoreCell = el('td');
      scoreCell.appendChild(
        el('span', 'ltr-num', a.score === null || a.score === undefined ? '—' : a.score + ' / ' + a.maxScore)
      );
      tr.appendChild(scoreCell);
      const percentCell = el('td');
      percentCell.appendChild(
        el('span', 'ltr-num', a.percent === null || a.percent === undefined ? '—' : a.percent + '%')
      );
      tr.appendChild(percentCell);
      const statusCell = el('td');
      statusCell.appendChild(statusPill(a));
      tr.appendChild(statusCell);
      const dateCell = el('td');
      dateCell.appendChild(el('span', 'ltr-num', formatDate(a.submittedAt || a.startedAt)));
      tr.appendChild(dateCell);
      tr.addEventListener('click', () => openAttempt(a.id));
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
  }

  async function loadResults() {
    const params = new URLSearchParams();
    const q = $('search').value.trim();
    const status = $('status-filter').value;
    if (q) params.set('q', q);
    if (status) params.set('status', status);
    const [overview, list] = await Promise.all([
      api('/api/admin/overview'),
      api('/api/admin/attempts' + (params.toString() ? '?' + params.toString() : '')),
    ]);
    if (overview.ok) renderStats(overview.data);
    if (list.ok) {
      state.attempts = list.data.attempts;
      renderAttempts(state.attempts);
    }
  }

  async function openAttempt(id) {
    state.attemptId = id;
    const { ok, data } = await api('/api/admin/attempts/' + id);
    if (!ok) {
      toast('We could not load that attempt.', true);
      return;
    }
    renderDetail(data);
    $('detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderDetail(data) {
    const box = $('detail');
    box.textContent = '';
    const attempt = data.attempt;

    const card = el('div', 'card');
    const head = el('div', 'detail-head');
    const titleWrap = el('div');
    titleWrap.appendChild(el('h2', null, attempt.name));
    const meta = el('div', 'detail-meta');
    const bits = [
      'Email: ' + attempt.email,
      'Account: ' + (attempt.account || '—'),
      'Branch: ' + (attempt.branch || '—'),
      'Started: ' + formatDate(attempt.startedAt),
      'Submitted: ' + formatDate(attempt.submittedAt),
    ];
    for (const bit of bits) meta.appendChild(el('span', null, bit));
    titleWrap.appendChild(meta);
    head.appendChild(titleWrap);

    const scoreWrap = el('div');
    const scoreLine = el('div', 'detail-score ltr-num');
    scoreLine.textContent =
      (attempt.score === null || attempt.score === undefined ? '—' : attempt.score) +
      ' / ' +
      (attempt.maxScore === null || attempt.maxScore === undefined ? '—' : attempt.maxScore) +
      (attempt.percent === null || attempt.percent === undefined ? '' : '  (' + attempt.percent + '%)');
    scoreWrap.appendChild(scoreLine);
    const pillRow = el('div', 'detail-pill-row');
    pillRow.appendChild(statusPill(attempt));
    scoreWrap.appendChild(pillRow);
    head.appendChild(scoreWrap);
    card.appendChild(head);

    const tools = el('div', 'toolbar');
    const closeBtn = el('button', 'btn ghost small', 'Close');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => {
      state.attemptId = null;
      box.textContent = '';
    });
    const deleteBtn = el('button', 'btn danger small', 'Delete attempt');
    deleteBtn.type = 'button';
    deleteBtn.addEventListener('click', async () => {
      const yes = await confirmDialog(
        'Delete attempt',
        'This removes the attempt and all its answers. Are you sure?',
        'Delete'
      );
      if (!yes) return;
      const res = await api('/api/admin/attempts/' + attempt.id, { method: 'DELETE' });
      if (res.ok) {
        box.textContent = '';
        state.attemptId = null;
        toast('Attempt deleted.');
        loadResults();
      } else {
        toast('We could not delete the attempt.', true);
      }
    });
    tools.appendChild(closeBtn);
    if (state.permissions.canDeleteAttempts) tools.appendChild(deleteBtn);
    card.appendChild(tools);

    for (const item of data.items) {
      card.appendChild(renderAnswerItem(attempt.id, item));
    }
    box.appendChild(card);
  }

  function renderAnswerItem(attemptId, item) {
    const wrap = el('div', 'answer-item');
    const q = el('div', 'q');
    q.appendChild(el('span', 'q-num ltr-num', item.position + '.'));
    const qText = el('span', 'q-txt', item.text);
    qText.dir = 'auto';
    q.appendChild(qText);
    wrap.appendChild(q);

    const opts = el('div', 'opts');
    item.options.forEach((text, i) => {
      const isCorrect = i === item.correct;
      const isChosen = item.chosen === i;
      let cls = 'opt';
      if (isCorrect) cls += ' is-correct';
      else if (isChosen) cls += ' is-chosen-wrong';
      const row = el('div', cls);
      const optText = el('span', 'opt-text', text);
      optText.dir = 'auto';
      row.appendChild(optText);
      const marks = [];
      if (isCorrect) marks.push('Correct answer');
      if (isChosen) marks.push('Examinee answer');
      if (marks.length) row.appendChild(el('span', 'mark', '· ' + marks.join(' · ')));
      opts.appendChild(row);
    });
    wrap.appendChild(opts);

    const row = el('div', 'grade-row');
    const tag = el(
      'span',
      'points-tag' + (item.awarded ? '' : ' zero'),
      'Score: ' + item.awarded + ' of ' + item.points
    );
    row.appendChild(tag);

    row.appendChild(el('label', null, 'Adjust score'));

    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.max = String(item.points);
    input.step = '0.5';
    input.value = item.override === null ? '' : String(item.override);
    input.placeholder = String(item.autoPoints);
    input.setAttribute('aria-label', 'Question score');
    row.appendChild(input);

    const note = document.createElement('input');
    note.type = 'text';
    note.maxLength = 300;
    note.placeholder = 'Reason (optional)';
    note.value = item.overrideNote || '';
    row.appendChild(note);

    const save = el('button', 'btn primary small', 'Save');
    save.type = 'button';
    save.addEventListener('click', async () => {
      if (!item.answerId) {
        toast('This question has no saved answer.', true);
        return;
      }
      save.disabled = true;
      const points = input.value === '' ? null : Number(input.value);
      if (points !== null && (Number.isNaN(points) || points < 0 || points > item.points)) {
        save.disabled = false;
        toast('The score must be between 0 and ' + item.points + '.', true);
        return;
      }
      const res = await api('/api/admin/attempts/' + attemptId + '/answers/' + item.answerId, {
        method: 'POST',
        body: { points, note: note.value },
      });
      save.disabled = false;
      if (res.ok) {
        toast('Score saved.');
        await openAttempt(attemptId);
        loadResults();
      } else {
        toast('We could not save the score.', true);
      }
    });
    row.appendChild(save);

    const reset = el('button', 'btn ghost small', 'Reset to automatic');
    reset.type = 'button';
    reset.addEventListener('click', async () => {
      const res = await api('/api/admin/attempts/' + attemptId + '/answers/' + item.answerId, {
        method: 'POST',
        body: { points: null, note: '' },
      });
      if (res.ok) {
        toast('Reset to the automatic score.');
        await openAttempt(attemptId);
        loadResults();
      }
    });
    row.appendChild(reset);

    wrap.appendChild(row);
    return wrap;
  }

  /* ---------------- questions ---------------- */

  async function loadQuestions() {
    const { ok, data } = await api('/api/admin/questions');
    if (!ok) return;
    state.questions = data.questions;
    $('q-counter-admin').textContent = '';
    $('q-counter-admin').appendChild(el('b', null, String(data.questions.length)));
    $('q-counter-admin').appendChild(
      document.createTextNode(' of ' + (data.maxQuestions || MAX_QUESTIONS) + ' questions')
    );
    renderQuestions();
  }

  function renderQuestions() {
    const list = $('q-list');
    list.textContent = '';
    if (!state.questions.length) {
      list.appendChild(el('div', 'empty', 'No questions yet. Press "New question".'));
      return;
    }
    state.questions.forEach((q, index) => {
      const item = el('div', 'q-item' + (q.enabled ? '' : ' disabled'));
      const head = el('div', 'q-item-head');
      const body = el('div', 'body');
      body.appendChild(el('div', 'num', 'Question ' + (index + 1)));
      const textNode = el('div', 'text', q.text);
      textNode.dir = 'auto';
      body.appendChild(textNode);
      const choices = el('div', 'choices');
      q.options.forEach((text, i) => {
        const row = el('div', i === q.correct ? 'right' : null, (i === q.correct ? '✓ ' : '') + text);
        row.dir = 'auto';
        choices.appendChild(row);
      });
      body.appendChild(choices);
      head.appendChild(body);
      head.appendChild(el('div', 'num', q.points + (q.points === 1 ? ' point' : ' points')));

      const actions = el('div', 'actions');
      const edit = el('button', 'btn ghost small', 'Edit');
      edit.type = 'button';
      edit.addEventListener('click', () => openEditor(q));
      const up = el('button', 'btn ghost small', 'Up');
      up.type = 'button';
      up.disabled = index === 0;
      up.addEventListener('click', () => moveQuestion(q.id, -1));
      const down = el('button', 'btn ghost small', 'Down');
      down.type = 'button';
      down.disabled = index === state.questions.length - 1;
      down.addEventListener('click', () => moveQuestion(q.id, 1));
      const toggle = el('button', 'btn ghost small', q.enabled ? 'Disable' : 'Enable');
      toggle.type = 'button';
      toggle.addEventListener('click', () => toggleQuestion(q.id));
      const del = el('button', 'btn danger small', 'Delete');
      del.type = 'button';
      del.addEventListener('click', () => deleteQuestion(q));
      actions.appendChild(edit);
      actions.appendChild(up);
      actions.appendChild(down);
      if (state.permissions.canToggleQuestions) actions.appendChild(toggle);
      if (state.permissions.canDeleteQuestions) actions.appendChild(del);

      item.appendChild(head);
      item.appendChild(actions);
      list.appendChild(item);
    });
  }

  async function moveQuestion(id, direction) {
    await api('/api/admin/questions/' + id + '/move', { method: 'POST', body: { direction } });
    loadQuestions();
  }

  async function toggleQuestion(id) {
    await api('/api/admin/questions/' + id + '/toggle', { method: 'POST' });
    loadQuestions();
  }

  async function deleteQuestion(question) {
    const yes = await confirmDialog(
      'Delete question',
      'It is removed from the question bank. Results of anyone who already took the exam do not change.',
      'Delete'
    );
    if (!yes) return;
    const res = await api('/api/admin/questions/' + question.id, { method: 'DELETE' });
    if (res.ok) {
      toast('Question deleted.');
      loadQuestions();
    } else {
      toast('We could not delete the question.', true);
    }
  }

  function renderEditorOptions() {
    const box = $('q-options');
    box.textContent = '';
    state.editorOptions.forEach((text, i) => {
      const row = el('div', 'grade-row compact');

      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'q-correct';
      radio.checked = state.editorCorrect === i;
      radio.setAttribute('aria-label', 'Correct answer');
      radio.addEventListener('change', () => {
        state.editorCorrect = i;
      });
      row.appendChild(radio);

      const input = document.createElement('input');
      input.type = 'text';
      input.value = text;
      input.maxLength = 400;
      input.placeholder = 'Option text';
      input.dir = 'auto';
      input.addEventListener('input', () => {
        state.editorOptions[i] = input.value;
      });
      row.appendChild(input);

      if (state.editorOptions.length > 2) {
        const del = el('button', 'btn danger small', 'Remove');
        del.type = 'button';
        del.addEventListener('click', () => {
          state.editorOptions.splice(i, 1);
          if (state.editorCorrect >= state.editorOptions.length) state.editorCorrect = 0;
          renderEditorOptions();
        });
        row.appendChild(del);
      }
      box.appendChild(row);
    });
    $('q-option-count').textContent = state.editorOptions.length + ' options (2 to 6)';
    $('q-add-option').disabled = state.editorOptions.length >= 6;
  }

  function openEditor(question) {
    state.editing = question ? question.id : null;
    state.editorOptions = question ? question.options.slice() : ['', '', '', ''];
    state.editorCorrect = question ? question.correct : 0;
    $('q-modal-title').textContent = question ? 'Edit question' : 'New question';
    $('q-text').value = question ? question.text : '';
    $('q-points').value = question ? question.points : 1;
    $('q-enabled').checked = question ? question.enabled : true;
    const enabledRow = $('q-enabled-row');
    if (enabledRow) enabledRow.hidden = !state.permissions.canToggleQuestions;
    $('q-error').hidden = true;
    renderEditorOptions();
    $('q-modal').hidden = false;
    setTimeout(() => $('q-text').focus(), 40);
  }

  function closeEditor() {
    $('q-modal').hidden = true;
    state.editing = null;
  }

  async function saveQuestion() {
    const errBox = $('q-error');
    errBox.hidden = true;
    const text = $('q-text').value.trim();
    const options = state.editorOptions.map((o) => String(o).trim());
    const points = Number($('q-points').value);
    const payload = {
      text,
      options,
      correct: state.editorCorrect,
      points,
      enabled: $('q-enabled').checked,
    };
    const fail = (msg) => {
      errBox.textContent = msg;
      errBox.hidden = false;
    };
    if (text.length < 3) return fail('Enter the question text.');
    if (options.length < 2) return fail('At least two options are required.');
    if (options.some((o) => !o)) return fail('One of the options is empty.');
    if (!Number.isFinite(points) || points < 0.5 || points > 100) {
      return fail('Points must be between 0.5 and 100.');
    }
    if (!state.editing && state.questions.length >= MAX_QUESTIONS) {
      return fail('You have reached the limit of ' + MAX_QUESTIONS + ' questions.');
    }

    $('q-save').disabled = true;
    const res = state.editing
      ? await api('/api/admin/questions/' + state.editing, { method: 'PUT', body: payload })
      : await api('/api/admin/questions', { method: 'POST', body: payload });
    $('q-save').disabled = false;

    if (!res.ok) {
      if (res.data && res.data.error === 'limit_reached') {
        return fail('You have reached the limit of ' + MAX_QUESTIONS + ' questions.');
      }
      return fail('We could not save the question. Check the values.');
    }
    closeEditor();
    toast('Question saved.');
    loadQuestions();
  }

  /* ---------------- accounts (owner only) ---------------- */

  async function loadAccounts() {
    if (!state.permissions.canManageAccounts) return;
    const { ok, data } = await api('/api/admin/accounts');
    if (!ok) return;
    state.accounts = data.accounts;
    renderAccounts();
  }

  function renderAccounts() {
    const list = $('acc-list');
    list.textContent = '';
    $('acc-counter').textContent = state.accounts.length + (state.accounts.length === 1 ? ' account' : ' accounts');
    for (const account of state.accounts) {
      const card = el('div', 'q-item');
      const head = el('div', 'q-item-head');
      const body = el('div', 'body');
      const title = el('div', 'text');
      title.appendChild(document.createTextNode(account.username + ' '));
      const chip = el('span', 'chip ' + (account.role === 'owner' ? 'admin' : 'editor'),
        account.role === 'owner' ? 'Primary administrator' : 'Administrator');
      title.appendChild(chip);
      if (!account.active) title.appendChild(el('span', 'chip off', 'Disabled'));
      body.appendChild(title);
      body.appendChild(el('div', 'num', (account.displayName || '') + (account.isSelf ? ' · you' : '')));
      head.appendChild(body);
      const actions = el('div', 'actions');

      if (account.role !== 'owner') {
        const toggle = el('button', 'btn ghost small', account.active ? 'Disable' : 'Enable');
        toggle.type = 'button';
        toggle.addEventListener('click', async () => {
          const res = await api('/api/admin/accounts/' + account.id + '/active', {
            method: 'POST',
            body: { active: !account.active },
          });
          if (res.ok) {
            toast(account.active ? 'Account disabled.' : 'Account enabled.');
            loadAccounts();
          } else {
            toast('We could not change that account.', true);
          }
        });
        const reset = el('button', 'btn ghost small', 'Reset password');
        reset.type = 'button';
        reset.addEventListener('click', async () => {
          const res = await api('/api/admin/accounts/' + account.id + '/password', { method: 'POST' });
          if (res.ok) showSecret(res.data.username, res.data.password);
          else toast('We could not reset the password.', true);
        });
        const del = el('button', 'btn danger small', 'Remove');
        del.type = 'button';
        del.addEventListener('click', async () => {
          const yes = await confirmDialog(
            'Remove account',
            'They lose access immediately. Their past activity stays in the log. Remove?',
            'Remove'
          );
          if (!yes) return;
          const res = await api('/api/admin/accounts/' + account.id, { method: 'DELETE' });
          if (res.ok) {
            toast('Account removed.');
            loadAccounts();
          } else {
            toast('We could not remove that account.', true);
          }
        });
        if (state.permissions.canToggleQuestions) actions.appendChild(toggle);
        actions.appendChild(reset);
        actions.appendChild(del);
      }
      if (actions.childElementCount) card.appendChild(head), card.appendChild(actions);
      else card.appendChild(head);
      list.appendChild(card);
    }
  }

  function showSecret(username, password) {
    $('secret-title').textContent = 'Password for ' + username;
    $('secret-text').textContent = 'Give this to them directly. It is shown once and cannot be read again.';
    $('secret-value').textContent = password;
    $('secret-modal').hidden = false;
  }

  async function createAccount() {
    const input = $('acc-username');
    const err = $('acc-error');
    err.style.display = 'none';
    const username = input.value.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,60}$/.test(username)) {
      err.style.display = 'block';
      return;
    }
    $('acc-create').disabled = true;
    const res = await api('/api/admin/accounts', { method: 'POST', body: { username } });
    $('acc-create').disabled = false;
    if (!res.ok) {
      err.textContent = res.data.error === 'username_taken' ? 'That username is already in use.' : 'Check the username.';
      err.style.display = 'block';
      return;
    }
    $('acc-modal').hidden = true;
    input.value = '';
    loadAccounts();
    showSecret(res.data.username, res.data.password);
  }

  /* ---------------- settings ---------------- */

  function fillSettings() {
    const s = state.settings || {};
    $('s-brandName').value = s.brandName || '';
    $('s-brandTagline').value = s.brandTagline || '';
    $('s-examTitle').value = s.examTitle || '';
    $('s-examIntro').value = s.examIntro || '';
    $('s-resultNote').value = s.resultNote || '';
    $('s-durationMinutes').value = s.durationMinutes || 20;
    $('s-passPercent').value = s.passPercent || 60;
    $('s-oneAttemptPerEmail').checked = s.oneAttemptPerEmail === '1';
    $('s-showScoreToExaminee').checked = s.showScoreToExaminee === '1';
    if (state.me) $('a-username').value = state.me.username;
  }

  async function saveSettings(event) {
    event.preventDefault();
    const body = {
      brandName: $('s-brandName').value,
      brandTagline: $('s-brandTagline').value,
      examTitle: $('s-examTitle').value,
      examIntro: $('s-examIntro').value,
      resultNote: $('s-resultNote').value,
      durationMinutes: Number($('s-durationMinutes').value),
      passPercent: Number($('s-passPercent').value),
      oneAttemptPerEmail: $('s-oneAttemptPerEmail').checked,
      showScoreToExaminee: $('s-showScoreToExaminee').checked,
    };
    $('settings-save').disabled = true;
    const res = await api('/api/admin/settings', { method: 'PUT', body });
    $('settings-save').disabled = false;
    if (!res.ok) {
      toast('We could not save the settings. Check the values.', true);
      return;
    }
    state.settings = res.data.settings;
    paintBrand(state.settings.brandName);
    toast('Settings saved.');
  }

  /* ---------------- account ---------------- */

  async function saveAccount(event) {
    event.preventDefault();
    const errBox = $('account-error');
    errBox.hidden = true;
    const current = $('a-current').value;
    const next = $('a-new').value;
    const next2 = $('a-new2').value;
    if (!current) {
      errBox.textContent = 'Enter your current password.';
      errBox.hidden = false;
      return;
    }
    if (next !== next2) {
      errBox.textContent = 'The new password and its confirmation do not match.';
      errBox.hidden = false;
      return;
    }
    if (next && next.length < 8) {
      errBox.textContent = 'The new password must be at least 8 characters.';
      errBox.hidden = false;
      return;
    }
    const body = { currentPassword: current, username: $('a-username').value.trim() };
    if (next) body.newPassword = next;
    $('account-save').disabled = true;
    const res = await api('/api/admin/account', { method: 'POST', body });
    $('account-save').disabled = false;
    if (!res.ok) {
      const map = {
        bad_current_password: 'The current password is wrong.',
        bad_username: 'The username must be letters, numbers or . _ - (at least 3 characters).',
        weak_password: 'The new password is too weak.',
        username_taken: 'That username is already in use.',
      };
      errBox.textContent = map[res.data.error] || 'We could not save. Please try again.';
      errBox.hidden = false;
      return;
    }
    state.me.username = res.data.username;
    $('a-current').value = '';
    $('a-new').value = '';
    $('a-new2').value = '';
    $('who').textContent = state.me.displayName || state.me.username;
    toast('Account updated.');
  }

  /* ---------------- boot ---------------- */

  function wire() {
    $('login-form').addEventListener('submit', onLogin);
    $('logout-btn').addEventListener('click', logout);
    for (const tab of document.querySelectorAll('.tab')) {
      tab.addEventListener('click', () => switchTab(tab.dataset.tab));
    }
    $('search').addEventListener('input', debounce(loadResults, 350));
    $('status-filter').addEventListener('change', loadResults);
    $('refresh-btn').addEventListener('click', loadResults);
    $('export-btn').addEventListener('click', () => {
      const link = document.createElement('a');
      link.href = '/api/admin/export.csv';
      link.download = 'results.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
    });
    $('add-q-btn').addEventListener('click', () => openEditor(null));
    $('q-cancel').addEventListener('click', closeEditor);
    $('q-save').addEventListener('click', saveQuestion);
    $('q-add-option').addEventListener('click', () => {
      if (state.editorOptions.length >= 6) return;
      state.editorOptions.push('');
      renderEditorOptions();
    });
    $('q-modal').addEventListener('click', (event) => {
      if (event.target === $('q-modal')) closeEditor();
    });
    $('add-acc-btn').addEventListener('click', () => {
      $('acc-username').value = '';
      $('acc-error').style.display = 'none';
      $('acc-modal').hidden = false;
      setTimeout(() => $('acc-username').focus(), 40);
    });
    $('acc-cancel').addEventListener('click', () => {
      $('acc-modal').hidden = true;
    });
    $('acc-create').addEventListener('click', createAccount);
    $('secret-ok').addEventListener('click', () => {
      $('secret-modal').hidden = true;
    });
    $('settings-form').addEventListener('submit', saveSettings);
    $('account-form').addEventListener('submit', saveAccount);
  }

  function debounce(fn, wait) {
    let timer = null;
    return function () {
      clearTimeout(timer);
      timer = setTimeout(fn, wait);
    };
  }

  async function boot() {
    wire();
    const { ok, data } = await api('/api/admin/me');
    if (ok) {
      state.me = data.admin;
      state.permissions = data.permissions || {};
      state.settings = data.settings;
      paintBrand(data.settings.brandName);
      $('who').textContent = (data.admin.displayName || data.admin.username) +
        (data.admin.role === 'owner' ? ' · Owner' : '');
      $('screen-login').hidden = true;
      $('screen-dash').hidden = false;
      fillSettings();
      applyPermissions();
      await Promise.all([loadResults(), loadQuestions()]);
    } else {
      showLogin();
    }
  }

  boot();
})();
