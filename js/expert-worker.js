// Web Worker for the Expert computer (docs/expert-computer-plan.md): runs Expert's search off the page's
// thread. The page passes the script versions in the URL (expert-worker.js?v=1&engine=12&ai=22) so the
// worker loads the same files as the page.
// Message in: { id, view (that seat's view only), seat, cfg (optional), seed, capMs }; out: { id, a, ms } or { id, error }.
'use strict';
(function () {
  const q = new URLSearchParams(self.location.search), v = k => (q.get(k) ? '?v=' + q.get(k) : '');
  self.importScripts('engine.js' + v('engine'), 'ai.js' + v('ai'));
  function mulberry(seed) {
    return function () {
      let t = (seed = (seed + 0x6D2B79F5) | 0);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  self.onmessage = ev => {
    const d = ev.data || {};
    try {
      const t0 = performance.now();
      const a = self.SKAI.act(d.view, d.seat, 'expert', mulberry(d.seed || 1), d.cfg || undefined, t0 + (d.capMs || 4000));
      self.postMessage({ id: d.id, a, ms: performance.now() - t0 });
    } catch (e) { self.postMessage({ id: d.id, error: String((e && e.message) || e) }); }
  };
})();
