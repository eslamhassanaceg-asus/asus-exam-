'use strict';
/* Core: the platform logic, unchanged from the browser build.
   It talks to localStorage, which store.js backs with Postgres. */
global.window = globalThis;
const __store = require('./store.js');
global.localStorage = __store.localStorage;
/* Local store: this single file runs the whole platform in the browser.
   No server, no network: questions, attempts and settings live in localStorage. */
(function () {
  'use strict';
  var KEY = 'asus_laptop_exam_v1';
  var MAX_QUESTIONS = 20;
  var GRACE = 90000;
  var DEFAULT_SETTINGS = {
    brandName: 'ASUS Laptop Exam',
    brandTagline: 'Product knowledge testing',
    examTitle: 'Laptop product knowledge exam',
    examIntro: 'Fill in your details before you start. The exam is multiple choice and the timer starts as soon as you begin.',
    durationMinutes: '20',
    passPercent: '60',
    oneAttemptPerEmail: '1',
    showScoreToExaminee: '1',
    resultNote: 'Your answers have been submitted. If you need to confirm your result, contact the exam administrator.'
  };

  function blank() {
    return { settings: Object.assign({}, DEFAULT_SETTINGS), questions: [], attempts: [], admins: [], seq: { q: 0, a: 0, adm: 0 }, seeded: false };
  }
  var S;
  try { S = JSON.parse(localStorage.getItem(KEY) || 'null') || blank(); } catch (e) { S = blank(); }
  if (!S.settings) S = blank();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* storage full or blocked */ } }

  function cleanText(v, max) {
    if (typeof v !== 'string') return '';
    return v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  }
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  function round1(n) { return Math.round(n * 10) / 10; }
  function hex(n) { var s = ''; for (var i = 0; i < n; i++) s += '0123456789abcdef'[Math.floor(Math.random() * 16)]; return s; }
  function hash(text) {
    var h1 = 0x811c9dc5, h2 = 0x1000193;
    for (var i = 0; i < text.length; i++) {
      h1 = (h1 ^ text.charCodeAt(i)) * 0x01000193 >>> 0;
      h2 = (h2 + text.charCodeAt(i) * (i + 7)) >>> 0;
    }
    return ('0000000' + h1.toString(16)).slice(-8) + ('0000000' + h2.toString(16)).slice(-8);
  }
  function makePassword() {
    var a = 'abcdefghijkmnpqrstuvwxyz', b = '23456789', out = '';
    for (var i = 0; i < 4; i++) out += a[Math.floor(Math.random() * a.length)];
    for (var j = 0; j < 4; j++) out += b[Math.floor(Math.random() * b.length)];
    return out.slice(0, 4) + '-' + out.slice(4);
  }

  function setting(k) { return S.settings[k] !== undefined ? S.settings[k] : (DEFAULT_SETTINGS[k] || ''); }
  function examInfo() {
    var enabled = S.questions.filter(function (q) { return q.enabled; }).length;
    return {
      brandName: setting('brandName'), brandTagline: setting('brandTagline'), examTitle: setting('examTitle'),
      examIntro: setting('examIntro'), resultNote: setting('resultNote'),
      questionCount: Math.min(enabled, MAX_QUESTIONS), durationMinutes: Number(setting('durationMinutes')) || 20,
      showScore: setting('showScoreToExaminee') === '1', maxQuestions: MAX_QUESTIONS
    };
  }
  function validateQuestion(body) {
    var text = cleanText(body.text, 1000);
    if (text.length < 3) return { error: 'bad_text' };
    var raw = Array.isArray(body.options) ? body.options : [];
    var options = raw.map(function (o) { return cleanText(String(o == null ? '' : o), 400); });
    if (options.length < 2 || options.length > 6) return { error: 'bad_options' };
    if (options.some(function (o) { return o.length === 0; })) return { error: 'empty_option' };
    var correct = Number(body.correct);
    if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) return { error: 'bad_correct' };
    var points = (body.points === undefined || body.points === '') ? 1 : Number(body.points);
    if (!Number.isFinite(points) || points < 0.5 || points > 100) return { error: 'bad_points' };
    return { text: text, options: options, correct: correct, points: points, enabled: body.enabled === undefined ? true : !!body.enabled };
  }
  function pubQuestion(q, withAnswer) {
    var out = { id: q.id, position: q.position, text: q.text, options: q.options.slice(), points: q.points };
    if (withAnswer) { out.correct = q.correct; out.enabled = q.enabled; }
    return out;
  }
  function attemptByToken(token) {
    for (var i = 0; i < S.attempts.length; i++) if (S.attempts[i].token === token) return S.attempts[i];
    return null;
  }
  function findAttempt(id) {
    for (var i = 0; i < S.attempts.length; i++) if (S.attempts[i].id === id) return S.attempts[i];
    return null;
  }
  function totals(a) {
    var max = 0, score = 0;
    a.items.forEach(function (it) { max += it.points; score += it.awarded || 0; });
    var percent = max > 0 ? round1((score / max) * 100) : 0;
    var passPercent = Number(setting('passPercent')) || 60;
    a.score = score; a.maxScore = max; a.percent = percent; a.passed = percent >= passPercent;
    return { score: score, max: max, percent: percent, passed: a.passed };
  }
  window.__LOCAL__ = { get S() { return S; }, save: save, blank: blank, KEY: KEY, hex: hex, hash: hash, makePassword: makePassword, totals: totals };
})();

/* The API the pages already speak, answered locally. Same paths, same shapes. */
(function () {
  'use strict';
  var L = window.__LOCAL__;
  var MAX_QUESTIONS = 20;
  var GRACE = 90000;
  function S() { return L.S; }
  function save() { L.save(); }
  function q(id) { var list = S().questions; for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  function countQuestions() { return S().questions.length; }
  function setting(k) { return S().settings[k] !== undefined ? S().settings[k] : ''; }
  function pub(qq) { return { id: qq.id, position: qq.position, text: qq.text, options: qq.options.slice(), points: qq.points }; }
  function attemptByToken(t) { var a = S().attempts; for (var i = 0; i < a.length; i++) if (a[i].token === t) return a[i]; return null; }
  function attemptById(id) { var a = S().attempts; for (var i = 0; i < a.length; i++) if (a[i].id === id) return a[i]; return null; }
  function totals(a) { return L.totals(a); }
  function currentAdmin() {
    var sid = null;
    try { sid = localStorage.getItem('asus_laptop_session'); } catch (e) { sid = null; }
    if (!sid) return null;
    var admins = S().admins;
    for (var i = 0; i < admins.length; i++) if (admins[i].session === sid && admins[i].active) return admins[i];
    return null;
  }
  function adminOut(a) { return { username: a.username, displayName: a.displayName, role: a.role === 'owner' ? 'owner' : 'admin' }; }
  function permissions(a) {
    var owner = a.role === 'owner';
    return { canManageQuestions: true, canViewResults: true, canGrade: true, canExportResults: true,
      canDeleteQuestions: owner, canToggleQuestions: owner, canDeleteAttempts: owner,
      canManageSettings: owner, canManageAccounts: owner };
  }
  function seed() {
    if (S().seeded) return;
    S().seeded = true;
    var list = window.__SEED_QUESTIONS__ || [];
    list.forEach(function (item) {
      S().seq.q += 1;
      S().questions.push({ id: S().seq.q, position: S().questions.length + 1, text: item.text, options: item.options.slice(),
        correct: item.correct, points: item.points || 1, enabled: true });
    });
    save();
  }
  function ensureOwner() {
    if (S().admins.length) return;
    S().seq.adm += 1;
    S().admins.push({ id: S().seq.adm, username: 'admin', displayName: 'Administrator', role: 'owner', active: true,
      salt: L.hex(8), pass: L.hash(L.hex(8) + 'admin'), session: null });
    // first sign-in is admin / admin; the Account tab changes it
    var a = S().admins[0];
    a.pass = L.hash(a.salt + 'admin');
    save();
  }
  window.__seedInit = function () { ensureOwner(); seed(); };

  function examStart(body) {
    var name = String(body.name || '').trim(), email = String(body.email || '').trim().toLowerCase();
    var account = String(body.account || '').trim(), branch = String(body.branch || '').trim();
    var errors = {};
    if (name.length < 2) errors.name = 'Enter your name';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errors.email = 'Enter a valid email';
    if (account.length < 1) errors.account = 'Enter your account';
    if (branch.length < 1) errors.branch = 'Enter your branch';
    if (Object.keys(errors).length) return { status: 400, data: { error: 'validation', fields: errors } };
    if (setting('oneAttemptPerEmail') === '1' && S().attempts.some(function (a) { return a.email === email && a.status === 'submitted'; })) {
      return { status: 409, data: { error: 'already_submitted' } };
    }
    var enabled = S().questions.filter(function (x) { return x.enabled; }).sort(function (a, b) { return a.position - b.position; }).slice(0, MAX_QUESTIONS);
    if (!enabled.length) return { status: 503, data: { error: 'no_questions' } };
    var now = Date.now();
    var durationMs = (Number(setting('durationMinutes')) || 20) * 60000;
    var attempt = {
      id: L.hex(24), token: L.hex(32), name: name, email: email, account: account, branch: branch,
      startedAt: now, endsAt: now + durationMs, submittedAt: null, status: 'in_progress',
      score: null, maxScore: null, percent: null, passed: null, late: false, items: []
    };
    enabled.forEach(function (qq, i) {
      attempt.items.push({ position: i + 1, questionId: qq.id, text: qq.text, options: qq.options.slice(), points: qq.points,
        correct: qq.correct, chosen: null, auto: 0, awarded: 0, override: null, note: '' });
    });
    S().attempts.push(attempt);
    save();
    return { status: 200, data: { token: attempt.token, attemptId: attempt.id, startedAt: now, endsAt: attempt.endsAt,
      durationSeconds: Math.round(durationMs / 1000), questions: attempt.items.map(function (it, i) { return { id: it.questionId, position: it.position, text: it.text, options: it.options, points: it.points }; }) } };
  }
  function examSubmit(body) {
    var attempt = attemptByToken(String(body.token || ''));
    if (!attempt) return { status: 404, data: { error: 'not_found' } };
    if (attempt.status !== 'in_progress') return { status: 200, data: { alreadySubmitted: true, score: attempt.score, maxScore: attempt.maxScore, percent: attempt.percent, passed: !!attempt.passed } };
    var now = Date.now();
    var late = now > attempt.endsAt + GRACE;
    var map = {};
    if (Array.isArray(body.answers)) body.answers.forEach(function (it) { if (it && typeof it === 'object') map[String(it.id)] = it.chosen; });
    attempt.items.forEach(function (it) {
      var has = Object.prototype.hasOwnProperty.call(map, String(it.questionId)) || Object.prototype.hasOwnProperty.call(map, String(it.position));
      if (has) {
        var n = Number(map[String(it.questionId)] != null ? map[String(it.questionId)] : map[String(it.position)]);
        it.chosen = (Number.isInteger(n) && n >= 0 && n < it.options.length) ? n : null;
      }
      it.auto = it.chosen !== null && it.chosen === it.correct ? it.points : 0;
      it.awarded = it.override !== null && it.override !== undefined ? it.override : it.auto;
    });
    var t = totals(attempt);
    attempt.status = 'submitted'; attempt.submittedAt = now; attempt.late = late;
    save();
    var correctCount = attempt.items.filter(function (it) { return it.chosen !== null && it.chosen === it.correct; }).length;
    return { status: 200, data: { score: t.score, maxScore: t.max, percent: t.percent, passed: t.passed,
      correctCount: correctCount, total: attempt.items.length, late: late,
      durationSeconds: Math.round((now - attempt.startedAt) / 1000) } };
  }
  window.__localExamStart = examStart;
  window.__localExamSubmit = examSubmit;
})();

/* Admin API + router + the fetch shim that keeps the pages unchanged. */
(function () {
  'use strict';
  var L = window.__LOCAL__;
  var MAX_QUESTIONS = 20;
  function S() { return L.S; }
  function save() { L.save(); }
  function setting(k) { return S().settings[k] !== undefined ? S().settings[k] : ''; }
  function qById(id) { var l = S().questions; for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
  function attemptById(id) { var l = S().attempts; for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
  function adminBySession(sid) { var l = S().admins; for (var i = 0; i < l.length; i++) if (l[i].session === sid && l[i].active) return l[i]; return null; }
  function sessionId() { try { return localStorage.getItem('asus_laptop_session'); } catch (e) { return null; } }
  function who() { var sid = sessionId(); return sid ? adminBySession(sid) : null; }
  function adminOut(a) { return { username: a.username, displayName: a.displayName, role: a.role === 'owner' ? 'owner' : 'admin' }; }
  function perms(a) {
    var o = a.role === 'owner';
    return { canManageQuestions: true, canViewResults: true, canGrade: true, canExportResults: true, canDeleteQuestions: o,
      canToggleQuestions: o, canDeleteAttempts: o, canManageSettings: o, canManageAccounts: o };
  }
  function validateQuestion(body) {
    var text = String(body.text == null ? '' : body.text).replace(/\s+/g, ' ').trim().slice(0, 1000);
    if (text.length < 3) return { error: 'bad_text' };
    var raw = Array.isArray(body.options) ? body.options : [];
    var options = raw.map(function (o) { return String(o == null ? '' : o).replace(/\s+/g, ' ').trim().slice(0, 400); });
    if (options.length < 2 || options.length > 6) return { error: 'bad_options' };
    if (options.some(function (o) { return !o; })) return { error: 'empty_option' };
    var correct = Number(body.correct);
    if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) return { error: 'bad_correct' };
    var points = (body.points === undefined || body.points === '') ? 1 : Number(body.points);
    if (!isFinite(points) || points < 0.5 || points > 100) return { error: 'bad_points' };
    return { text: text, options: options, correct: correct, points: points, enabled: body.enabled === undefined ? true : !!body.enabled };
  }
  function totals(a) { return L.totals(a); }
  function attemptRow(a) {
    return { id: a.id, name: a.name, email: a.email, account: a.account, branch: a.branch, status: a.status,
      startedAt: a.startedAt, submittedAt: a.submittedAt, score: a.score, maxScore: a.maxScore, percent: a.percent,
      passed: a.passed === null ? null : !!a.passed, late: !!a.late };
  }
  function csv() {
    var esc = function (v) { var s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    var fmt = function (ms) { return ms ? new Date(ms).toISOString().replace('T', ' ').slice(0, 16) : ''; };
    var lines = [['Name', 'Email', 'Account', 'Branch', 'Score', 'Max score', 'Percent', 'Result', 'Started', 'Submitted', 'Duration (minutes)'].join(',')];
    S().attempts.filter(function (a) { return a.status === 'submitted'; })
      .sort(function (a, b) { return (b.submittedAt || 0) - (a.submittedAt || 0); })
      .forEach(function (a) {
        lines.push([a.name, a.email, a.account, a.branch, a.score, a.maxScore, a.percent, a.passed ? 'Pass' : 'Fail',
          fmt(a.startedAt), fmt(a.submittedAt), a.submittedAt ? Math.round((a.submittedAt - a.startedAt) / 60000) : ''].map(esc).join(','));
      });
    return '\ufeff' + lines.join('\r\n');
  }
  window.__localExport = function () {
    var blob = new Blob([csv()], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'results.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  };

  function handle(method, path, search, body) {
    body = body || {};
    /* ---- examinee ---- */
    if (method === 'GET' && path === '/api/exam/info') return { status: 200, data: window.__examInfo() };
    if (method === 'POST' && path === '/api/exam/start') return window.__localExamStart(body);
    if (method === 'POST' && path === '/api/exam/answer') {
      var at = null, list = S().attempts;
      for (var i = 0; i < list.length; i++) if (list[i].token === String(body.token || '')) at = list[i];
      if (!at) return { status: 404, data: { error: 'not_found' } };
      if (at.status !== 'in_progress') return { status: 409, data: { error: 'already_submitted' } };
      if (Date.now() > at.endsAt + 90000) return { status: 410, data: { error: 'expired' } };
      var item = null;
      at.items.forEach(function (it) { if (it.questionId === Number(body.questionId)) item = it; });
      if (!item) return { status: 404, data: { error: 'question_not_found' } };
      var chosen = null;
      if (body.chosen !== null && body.chosen !== undefined) {
        var n = Number(body.chosen);
        if (!Number.isInteger(n) || n < 0 || n >= item.options.length) return { status: 400, data: { error: 'bad_choice' } };
        chosen = n;
      }
      item.chosen = chosen;
      item.auto = chosen !== null && chosen === item.correct ? item.points : 0;
      item.awarded = item.override !== null && item.override !== undefined ? item.override : item.auto;
      save();
      return { status: 200, data: { ok: true } };
    }
    if (method === 'GET' && path === '/api/exam/resume') {
      var token = (search.get('token') || '');
      var a2 = null, l2 = S().attempts;
      for (var k = 0; k < l2.length; k++) if (l2[k].token === token) a2 = l2[k];
      if (!a2) return { status: 404, data: { error: 'not_found' } };
      if (a2.status !== 'in_progress') return { status: 409, data: { error: 'already_submitted' } };
      var saved = {};
      a2.items.forEach(function (it) { if (it.chosen !== null) saved[it.questionId] = it.chosen; });
      return { status: 200, data: { attemptId: a2.id, endsAt: a2.endsAt,
        questions: a2.items.map(function (it) { return { id: it.questionId, position: it.position, text: it.text, options: it.options, points: it.points }; }), saved: saved } };
    }
    if (method === 'POST' && path === '/api/exam/submit') return window.__localExamSubmit(body);

    /* ---- admin sign in ---- */
    if (method === 'POST' && path === '/api/admin/login') {
      var username = String(body.username || '').trim().toLowerCase();
      var password = typeof body.password === 'string' ? body.password : '';
      if (!username || !password) return { status: 400, data: { error: 'missing' } };
      var admins = S().admins, found = null;
      for (var m = 0; m < admins.length; m++) if (admins[m].username === username) found = admins[m];
      if (!found || !found.active || found.pass !== L.hash(found.salt + password)) return { status: 401, data: { error: 'bad_credentials' } };
      found.session = L.hex(32);
      save();
      try { localStorage.setItem('asus_laptop_session', found.session); } catch (e) { /* ignore */ }
      return { status: 200, data: { ok: true, token: found.session, admin: adminOut(found) } };
    }
    var admin = who();
    if (method === 'POST' && path === '/api/admin/logout') {
      if (admin) { admin.session = null; save(); }
      try { localStorage.removeItem('asus_laptop_session'); } catch (e) { /* ignore */ }
      return { status: 200, data: { ok: true } };
    }
    if (path.indexOf('/api/admin/') === 0 && !admin) return { status: 401, data: { error: 'unauthorized' } };
    if (method === 'GET' && path === '/api/admin/me') {
      return { status: 200, data: { admin: adminOut(admin), settings: S().settings, questionCount: S().questions.length,
        maxQuestions: MAX_QUESTIONS, permissions: perms(admin) } };
    }
    var owner = admin.role === 'owner';
    if (path.indexOf('/api/admin/accounts') === 0 && !owner) return { status: 403, data: { error: 'forbidden' } };
    if (path === '/api/admin/settings' && method !== 'GET' && !owner) return { status: 403, data: { error: 'forbidden' } };
    if (window.__adminRest) {
      var r = window.__adminRest(method, path, search, body, admin, owner);
      if (r) return r;
    }
    return { status: 404, data: { error: 'not_found' } };
  }
  window.__localHandle = handle;
})();

/* Admin endpoints: overview, questions, results, accounts, settings. */
(function () {
  'use strict';
  var L = window.__LOCAL__;
  var MAX_QUESTIONS = 20;
  function S() { return L.S; }
  function save() { L.save(); }
  function setting(k) { return S().settings[k] !== undefined ? S().settings[k] : ''; }
  function qById(id) { var l = S().questions; for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
  function attemptById(id) { var l = S().attempts; for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
  function totals(a) { return L.totals(a); }
  function round1(n) { return Math.round(n * 10) / 10; }
  function validateQuestion(body) {
    var text = String(body.text == null ? '' : body.text).replace(/\s+/g, ' ').trim().slice(0, 1000);
    if (text.length < 3) return { error: 'bad_text' };
    var raw = Array.isArray(body.options) ? body.options : [];
    var options = raw.map(function (o) { return String(o == null ? '' : o).replace(/\s+/g, ' ').trim().slice(0, 400); });
    if (options.length < 2 || options.length > 6) return { error: 'bad_options' };
    if (options.some(function (o) { return !o; })) return { error: 'empty_option' };
    var correct = Number(body.correct);
    if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) return { error: 'bad_correct' };
    var points = (body.points === undefined || body.points === '') ? 1 : Number(body.points);
    if (!isFinite(points) || points < 0.5 || points > 100) return { error: 'bad_points' };
    return { text: text, options: options, correct: correct, points: points, enabled: body.enabled === undefined ? true : !!body.enabled };
  }

  window.__examInfo = function () {
    var enabled = S().questions.filter(function (x) { return x.enabled; }).length;
    return { brandName: setting('brandName'), brandTagline: setting('brandTagline'), examTitle: setting('examTitle'),
      examIntro: setting('examIntro'), resultNote: setting('resultNote'),
      questionCount: Math.min(enabled, MAX_QUESTIONS), durationMinutes: Number(setting('durationMinutes')) || 20,
      showScore: setting('showScoreToExaminee') === '1', maxQuestions: MAX_QUESTIONS };
  };

  window.__adminRest = function (method, path, search, body, admin, owner) {
    if (method === 'GET' && path === '/api/admin/overview') {
      var subs = S().attempts.filter(function (a) { return a.status === 'submitted'; });
      var sum = 0, best = 0, passed = 0;
      subs.forEach(function (a) { sum += a.percent || 0; best = Math.max(best, a.percent || 0); if (a.passed) passed += 1; });
      return { status: 200, data: { total: subs.length, avgPercent: round1(subs.length ? sum / subs.length : 0),
        bestPercent: round1(best), passed: passed,
        inProgress: S().attempts.filter(function (a) { return a.status === 'in_progress'; }).length,
        questionCount: S().questions.length, maxQuestions: MAX_QUESTIONS, passPercent: Number(setting('passPercent')) || 60 } };
    }
    if (method === 'GET' && path === '/api/admin/questions') {
      return { status: 200, data: { questions: S().questions.slice().sort(function (a, b) { return a.position - b.position; })
        .map(function (q) { return { id: q.id, position: q.position, text: q.text, options: q.options.slice(), correct: q.correct, points: q.points, enabled: !!q.enabled }; }),
        maxQuestions: MAX_QUESTIONS } };
    }
    if (method === 'POST' && path === '/api/admin/questions') {
      var parsed = validateQuestion(body);
      if (parsed.error) return { status: 400, data: { error: parsed.error } };
      if (S().questions.length >= MAX_QUESTIONS) return { status: 409, data: { error: 'limit_reached' } };
      S().seq.q += 1;
      var pos = S().questions.reduce(function (m, q) { return Math.max(m, q.position); }, 0) + 1;
      S().questions.push({ id: S().seq.q, position: pos, text: parsed.text, options: parsed.options, correct: parsed.correct,
        points: parsed.points, enabled: parsed.enabled ? true : false });
      save();
      return { status: 200, data: { id: S().seq.q } };
    }
    var mQ = path.match(/^\/api\/admin\/questions\/(\d+)$/);
    if (mQ && method === 'PUT') {
      var qq = qById(Number(mQ[1]));
      if (!qq) return { status: 404, data: { error: 'not_found' } };
      var p2 = validateQuestion(body);
      if (p2.error) return { status: 400, data: { error: p2.error } };
      qq.text = p2.text; qq.options = p2.options; qq.correct = p2.correct; qq.points = p2.points;
      if (owner) qq.enabled = p2.enabled;
      save();
      return { status: 200, data: { ok: true } };
    }
    if (mQ && method === 'DELETE') {
      if (!owner) return { status: 403, data: { error: 'forbidden' } };
      S().questions = S().questions.filter(function (q) { return q.id !== Number(mQ[1]); });
      S().questions.sort(function (a, b) { return a.position - b.position; }).forEach(function (q, i) { q.position = i + 1; });
      save();
      return { status: 200, data: { ok: true } };
    }
    var mMove = path.match(/^\/api\/admin\/questions\/(\d+)\/move$/);
    if (mMove && method === 'POST') {
      var id = Number(mMove[1]);
      var dir = Number(body.direction) === -1 ? -1 : 1;
      var rows = S().questions.slice().sort(function (a, b) { return a.position - b.position; });
      var idx = -1;
      rows.forEach(function (q, i) { if (q.id === id) idx = i; });
      if (idx < 0) return { status: 404, data: { error: 'not_found' } };
      var target = idx + dir;
      if (target >= 0 && target < rows.length) {
        var tmp = rows[idx]; rows[idx] = rows[target]; rows[target] = tmp;
        rows.forEach(function (q, i) { q.position = i + 1; });
        save();
      }
      return { status: 200, data: { ok: true } };
    }
    var mToggle = path.match(/^\/api\/admin\/questions\/(\d+)\/toggle$/);
    if (mToggle && method === 'POST') {
      if (!owner) return { status: 403, data: { error: 'forbidden' } };
      var qt = qById(Number(mToggle[1]));
      if (!qt) return { status: 404, data: { error: 'not_found' } };
      qt.enabled = !qt.enabled; save();
      return { status: 200, data: { ok: true, enabled: qt.enabled } };
    }
    if (method === 'GET' && path === '/api/admin/attempts') {
      var status = search.get('status') || '', term = (search.get('q') || '').toLowerCase();
      var list = S().attempts.filter(function (a) {
        if (status && a.status !== status) return false;
        if (!term) return true;
        return [a.name, a.email, a.account, a.branch].join(' ').toLowerCase().indexOf(term) >= 0;
      }).sort(function (a, b) { return b.startedAt - a.startedAt; }).slice(0, 300);
      return { status: 200, data: { attempts: list.map(function (a) {
        return { id: a.id, name: a.name, email: a.email, account: a.account, branch: a.branch, status: a.status,
          startedAt: a.startedAt, submittedAt: a.submittedAt, score: a.score, maxScore: a.maxScore, percent: a.percent,
          passed: a.passed === null ? null : !!a.passed, late: !!a.late }; }) } };
    }
    var mAt = path.match(/^\/api\/admin\/attempts\/([a-f0-9]{24})$/);
    if (mAt && method === 'GET') {
      var a3 = attemptById(mAt[1]);
      if (!a3) return { status: 404, data: { error: 'not_found' } };
      return { status: 200, data: {
        attempt: { id: a3.id, name: a3.name, email: a3.email, account: a3.account, branch: a3.branch, status: a3.status,
          startedAt: a3.startedAt, submittedAt: a3.submittedAt, score: a3.score, maxScore: a3.maxScore, percent: a3.percent,
          passed: a3.passed === null ? null : !!a3.passed, late: !!a3.late, ip: 'this computer' },
        items: a3.items.map(function (it) { return { answerId: it.position, position: it.position, text: it.text,
          options: it.options, correct: it.correct, points: it.points, chosen: it.chosen,
          autoPoints: it.auto || 0, awarded: it.awarded || 0,
          override: it.override === undefined ? null : it.override, overrideNote: it.note || '' }; }),
        passPercent: Number(setting('passPercent')) || 60 } };
    }
    var mAns = path.match(/^\/api\/admin\/attempts\/([a-f0-9]{24})\/answers\/(\d+)$/);
    if (mAns && method === 'POST') {
      var a4 = attemptById(mAns[1]);
      if (!a4) return { status: 404, data: { error: 'not_found' } };
      var item = null;
      a4.items.forEach(function (it) { if (it.position === Number(mAns[2])) item = it; });
      if (!item) return { status: 404, data: { error: 'answer_not_found' } };
      var raw = body.points, override = null;
      if (raw !== null && raw !== undefined && raw !== '') {
        var num = Number(raw);
        if (!isFinite(num) || num < 0 || num > 100) return { status: 400, data: { error: 'bad_points' } };
        override = num;
      }
      item.override = override;
      item.awarded = override !== null ? override : item.auto;
      item.note = String(body.note || '').slice(0, 300);
      var t = totals(a4);
      save();
      return { status: 200, data: { ok: true, awarded: item.awarded, score: t.score, max: t.max, percent: t.percent, passed: t.passed } };
    }
    if (mAt && method === 'DELETE') {
      if (!owner) return { status: 403, data: { error: 'forbidden' } };
      S().attempts = S().attempts.filter(function (a) { return a.id !== mAt[1]; });
      save();
      return { status: 200, data: { ok: true } };
    }
    if (method === 'GET' && path === '/api/admin/accounts') {
      return { status: 200, data: { accounts: S().admins.map(function (a) {
        return { id: a.id, username: a.username, displayName: a.displayName, role: a.role, active: !!a.active,
          createdAt: a.createdAt || Date.now(), isSelf: a.id === admin.id }; }) } };
    }
    if (method === 'POST' && path === '/api/admin/accounts') {
      var uname = String(body.username || '').trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,60}$/.test(uname)) return { status: 400, data: { error: 'bad_username' } };
      if (S().admins.some(function (a) { return a.username === uname; })) return { status: 409, data: { error: 'username_taken' } };
      var pw = L.makePassword();
      S().seq.adm += 1;
      S().admins.push({ id: S().seq.adm, username: uname, displayName: String(body.displayName || 'Administrator').slice(0, 60),
        role: 'admin', active: true, salt: L.hex(8), pass: L.hash(L.hex(8)), session: null, createdAt: Date.now() });
      var created = S().admins[S().admins.length - 1];
      created.pass = L.hash(created.salt + pw);
      save();
      return { status: 200, data: { ok: true, username: uname, role: 'admin', password: pw } };
    }
    var mAcc = path.match(/^\/api\/admin\/accounts\/(\d+)(?:\/(active|password))?$/);
    if (mAcc && method === 'POST') {
      var target = null;
      S().admins.forEach(function (a) { if (a.id === Number(mAcc[1])) target = a; });
      if (!target) return { status: 404, data: { error: 'not_found' } };
      if (mAcc[2] === 'active') {
        var active = body.active ? 1 : 0;
        if (!active && target.id === admin.id) return { status: 400, data: { error: 'cannot_disable_self' } };
        if (!active && target.role === 'owner' && S().admins.filter(function (a) { return a.role === 'owner' && a.active && a.id !== target.id; }).length === 0) {
          return { status: 400, data: { error: 'last_owner' } };
        }
        target.active = !!active;
        if (!active) target.session = null;
        save();
        return { status: 200, data: { ok: true, active: !!active } };
      }
      if (mAcc[2] === 'password') {
        var np = L.makePassword();
        target.salt = L.hex(8); target.pass = L.hash(target.salt + np); target.session = null;
        save();
        return { status: 200, data: { ok: true, username: target.username, password: np } };
      }
      return { status: 400, data: { error: 'bad_action' } };
    }
    if (mAcc && method === 'DELETE') {
      var t2 = null;
      S().admins.forEach(function (a) { if (a.id === Number(mAcc[1])) t2 = a; });
      if (!t2) return { status: 404, data: { error: 'not_found' } };
      if (t2.id === admin.id) return { status: 400, data: { error: 'cannot_delete_self' } };
      if (t2.role === 'owner' && S().admins.filter(function (a) { return a.role === 'owner' && a.id !== t2.id; }).length === 0) {
        return { status: 400, data: { error: 'last_owner' } };
      }
      S().admins = S().admins.filter(function (a) { return a.id !== t2.id; });
      save();
      return { status: 200, data: { ok: true } };
    }
    if (method === 'PUT' && path === '/api/admin/settings') {
      var updates = {};
      var strFields = { brandName: 40, brandTagline: 60, examTitle: 90, examIntro: 500, resultNote: 300 };
      for (var key in strFields) {
        if (body[key] === undefined) continue;
        var val = String(body[key]).replace(/\s+/g, ' ').trim().slice(0, strFields[key]);
        if (!val) return { status: 400, data: { error: 'empty_' + key } };
        updates[key] = val;
      }
      if (body.durationMinutes !== undefined) {
        var dn = Number(body.durationMinutes);
        if (!Number.isInteger(dn) || dn < 1 || dn > 180) return { status: 400, data: { error: 'bad_duration' } };
        updates.durationMinutes = String(dn);
      }
      if (body.passPercent !== undefined) {
        var pn = Number(body.passPercent);
        if (!isFinite(pn) || pn < 0 || pn > 100) return { status: 400, data: { error: 'bad_pass' } };
        updates.passPercent = String(round1(pn));
      }
      ['oneAttemptPerEmail', 'showScoreToExaminee'].forEach(function (k) {
        if (body[k] !== undefined) updates[k] = body[k] ? '1' : '0';
      });
      for (var u in updates) S().settings[u] = updates[u];
      save();
      return { status: 200, data: { ok: true, settings: S().settings } };
    }
    if (method === 'POST' && path === '/api/admin/account') {
      var cur = typeof body.currentPassword === 'string' ? body.currentPassword : '';
      if (admin.pass !== L.hash(admin.salt + cur)) return { status: 401, data: { error: 'bad_current_password' } };
      var newUsername = admin.username;
      if (body.username !== undefined) {
        newUsername = String(body.username).trim().toLowerCase();
        if (!/^[a-z0-9._-]{3,60}$/.test(newUsername)) return { status: 400, data: { error: 'bad_username' } };
        if (S().admins.some(function (a) { return a.username === newUsername && a.id !== admin.id; })) {
          return { status: 409, data: { error: 'username_taken' } };
        }
      }
      admin.username = newUsername;
      if (body.newPassword !== undefined && body.newPassword !== '') {
        if (typeof body.newPassword !== 'string' || body.newPassword.length < 8 || body.newPassword.length > 200) {
          return { status: 400, data: { error: 'weak_password' } };
        }
        admin.salt = L.hex(8); admin.pass = L.hash(admin.salt + body.newPassword);
      }
      save();
      return { status: 200, data: { ok: true, username: newUsername } };
    }
    return null;
  };
})();

window.__seedInit();

window.__csv = function () {
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const fmt = (ms) => (ms ? new Date(ms).toISOString().replace('T', ' ').slice(0, 16) : '');
  const lines = [['Name', 'Email', 'Account', 'Branch', 'Score', 'Max score', 'Percent', 'Result', 'Started', 'Submitted', 'Duration (minutes)'].join(',')];
  window.__LOCAL__.S.attempts.filter((a) => a.status === 'submitted')
    .sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0))
    .forEach((a) => {
      lines.push([a.name, a.email, a.account, a.branch, a.score, a.maxScore, a.percent, a.passed ? 'Pass' : 'Fail',
        fmt(a.startedAt), fmt(a.submittedAt), a.submittedAt ? Math.round((a.submittedAt - a.startedAt) / 60000) : ''].map(esc).join(','));
    });
  return '\ufeff' + lines.join('\r\n');
};

module.exports = { handle: window.__localHandle, L: window.__LOCAL__, info: window.__examInfo, csv: window.__csv };
