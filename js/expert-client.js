// The page's side of the Expert computer: asks js/expert-worker.js (Web Workers) for a move so the screen
// never freezes, and plays the seat as Hard when the worker is missing, fails or takes too long.
// A small pool of workers lets the computers' bids at a deal be worked out side by side.
//   const XC = SKExpertClient.make({ AI, url: 'js/expert-worker.js?v=1&engine=12&ai=22', size: 2 });
//   XC.move(view, seat).then(({ a, by, ms }) => ...)      by = 'expert' | 'hard' (fallback)
(function (root) {
  'use strict';
  function make(o) {
    const AI = o.AI, timeoutMs = o.timeoutMs || 8000, capMs = o.capMs || 4000;
    const size = Math.max(1, o.size || 1);
    const pool = []; // { w, busy }
    let broken = typeof Worker === 'undefined' || !o.url, seq = 0;
    const waiting = new Map(), queue = [];
    function spawn() {
      try {
        const w = new Worker(o.url), slot = { w, busy: 0 };
        w.onmessage = ev => { const d = ev.data || {}, f = waiting.get(d.id); slot.busy = 0; if (f) { waiting.delete(d.id); f(d); } pump(); };
        w.onerror = () => { broken = true; for (const f of waiting.values()) f({ error: 'worker error' }); waiting.clear(); queue.length = 0; };
        pool.push(slot);
        return slot;
      } catch (e) { broken = true; return null; }
    }
    function pump() {
      while (queue.length && !broken) {
        let slot = pool.find(s => !s.busy);
        if (!slot && pool.length < size) slot = spawn();
        if (!slot) return;
        const job = queue.shift();
        slot.busy = 1;
        try { slot.w.postMessage(job); } catch (e) { slot.busy = 0; const f = waiting.get(job.id); if (f) { waiting.delete(job.id); f({ error: 'post failed' }); } }
      }
    }
    function hard(view, seat) { return AI.act(view, seat, 'hard'); }
    function move(view, seat) {
      const t0 = Date.now();
      if (broken) {
        try { return Promise.resolve({ a: AI.act(view, seat, 'expert', Math.random, undefined, now() + capMs), by: 'expert', ms: Date.now() - t0 }); }
        catch (e) { return Promise.resolve({ a: hard(view, seat), by: 'hard', ms: Date.now() - t0, error: String(e && e.message || e) }); }
      }
      return new Promise(res => {
        const id = ++seq;
        const timer = setTimeout(() => { waiting.delete(id); res({ a: hard(view, seat), by: 'hard', ms: Date.now() - t0, error: 'timeout' }); }, timeoutMs);
        waiting.set(id, d => {
          clearTimeout(timer);
          if (d.error || !d.a) res({ a: hard(view, seat), by: 'hard', ms: Date.now() - t0, error: d.error || 'no move' });
          else res({ a: d.a, by: 'expert', ms: Date.now() - t0, think: d.ms });
        });
        queue.push({ id, view, seat, capMs, seed: Math.floor(Math.random() * 2147483647) });
        pump();
        if (broken) { const f = waiting.get(id); if (f) { waiting.delete(id); f({ error: 'no worker' }); } }
      });
    }
    const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    return { move, hard, terminate() { pool.forEach(s => s.w.terminate()); pool.length = 0; } };
  }
  const api = { make };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SKExpertClient = api;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
