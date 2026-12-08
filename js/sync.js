// Family sign-in and sync through Supabase. One row ("family") holds the whole planner.
// Sign-in uses an emailed code (not a link) so it works inside an iPad home-screen app.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.1/+esm';
let sb = null, session = null, lastWrite = null, timer = null, pending = false, lastState = null;
let onStatus = () => {}, onRemote = () => {};

const setStatus = s => { cloud.status = s; onStatus(s); };

export const cloud = {
  enabled: !!(SUPABASE_URL && SUPABASE_KEY),
  status: 'local',

  async init() {
    const { createClient } = await import(LIB);
    sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
    const { data } = await sb.auth.getSession();
    session = data.session;
    return !!session;
  },
  email: () => session?.user?.email || '',

  async sendCode(email) {
    // The email has both a code (for the iPad home-screen app) and a link. The link comes back to
    // this same address, so clicking it on the Mac signs in whichever browser it opens.
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: location.origin + location.pathname } });
    if (error) throw error;
  },
  async verify(email, token) {
    const { data, error } = await sb.auth.verifyOtp({ email, token, type: 'email' });
    if (error) throw error;
    session = data.session;
  },
  async signOut() { await sb.auth.signOut(); session = null; },

  async isMember() {
    const { data, error } = await sb.from('members').select('email').limit(1);
    return !error && data.length > 0;
  },

  async pull() {
    const { data, error } = await sb.from('family_state').select('data, updated_at').eq('id', 'family').maybeSingle();
    if (error) throw error;
    if (data) lastWrite = data.updated_at;
    return data ? data.data : null;
  },

  queue(state) {
    lastState = state; pending = true; setStatus('saving');
    clearTimeout(timer); timer = setTimeout(() => cloud.push(state), 800);
  },

  async push(state) {
    const now = new Date().toISOString();
    const { error } = await sb.from('family_state').upsert({ id: 'family', data: state, updated_at: now, updated_by: cloud.email() });
    if (error) { pending = true; setStatus(navigator.onLine ? 'error' : 'offline'); return false; }
    lastWrite = now; pending = false; setStatus('synced');
    return true;
  },

  // Changes made on another device arrive here. Ignored while this device has unsaved edits.
  listen(cb) {
    onRemote = cb;
    sb.channel('family-state')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'family_state' }, p => {
        const row = p.new; if (!row || !row.data || row.updated_at === lastWrite || pending) return;
        lastWrite = row.updated_at; onRemote(row.data);
      })
      .subscribe();
    // When the app comes back to the front (iPad), check for anything missed.
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState !== 'visible' || pending) return;
      const before = lastWrite;
      try { const d = await cloud.pull(); if (d && lastWrite !== before) onRemote(d); } catch { /* offline */ }
    });
  },
  onStatus(fn) { onStatus = fn; }
};

window.addEventListener('online', () => { if (cloud.enabled && pending && lastState) cloud.push(lastState); });
window.addEventListener('offline', () => { if (cloud.enabled) setStatus('offline'); });
