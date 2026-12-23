/* Kashkoul transport — Supabase Realtime (broadcast + presence). */
(function () {
  const SUPA_URL = 'https://iduymhyatppyjhprjhnf.supabase.co';
  const SUPA_KEY = 'sb_publishable_RsBD7gouBGPojUtSVjO8xg_z0CS7Ph2';
  let client = null;

  function sb() {
    if (!client) {
      client = window.supabase.createClient(SUPA_URL, SUPA_KEY, {
        realtime: { params: { eventsPerSecond: 25 } },
        auth: { persistSession: false }
      });
    }
    return client;
  }

  window.KSH = window.KSH || {};

  window.KSH.supabaseNet = function (code, opts) {
    opts = opts || {};
    const selfId = opts.selfId;
    const handlers = [];
    const presHandlers = [];
    const queue = [];
    let ready = false;

    const ch = sb().channel('ksh-' + code, {
      config: {
        broadcast: { self: false, ack: false },
        presence: { key: selfId || undefined }
      }
    });

    ch.on('broadcast', { event: 'm' }, p => { if (p && p.payload) handlers.forEach(h => h(p.payload)); });

    const readPresence = () => {
      const st = ch.presenceState() || {};
      const ids = [];
      Object.keys(st).forEach(k => {
        const rows = st[k] || [];
        rows.forEach(r => { const id = (r && r.id) || k; if (id && ids.indexOf(id) < 0) ids.push(id); });
        if (!rows.length && k) ids.push(k);
      });
      return ids;
    };

    ch.on('presence', { event: 'sync' }, () => { const ids = readPresence(); presHandlers.forEach(f => f(ids)); });

    ch.subscribe(async status => {
      if (status === 'SUBSCRIBED') {
        ready = true;
        while (queue.length) ch.send({ type: 'broadcast', event: 'm', payload: queue.shift() });
        if (selfId) { try { await ch.track({ id: selfId, at: Date.now() }); } catch (e) {} }
        const ids = readPresence();
        presHandlers.forEach(f => f(ids));
      }
    });

    return {
      send(msg) {
        if (ready) ch.send({ type: 'broadcast', event: 'm', payload: msg });
        else { queue.push(msg); if (queue.length > 40) queue.shift(); }
      },
      on(fn) { handlers.push(fn); },
      onPresence(fn) { presHandlers.push(fn); },
      close() { try { ch.unsubscribe(); } catch (e) {} },
      isReady() { return ready; }
    };
  };
})();
