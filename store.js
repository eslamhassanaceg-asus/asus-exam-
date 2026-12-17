'use strict';
/* Postgres-backed document store for the exam platform.
   One row holds the whole platform state as JSONB. Writes are queued and
   coalesced, so a burst of answers costs one UPDATE. */
const { Pool } = require('pg');

const KEY = 'asus_laptop_exam_v1';
const state = { doc: null, session: null, outSession: null, dirty: false, writing: null };

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && /neon\.tech|sslmode=require/.test(process.env.DATABASE_URL)
    ? { rejectUnauthorized: false }
    : undefined,
  max: 3,
});

async function init() {
  await pool.query(`CREATE TABLE IF NOT EXISTS app_state (
    id integer PRIMARY KEY,
    doc jsonb NOT NULL,
    updated_at timestamptz
  )`);
  const res = await pool.query('SELECT doc FROM app_state WHERE id = 1');
  state.doc = res.rows.length ? res.rows[0].doc : null;
  if (!state.doc) {
    state.doc = null; // first boot: the app creates its own defaults
  }
}

function queueSave() {
  state.dirty = true;
  if (state.writing) return state.writing;
  state.writing = (async () => {
    while (state.dirty) {
      state.dirty = false;
      const doc = JSON.stringify(state.doc);
      await pool.query(
        `INSERT INTO app_state (id, doc, updated_at) VALUES (1, $1::jsonb, now())
         ON CONFLICT (id) DO UPDATE SET doc = $1::jsonb, updated_at = now()`,
        [doc]
      );
    }
    state.writing = null;
  })().catch((err) => { state.writing = null; console.error('[store] write failed', err.message); });
  return state.writing;
}

/* The app code is browser code: it talks to localStorage. Give it one. */
const localStorage = {
  getItem(k) {
    if (k === KEY) return state.doc ? JSON.stringify(state.doc) : null;
    if (k === 'asus_laptop_session') return state.session || null;
    return null;
  },
  setItem(k, v) {
    if (k === KEY) { state.doc = JSON.parse(v); queueSave(); return; }
    if (k === 'asus_laptop_session') { state.outSession = v; }
  },
  removeItem(k) {
    if (k === 'asus_laptop_session') { state.outSession = ''; }
  },
};

module.exports = { state, init, queueSave, localStorage, KEY, pool };
