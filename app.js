/* Kashkoul web — الورقة الكبيرة. Host-authoritative over BroadcastChannel / Supabase. */
(function () {
  const app = document.getElementById('app');
  const words = window.KSH_WORDS || [];
  const params = new URLSearchParams(location.search);

  let engine = null;          // host only
  let view = null;            // this player's view
  let me = null;              // {id, token, name}
  let isHost = false;
  let roomCode = (location.hash.match(/#\/r\/([A-Z0-9]{4})/i) || [])[1];
  if (roomCode) roomCode = roomCode.toUpperCase();
  let net = null;
  let tickTimer = null;
  let renderTimer = null;
  let canvasEl = null, ctx = null, drawing = false;
  let myStrokes = [], myRound = -1;
  let pickDiff = 'سهل', pickSecs = 60;
  let lastPhase = '';

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => String(n).replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);

  function toast(msg) {
    const el = document.createElement('div');
    el.className = 'toast'; el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  /* ---------------- transport ---------------- */
  let hostClaimed = null;
  let snapshot = null;
  let onlineIds = [];
  let lastPubSig = '';
  let lastPubAt = 0;
  let lastSnapAt = 0;
  let lastPhaseSent = '';
  let msgCount = 0;
  let probing = 0;

  function makeNet() {
    net = window.KSH.supabaseNet(roomCode, { selfId: me.id });
    net.on(onMsg);
    net.onPresence(ids => { onlineIds = ids; onPresence(); });
  }

  function onMsg(msg) {
    if (!msg) return;
    if (msg.from && msg.from !== me.id) {
      if (probing && Date.now() < probing) { standDown(); return; }
      if (msg.t === 'claim') { hostClaimed = msg.from; return; }
    }
    if (msg.t === 'action') { if (isHost && engine) applyAction(msg.pid, msg.action, msg.args || {}); return; }
    if (msg.t === 'err') { if (msg.to === me.id) toast(msg.error); return; }
    if (msg.t === 'state') {
      if (isHost) return;
      msgCount += 1;
      if (msg.snap) snapshot = msg.snap;
      if (msg.to === me.id) { view = msg.view; hostClaimed = null; scheduleRender(); return; }
      if (msg.to !== '*') return;
      const prev = view;
      const v = personalize(msg.view, me.id);
      if (prev && prev.word && v.actorId === me.id && prev.round === v.round) { v.word = prev.word; v.icon = prev.icon; }
      if (!prev || sig(prev) !== sig(v)) { view = v; scheduleRender(); }
      else { view = v; }
    }
  }

  function sanitize() {
    const st = engine.state;
    const secret = ['pick', 'ready', 'round', 'steal'].indexOf(st.phase) >= 0;
    const c = JSON.parse(JSON.stringify({
      code: st.code, phase: st.phase, round: st.round, totalRounds: st.totalRounds, players: st.players,
      hostId: st.hostId, teams: st.teams, actorId: st.actorId, word: st.word, category: st.category,
      icon: st.icon, difficulty: st.difficulty, value: st.value, roundLenMs: st.roundLenMs,
      endsAt: st.endsAt, startedAt: st.startedAt, result: st.result, gallery: st.gallery,
      used: st.used, sweep: st.sweep, stealUsed: st.stealUsed, stealReason: st.stealReason,
      strokes: st.strokes.slice(-120), guesses: st.guesses.slice(-10)
    }));
    if (secret) { c.word = null; c.category = null; c.icon = null; c.difficulty = null; c.value = 0; c.result = null; }
    return c;
  }

  function standDown() {
    if (!isHost) return;
    isHost = false; engine = null; probing = 0;
    clearInterval(tickTimer); tickTimer = null;
    if (net) net.close();
    view = null;
    startGuest();
  }

  function startHost(restore) {
    isHost = true;
    engine = window.KSH.createEngine(words, { code: roomCode });
    if (restore) {
      const st = engine.state;
      Object.assign(st, restore);
      st.hostId = me.id;
      st.players.forEach(p => { if (p.id === me.id) p.connected = true; });
      if (['pick', 'ready', 'round', 'steal'].indexOf(st.phase) >= 0) {
        st.phase = 'reveal'; st.endsAt = Date.now(); st.word = null; st.icon = null;
        st.result = { word: '—', category: '', icon: '', difficulty: '', value: 0, winners: [], points: {}, sweep: false, reason: 'صاحب الغرفة خرج' };
      }
    }
    makeNet();
    probing = Date.now() + 1800;
    publish(true);
    clearInterval(tickTimer);
    tickTimer = setInterval(() => { if (engine) { engine.tick(Date.now()); publish(); } }, 400);
  }

  function applyAction(p, a, x) {
      let res = { ok: true };
      const now = Date.now();
      if (a === 'join') { res = engine.join(x.name, x); }
      else if (a === 'start') res = engine.start(p, now);
      else if (a === 'teams') res = engine.setTeams(x.on, p);
      else if (a === 'setup') res = engine.setup(p, x.difficulty, x.seconds, now);
      else if (a === 'ready') res = engine.ready(p, now);
      else if (a === 'stroke') res = engine.stroke(p, x.points, now);
      else if (a === 'clear') res = engine.clear(p);
      else if (a === 'guess') res = engine.guess(p, x.text, now);
      else if (a === 'skip') res = engine.skip(p, now);
      else if (a === 'next') res = engine.next(p, now);
      else if (a === 'restart') res = engine.restart(p);
      else if (a === 'bye') engine.leave(p);
      if (res && res.error) net.send({ t: 'err', to: p, error: res.error });
      publish();
      return res;
  }

  function publish(force) {
    if (!isHost || !engine) return;
    if (me) { view = engine.view(me.id); scheduleRender(); }
    const st = engine.state;
    const sigv = JSON.stringify([st.phase, st.round, st.endsAt, st.teams, st.actorId, st.sweep,
      st.strokes.length, st.guesses.length, st.players.map(p => [p.id, p.score, p.connected, p.acts || 0])]);
    const now = Date.now();
    if (!force && sigv === lastPubSig && now - lastPubAt < 2000) return;
    lastPubSig = sigv; lastPubAt = now;
    const msg = { t: 'state', to: '*', from: me.id, view: engine.view(null) };
    if (force || st.phase !== lastPhaseSent || now - lastSnapAt > 5000) {
      msg.snap = sanitize();
      lastSnapAt = now;
    }
    lastPhaseSent = st.phase;
    net.send(msg);
    const secret = ['pick', 'ready', 'round', 'steal'].indexOf(st.phase) >= 0;
    if (secret && st.actorId && st.actorId !== me.id) {
      net.send({ t: 'state', to: st.actorId, from: me.id, view: engine.view(st.actorId) });
    }
  }

  function personalize(v, meId) {
    const pl = (v.players || []).filter(p => p.id === meId)[0] || null;
    v.you = pl ? { id: pl.id, name: pl.name, isHost: !!pl.isHost, isActor: !!pl.isActor, team: pl.team, guessed: !!pl.guessed } : null;
    return v;
  }

  let joinTries = 0;

  function startGuest() {
    isHost = false;
    makeNet();
    joinTries = 0;
    const tryJoin = () => {
      if (isHost || view || !net) return;
      joinTries += 1;
      net.send({ t: 'action', pid: me.id, action: 'join', args: { name: me.name, id: me.id, rejoinId: me.id } });
      if (joinTries < 25) setTimeout(tryJoin, 2000);
    };
    tryJoin();
  }

  function onPresence() {
    if (!me) return;
    if (isHost && engine) {
      let changed = false;
      engine.state.players.forEach(p => {
        const on = onlineIds.indexOf(p.id) >= 0;
        if (p.connected !== on) { p.connected = on; changed = true; }
      });
      if (changed) publish(true);
      return;
    }
    if (!view || !view.players) return;
    const hostId = view.hostId;
    if (!hostId || onlineIds.indexOf(hostId) >= 0) { hostClaimed = null; return; }
    if (hostClaimed && onlineIds.indexOf(hostClaimed) >= 0) return;
    const order = view.players.filter(p => onlineIds.indexOf(p.id) >= 0).map(p => p.id);
    if (!order.length) return;
    if (order[0] === me.id) takeOver();
  }

  function takeOver() {
    if (isHost) return;
    const base = snapshot;
    if (net) net.close();
    startHost(base);
    net.send({ t: 'claim', id: me.id, from: me.id });
    applyAction(me.id, 'join', { name: me.name, id: me.id, rejoinId: me.id });
    publish(true);
    toast('بقيت صاحب الغرفة');
  }

  function act(action, args) {
    if (!me) return;
    if (isHost && engine) applyAction(me.id, action, args || {});
    else net.send({ t: 'action', pid: me.id, action, args: args || {} });
  }
  function updateTimer(v) {
    const el = document.getElementById('timer');
    if (!el || !v.endsAt) return;
    const left = Math.max(0, Math.round((v.endsAt - Date.now()) / 1000));
    el.textContent = num(left) + ' ث';
  }

  function scheduleRender() { if (!renderTimer) renderTimer = setTimeout(() => { renderTimer = null; render(); }, 30); }

  /* ---------------- canvas ---------------- */
  function paintBoard(strokes) {
    if (!canvasEl) return;
    if (drawing) return;
    const r = { width: canvasEl.clientWidth, height: canvasEl.clientHeight };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvasEl.width !== Math.round(r.width * dpr) || canvasEl.height !== Math.round(r.height * dpr)) {
      canvasEl.width = Math.round(r.width * dpr);
      canvasEl.height = Math.round(r.height * dpr);
      ctx = canvasEl.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    if (!ctx) ctx = canvasEl.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, r.width, r.height);
    ctx.strokeStyle = '#14120F';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    (strokes || []).forEach(s => {
      if (!s || !s.length) return;
      if (s.length === 1) {
        ctx.beginPath();
        ctx.arc(s[0][0], s[0][1], 2.2, 0, Math.PI * 2);
        ctx.fillStyle = '#14120F';
        ctx.fill();
        return;
      }
      ctx.beginPath();
      ctx.moveTo(s[0][0], s[0][1]);
      for (let i = 1; i < s.length - 1; i++) {
        const mx = (s[i][0] + s[i + 1][0]) / 2, my = (s[i][1] + s[i + 1][1]) / 2;
        ctx.quadraticCurveTo(s[i][0], s[i][1], mx, my);
      }
      const L = s[s.length - 1];
      ctx.lineTo(L[0], L[1]);
      ctx.stroke();
    });
  }

  function bindCanvas(canDraw) {
    if (!canvasEl) return;
    const pos = e => {
      const r = canvasEl.getBoundingClientRect();
      return [Math.round(e.clientX - r.left), Math.round(e.clientY - r.top)];
    };
    canvasEl.style.touchAction = 'none';
    let down = false, live = [], buf = [], lastSent = null, sentAt = 0;

    const style = () => {
      if (!ctx) ctx = canvasEl.getContext('2d');
      ctx.strokeStyle = '#14120F'; ctx.fillStyle = '#14120F';
      ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    };
    const dot = p => { style(); ctx.beginPath(); ctx.arc(p[0], p[1], 2.2, 0, Math.PI * 2); ctx.fill(); };
    const seg = (a, b, c) => {
      style();
      ctx.beginPath();
      if (!a) { ctx.moveTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); }
      else {
        ctx.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        ctx.quadraticCurveTo(b[0], b[1], (b[0] + c[0]) / 2, (b[1] + c[1]) / 2);
      }
      ctx.stroke();
    };
    const flush = force => {
      if (!buf.length) return;
      if (!force && buf.length < 2) return;
      const rest = buf; buf = [];
      const pts = lastSent ? [lastSent].concat(rest) : rest.slice();
      lastSent = rest[rest.length - 1];
      act('stroke', { points: pts });
    };
    const addPoint = p => {
      const n = live.length;
      if (!n) dot(p);
      else if (n === 1) seg(null, live[0], p);
      else seg(live[n - 2], live[n - 1], p);
      live.push(p);
      buf.push(p);
      const t = Date.now();
      if (t - sentAt > 60) { sentAt = t; flush(false); }
    };
    const pointsOf = e => {
      let list = [];
      try { if (e.getCoalescedEvents) list = e.getCoalescedEvents() || []; } catch (err) { list = []; }
      if (!list.length) list = [e];
      return list.map(pos);
    };

    canvasEl.addEventListener('pointerdown', e => {
      if (!canDraw) return;
      down = true; drawing = true; live = []; buf = []; lastSent = null; sentAt = 0;
      try { canvasEl.setPointerCapture(e.pointerId); } catch (err) {}
      if (e.preventDefault) e.preventDefault();
      if (!myStrokes.length || myRound !== (view && view.round)) { myStrokes = []; }
      myStrokes.push(live);
      pointsOf(e).forEach(addPoint);
      flush(true);
    });
    canvasEl.addEventListener('pointermove', e => {
      if (!down || !canDraw) return;
      if (e.preventDefault) e.preventDefault();
      pointsOf(e).forEach(addPoint);
    });
    const stop = () => {
      if (!down) return;
      down = false; flush(true);
      drawing = false;
      if (view) setTimeout(() => { if (view && !drawing) paintBoard(strokesFor(view)); }, 120);
    };
    canvasEl.addEventListener('pointerup', stop);
    canvasEl.addEventListener('pointercancel', stop);
    canvasEl.addEventListener('pointerleave', stop);
  }

  function strokesFor(v) {
    if (v && v.you && v.you.isActor && myStrokes.length) return myStrokes;
    return (v && v.strokes) || [];
  }

  /* ---------------- screens ---------------- */
  function home() {
    const games = [['🚌', 'أتوبيس كومبليت', 1], ['✏️', 'ارسم وخمّن', 0], ['🔑', 'كلمة السر', 1], ['🎭', 'من غير كلام', 1], ['⏱️', 'خمسة في دقيقة', 1], ['🎯', 'من أنا', 1], ['🎬', 'أفلام', 1]];
    app.innerHTML = `<div class="screen home">
      <div class="grain"></div><div class="margin"></div>
      <div class="brand">كشكول<small>ورقة واحدة · اللعبة اللي بتجمع الشلة</small></div>
      <div class="list">${games.map(([e, n, soon], i) =>
        `<div class="li ${soon ? 'soon' : ''}" style="animation-delay:${i * 45}ms"><span class="emj">${e}</span>${n}<i>${soon ? 'قريبًا' : 'افتح'}</i></div>`).join('')}</div>
      <div class="cta" id="create">افتح غرفة جديدة</div>
      <div class="cta ghost" id="join">ادخل بكود</div>
    </div>`;
    document.getElementById('create').onclick = () => {
      roomCode = Math.random().toString(36).slice(2, 6).toUpperCase().replace(/[01]/g, 'A');
      localStorage.setItem('ksh_owner_' + roomCode, '1');
      location.hash = '#/r/' + roomCode;
      boot();
    };
    document.getElementById('join').onclick = () => {
      const c = (prompt('اكتب كود الغرفة') || '').trim().toUpperCase();
      if (c.length < 3) return;
      roomCode = c;
      location.hash = '#/r/' + c;
      boot();
    };
  }

  function joinScreen() {
    app.innerHTML = `<div class="screen pick">
      <div class="grain"></div><div class="margin"></div>
      <h2>ادخل غرفة ${esc(roomCode)}</h2>
      <p class="hintline">اكتب اسمك وهتلاقي نفسك على الورقة.</p>
      <input id="name" placeholder="اسمك" maxlength="16" style="border:1.5px solid var(--ink);background:#fff;padding:13px;border-radius:4px;font:700 15px Cairo">
      <div class="cta" id="go">يلا</div>
    </div>`;
    const input = document.getElementById('name');
    input.focus();
    const go = () => {
      const name = input.value.trim() || 'لاعب';
      me = { id: 'p' + Math.random().toString(36).slice(2, 10), token: 't' + Math.random().toString(36).slice(2, 10), name };
      sessionStorage.setItem('ksh_me_' + roomCode, JSON.stringify(me));
      if (hostIntent) {
        localStorage.setItem('ksh_owner_' + roomCode, '1');
        startHost();
        act('join', { name: me.name, id: me.id });
        view = engine.view(me.id);
        render();
      } else {
        startGuest();
      }
    };
    document.getElementById('go').onclick = go;
    input.onkeydown = e => { if (e.key === 'Enter') go(); };
  }

  function lobby(v) {
    const host = v.you && v.you.isHost;
    const link = location.origin + location.pathname + '#/r/' + v.code;
    app.innerHTML = `<div class="screen lobby">
      <div class="grain"></div><div class="margin"></div>
      <h2>الغرفة ${esc(v.code)}</h2>
      <div class="share" id="share">${esc(link)}</div>
      <div class="players">${v.players.map(p =>
        `<div class="pl ${p.team}"><b>${esc(p.name)}</b>${p.isHost ? '<span class="tag">صاحب الغرفة</span>' : ''}
         ${v.teams ? `<span class="tag">${p.team === 'a' ? 'فريق ١' : 'فريق ٢'}</span>` : ''}
         <span class="sc">${num(p.score)}</span></div>`).join('')}</div>
      ${host ? `<div class="row"><div class="cta ghost" id="teams">${v.teams ? 'اللعب فردي' : 'وضع فريقين'}</div></div>` : '<p class="hintline">استنى صاحب الغرفة يبدأ.</p>'}
      ${host ? '<div class="cta" id="start">ابدأ الماتش</div>' : ''}
    </div>`;
    const sh = document.getElementById('share');
    if (sh) sh.onclick = () => { navigator.clipboard && navigator.clipboard.writeText(link); toast('اللينك اتنسخ'); };
    const t = document.getElementById('teams');
    if (t) t.onclick = () => act('teams', { on: !v.teams });
    const s = document.getElementById('start');
    if (s) s.onclick = () => act('start');
  }

  function pickScreen(v) {
    const mine = v.you && v.you.isActor;
    if (!mine) {
      const who = (v.players.find(p => p.isActor) || {}).name || '';
      app.innerHTML = `<div class="screen pick"><div class="grain"></div><div class="margin"></div>
        <h2>جولة ${num(v.round)} / ${num(v.totalRounds)}</h2>
        <p class="hintline">${esc(who)} بيختار الصعوبة والوقت…</p></div>`;
      return;
    }
    const diffs = ['سهل', 'متوسط', 'صعب'].map(d => `<button class="chip ${pickDiff === d ? 'on' : ''}" data-d="${d}">${d}</button>`).join('');
    const secs = (v.lengths || [45, 60, 90]).map(s => `<button class="chip ${pickSecs === s ? 'on' : ''}" data-s="${s}">${num(s)} ثانية</button>`).join('');
    app.innerHTML = `<div class="screen pick"><div class="grain"></div><div class="margin"></div>
      <h2>اختار الصعوبة والوقت</h2>
      <div class="chips" id="diffs">${diffs}</div>
      <p class="hintline">سهل نقطة · متوسط نقطتين · صعب ٣ نقط.</p>
      <div class="chips" id="secs">${secs}</div>
      <div class="cta" id="go">يلا، هات الكلمة</div></div>`;
    document.querySelectorAll('#diffs .chip').forEach(b => b.onclick = () => { pickDiff = b.dataset.d; pickScreen(v); });
    document.querySelectorAll('#secs .chip').forEach(b => b.onclick = () => { pickSecs = Number(b.dataset.s); pickScreen(v); });
    document.getElementById('go').onclick = () => act('setup', { difficulty: pickDiff, seconds: pickSecs });
  }

  function readyScreen(v) {
    const mine = v.you && v.you.isActor;
    if (!mine) {
      const who = (v.players.find(p => p.isActor) || {}).name || '';
      app.innerHTML = `<div class="screen ready"><div class="grain"></div><div class="margin"></div>
        <p class="hintline">${esc(v.category)} · ${esc(v.difficulty)}</p>
        <div class="bigword" style="font-size:26px">مستنيين ${esc(who)} يبدأ</div>
        <p class="hintline">المؤقت هيبدأ لما يدوس «يلا».</p></div>`;
      return;
    }
    app.innerHTML = `<div class="screen ready"><div class="grain"></div><div class="margin"></div>
      <p class="hintline">${esc(v.category)} · ${esc(v.difficulty)} · ${num(v.value)} نقط</p>
      <div class="bigicon emj">${esc(v.icon || '')}</div>
      <div class="bigword">${esc(v.word || '')}</div>
      <p class="hintline">الرسمة المساعدة لك لوحدك. الكلمة مش بتوصل أي جهاز تاني.</p>
      <div class="cta" id="go" style="width:100%">يلا ابدأ</div>
      <div class="cta ghost" id="skip" style="width:100%;margin-top:0">عدّيت الكلمة</div></div>`;
    document.getElementById('go').onclick = () => act('ready');
    document.getElementById('skip').onclick = () => act('skip');
  }

  function postsHtml(v) {
    return (v.feed || []).filter(f => !f.correct).slice(-4).map((f, i) =>
      `<div class="postit" style="top:${38 + i * 12}%;inset-inline-start:${i % 2 ? 52 : 8}%">${esc(f.name ? f.name + ': ' : '')}${esc(f.text)}</div>`).join('');
  }

  function roundScreen(v) {
    const mine = v.you && v.you.isActor;
    if (myRound !== v.round) { myRound = v.round; myStrokes = []; }
    const left = v.endsAt ? Math.max(0, Math.round((v.endsAt - Date.now()) / 1000)) : 0;
    const top = (v.players.slice().sort((a, b) => b.score - a.score)[0] || {});
    app.innerHTML = `<div class="screen" id="roundscreen">
      <div class="grain"></div><div class="margin"></div>
      <canvas class="board" id="board"></canvas>
      <div class="hud"><span>${v.teams ? 'فريق ' + (v.teamTurn === 'a' ? '١' : '٢') : 'جولة ' + num(v.round)} / ${num(v.totalRounds)}</span>
        <span class="timer" id="timer">${num(left)} ث</span></div>
      ${mine ? `<div class="wordcard" id="wordcard"><div class="k">${esc(v.category)} · ${esc(v.difficulty)} · ${num(v.value)} نقط</div>
          <div class="w">${esc(v.word || '')}</div>
          <div class="hint"><span class="emj">${esc(v.icon || '')}</span><span>رسمة مساعدة — لك لوحدك</span></div></div>`
        : `<div class="wordcard" style="transform:rotate(.6deg)"><div class="k">${esc(v.category)} · ${esc(v.difficulty)}</div>
           <div class="w" style="font-size:20px">${esc((v.players.find(p => p.isActor) || {}).name || '')} بيرسم</div></div>`}
      <div id="posts">${postsHtml(v)}</div>
      <div class="scribble" id="scrib">${num(top.score || 0)}<small>نقط ${esc(top.name || '')}</small></div>
      <div id="stealbar">${v.phase === 'steal' ? '<div class="stealbar">فرصة الفريق التاني · لو عرف ياخد النقطة</div>' : ''}</div>
      ${mine
        ? `<div class="guessbar"><button id="clear" style="flex:1">امسح</button><button id="skip" style="flex:1">عدّيت</button></div>`
        : `<div class="guessbar"><input id="guess" placeholder="اسم الحاجة اللي في الرسم" autocomplete="off"><button id="send">ابعت</button></div>`}
    </div>`;
    canvasEl = document.getElementById('board');
    ctx = null;
    paintBoard(strokesFor(v));
    bindCanvas(mine);
    const send = document.getElementById('send'), guess = document.getElementById('guess');
    if (send && guess) {
      const fire = () => { const t = guess.value.trim(); if (!t) return; guess.value = ''; act('guess', { text: t }); };
      send.onclick = fire;
      guess.onkeydown = e => { if (e.key === 'Enter') fire(); };
    }
    const clr = document.getElementById('clear');
    if (clr) clr.onclick = () => { myStrokes = []; paintBoard([]); act('clear'); };
    const sk = document.getElementById('skip');
    if (sk) sk.onclick = () => act('skip');
  }

  function syncRound(v) {
    updateTimer(v);
    const p = document.getElementById('posts');
    const html = postsHtml(v);
    if (p && p.innerHTML !== html) p.innerHTML = html;
    const top = (v.players.slice().sort((a, b) => b.score - a.score)[0] || {});
    const sc = document.getElementById('scrib');
    if (sc) sc.innerHTML = num(top.score || 0) + '<small>نقط ' + esc(top.name || '') + '</small>';
    const sb = document.getElementById('stealbar');
    if (sb) sb.innerHTML = v.phase === 'steal' ? '<div class="stealbar">فرصة الفريق التاني · لو عرف ياخد النقطة</div>' : '';
    if (!drawing) paintBoard(strokesFor(v));
  }

  function revealScreen(v) {
    const r = v.result || {};
    const mine = v.you && v.you.isActor;
    const pts = Object.keys(r.points || {}).map(id => {
      const p = v.players.find(x => x.id === id) || {};
      return `<div><span>${esc(p.name || '')}</span><b>+${num(r.points[id])}</b></div>`;
    }).join('');
    app.innerHTML = `<div class="reveal">
      <div class="grain"></div><div class="margin"></div>
      <p class="lbl">الكلمة كانت</p>
      <div class="emj" style="font-size:56px">${esc(r.icon || '')}</div>
      <div class="w">${esc(r.word || '')}</div>
      <p class="lbl">${esc(r.category || '')} · ${esc(r.difficulty || '')}</p>
      <p class="hintline">${(r.winners || []).length ? 'عرفوها: ' + r.winners.map(esc).join('، ') : esc(r.reason || 'محدش عرفها')}</p>
      ${r.sweep ? '<span class="tagline">الكل عرف · نقط زيادة للكل</span>' : ''}
      <div class="pts">${pts}</div>
      ${mine && v.you.isHost ? '<div class="cta" id="next" style="width:100%;margin-top:auto">الجولة الجاية</div>' : '<p class="hintline" style="margin-top:auto">الجولة الجاية بتبدأ لوحدها.</p>'}
    </div>`;
    const n = document.getElementById('next');
    if (n) n.onclick = () => act('next');
  }

  function finishedScreen(v) {
    const host = v.you && v.you.isHost;
    app.innerHTML = `<div class="screen gallery">
      <div class="grain"></div><div class="margin"></div>
      <h2>خلص الماتش</h2>
      <div class="players">${v.players.slice().sort((a, b) => b.score - a.score).map((p, i) =>
        `<div class="pl ${p.team}"><b>${num(i + 1)}. ${esc(p.name)}</b><span class="sc">${num(p.score)}</span></div>`).join('')}</div>
      <h2 style="font-size:22px;margin-top:8px">جاليري الرسومات</h2>
      <div class="gal-grid" id="gal"></div>
      ${host ? '<div class="cta" id="again">من الأول</div>' : ''}
    </div>`;
    const box = document.getElementById('gal');
    (v.gallery || []).slice().reverse().forEach(item => {
      const cell = document.createElement('div');
      cell.className = 'gal';
      cell.innerHTML = `<canvas width="300" height="220"></canvas><p>ج${num(item.round)} · ${esc(item.word)} · ${esc(item.actor)}</p>`;
      box.appendChild(cell);
      const cv = cell.querySelector('canvas'), c2 = cv.getContext('2d');
      c2.fillStyle = '#fff'; c2.fillRect(0, 0, 300, 220);
      c2.strokeStyle = '#14120F'; c2.lineWidth = 2.4; c2.lineCap = 'round'; c2.lineJoin = 'round';
      const maxX = Math.max(1, ...item.strokes.flat().map(p => p[0]));
      const maxY = Math.max(1, ...item.strokes.flat().map(p => p[1]));
      const k = Math.min(280 / maxX, 200 / maxY, 1);
      item.strokes.forEach(s => {
        if (!s.length) return;
        c2.beginPath(); c2.moveTo(s[0][0] * k + 10, s[0][1] * k + 10);
        for (let i = 1; i < s.length; i++) c2.lineTo(s[i][0] * k + 10, s[i][1] * k + 10);
        c2.stroke();
      });
    });
    if (!(v.gallery || []).length) box.innerHTML = '<p class="hintline">مفيش رسومات محفوظة.</p>';
    const a = document.getElementById('again');
    if (a) a.onclick = () => act('restart');
  }

  /* ---------------- render ---------------- */
  let lastSig = '';
  let roundKey = '';

  function sig(v) {
    return JSON.stringify({
      ph: v.phase, r: v.round, a: v.actorId, h: v.hostId, t: v.teams, tt: v.teamTurn,
      p: (v.players || []).map(p => [p.id, p.name, p.score, p.team, p.connected, p.guessed]),
      g: (v.feed || []).length, s: (v.strokes || []).length,
      res: v.result, sw: v.sweep, w: v.word || '', cat: v.category, d: v.difficulty, val: v.value,
      you: v.you, len: v.roundLenMs
    });
  }

  function render() {
    if (!view) return;
    const v = view;
    const s = sig(v);
    if (s === lastSig && document.querySelector('.screen')) { updateTimer(v); return; }
    lastSig = s;
    if (!v.you) { if (document.getElementById('name') == null) joinScreen(); return; }
    if (v.phase === 'lobby') return lobby(v);
    if (v.phase === 'pick') return pickScreen(v);
    if (v.phase === 'ready') return readyScreen(v);
    if (v.phase === 'round' || v.phase === 'steal') {
      const k = [v.round, v.actorId, v.phase === 'steal' ? 's' : 'r', v.you.isActor ? 1 : 0].join('|');
      if (document.getElementById('roundscreen') && k === roundKey) return syncRound(v);
      roundKey = k;
      return roundScreen(v);
    }
    roundKey = '';
    if (v.phase === 'reveal') { lastPhase = 'reveal'; return revealScreen(v); }
    return finishedScreen(v);
  }

  let hostIntent = false;

  function boot() {
    if (!roomCode) return home();
    me = JSON.parse(sessionStorage.getItem('ksh_me_' + roomCode) || 'null');
    const owner = localStorage.getItem('ksh_owner_' + roomCode) === '1';
    hostIntent = owner;
    if (!me) return joinScreen();
    if (owner) {
      startHost();
      act('join', { name: me.name, id: me.id });
      view = engine.view(me.id);
      render();
      return;
    }
    startGuest();
  }

  window.__ksh = () => ({
    host: isHost, phase: view && view.phase, players: ((view && view.players) || []).length,
    msgs: msgCount,
    guesses: (engine && engine.state.guesses.map(g => g.text)) || null,
    strokes: (engine && engine.state.strokes.length) || -1
  });
  setInterval(() => { if (view) updateTimer(view); }, 250);
  window.addEventListener('hashchange', () => location.reload());
  boot();
})();
