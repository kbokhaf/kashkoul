/* قول أميم — الواجهة */
(function () {
  const app = document.getElementById('app');
  const memes = (window.QA && window.QA.memes) || [];
  const sits = (window.QA && window.QA.sits) || [];
  const QUOTES = (window.QA && window.QA.quotes) || [];
  const CFG = window.QA_CONFIG || {};
  const QUOTES_ON = !!(CFG.quotes && QUOTES.length);
  const IMG = {};          // custom cards: id -> dataURL
  const CUSTOM = [];       // host: [{id, caption, data}]
  let uploadOpen = false;
  let engine = null, view = null, me = null, isHost = false, net = null, hostIntent = false;
  let roomCode = (location.hash.match(/#\/r\/([A-Z0-9]{4})/i) || [])[1];
  if (roomCode) roomCode = roomCode.toUpperCase();
  let lastSig = '', renderT = null;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => String(n).replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);

  function toast(m) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = m; document.body.appendChild(d); setTimeout(() => d.remove(), 2400); }

  /* ---------- net ---------- */
  function makeNet() {
    net = window.KSH.supabaseNet(roomCode, { selfId: me.id });
    net.on(onMsg);
  }
  function onMsg(msg) {
    if (!msg) return;
    if (msg.t === 'action') { if (isHost && engine) apply(msg.pid, msg.action, msg.args || {}); return; }
    if (msg.t === 'err') { if (msg.to === me.id) toast(msg.error); return; }
    if (msg.t === 'state' && msg.to === me.id && !isHost) { view = msg.view; schedule(); return; }
    if (msg.t === 'img') { IMG[msg.id] = msg.data; lastSig = ''; schedule(); return; }
  }
  function apply(p, a, x) {
    let r = { ok: true };
    if (a === 'join') { r = engine.join(x.name, x); if (CUSTOM.length) CUSTOM.forEach(c => net.send({ t: 'img', id: c.id, data: c.data, to: r.id })); }
    else if (a === 'mode') r = engine.setMode(p, x.mode);
    else if (a === 'start') { engine.opts = { customIds: CUSTOM.map(c => c.id) }; r = engine.start(p); }
    else if (a === 'answer') r = engine.answer(p, x.idx);
    else if (a === 'forceAnswer') r = engine.forceAnswer(p);
    else if (a === 'submit') r = engine.submit(p, x.id);
    else if (a === 'force') r = engine.force(p);
    else if (a === 'pick') r = engine.pick(p, x.idx);
    else if (a === 'next') r = engine.next(p);
    else if (a === 'restart') r = engine.restart(p);
    if (r && r.error) net.send({ t: 'err', to: p, error: r.error });
    publish();
  }
  let lastPub = '';
  function publish(force) {
    if (!isHost || !engine) return;
    view = engine.view(me.id);
    const st = engine.state;
    const sig = JSON.stringify([st.phase, st.round, st.subs.length, st.judgeId, st.quiz && [st.quiz.idx, st.quiz.revealed, Object.keys(st.quiz.answers).length], st.players.map(p => [p.id, p.score, p.connected, p.submitted]), st.prompt && st.prompt.id, st.winner]);
    if (!force && sig === lastPub) { schedule(); return; }
    lastPub = sig;
    st.players.filter(p => p.connected).forEach(p => net.send({ t: 'state', to: p.id, view: engine.view(p.id) }));
    schedule();
  }
  function act(a, x) {
    if (!me) return;
    if (isHost && engine) apply(me.id, a, x || {});
    else net.send({ t: 'action', pid: me.id, action: a, args: x || {} });
  }
  function startHost() {
    isHost = true;
    engine = window.QA.createEngine({ memes: memes, sits: sits, quotes: QUOTES },
      { code: roomCode, get customIds() { return CUSTOM.map(c => c.id); } });
    makeNet();
    publish(true);
  }
  let tries = 0;
  function startGuest() {
    isHost = false; makeNet(); tries = 0;
    const go = () => {
      if (isHost || view || !net) return;
      tries++; net.send({ t: 'action', pid: me.id, action: 'join', args: { name: me.name, id: me.id, rejoinId: me.id } });
      if (tries < 25) setTimeout(go, 2000);
    };
    go();
  }

  function schedule() { if (!renderT) renderT = setTimeout(() => { renderT = null; render(); }, 40); }

  /* ---------- screens ---------- */
  function home() {
    app.innerHTML = `<div class="screen">
      <h1>قول أميم</h1>
      <p class="hint">كروت ميمز + كروت مواقف. الحكم بينزل ميم، والباقي يختاروا أقرب موقف، واللي يضحّك الحكم بياخد نقطة.</p>
      <div class="spacer"></div>
      <div class="cta" id="create">افتح غرفة</div>
      <div class="cta ghost" id="join">ادخل بكود</div>
    </div>`;
    document.getElementById('create').onclick = () => {
      roomCode = Math.random().toString(36).slice(2, 6).toUpperCase().replace(/[01]/g, 'A');
      localStorage.setItem('qa_owner_' + roomCode, '1');
      location.hash = '#/r/' + roomCode; boot();
    };
    document.getElementById('join').onclick = () => {
      const c = (prompt('كود الغرفة') || '').trim().toUpperCase();
      if (c.length < 3) return;
      roomCode = c; location.hash = '#/r/' + c; boot();
    };
  }

  function joinScreen() {
    app.innerHTML = `<div class="screen">
      <h2>غرفة ${esc(roomCode)}</h2>
      <p class="hint">اكتب اسمك</p>
      <input id="name" type="text" maxlength="14" placeholder="اسمك">
      <div class="cta" id="go">يلا</div>
    </div>`;
    const inp = document.getElementById('name'); inp.focus();
    const go = () => {
      me = { id: 'p' + Math.random().toString(36).slice(2, 9), name: inp.value.trim() || 'لاعب' };
      sessionStorage.setItem('qa_me_' + roomCode, JSON.stringify(me));
      if (hostIntent) { startHost(); act('join', { name: me.name, id: me.id }); view = engine.view(me.id); render(); }
      else startGuest();
    };
    document.getElementById('go').onclick = go;
    inp.onkeydown = e => { if (e.key === 'Enter') go(); };
  }

  const MODES = { normal: 'عادي', reversed: 'معكوس', teams: 'سريع بفريقين' };
  if (QUOTES_ON) MODES.quotes = 'أقوال';

  function lobby(v) {
    const link = location.origin + location.pathname + '#/r/' + v.code;
    const host = v.you && v.you.isHost;
    app.innerHTML = `<div class="screen">
      <h2>غرفة <span class="code" style="display:inline-block;padding:2px 10px;font-size:20px;letter-spacing:3px">${esc(v.code)}</span></h2>
      <div class="share" id="share">${esc(link)}</div>
      <div class="chips">${Object.keys(MODES).map(m => `<div class="chip ${v.mode === m ? 'on' : ''}" data-m="${m}">${MODES[m]}</div>`).join('')}</div>
      <p class="hint">${v.mode === 'normal' ? 'الحكم بينزل ميم، والباقي بيختاروا موقف.' : v.mode === 'reversed' ? 'الحكم بينزل موقف، والباقي بيختاروا ميم.' : 'فريقين · ٤ جولات سريعة · الحكم بيتبدل.'}</p>
      <div class="plist">${v.players.map(p => `<div class="pl">${esc(p.name)}
        ${p.isHost ? '<span class="tag">صاحب الغرفة</span>' : ''}
        ${p.team ? `<span class="tag">${p.team === 'a' ? 'فريق ١' : 'فريق ٢'}</span>` : ''}
        <span class="sc">${num(p.score)}</span></div>`).join('')}</div>
      <div class="spacer"></div>
      ${host ? `<div class="cta ghost" id="upload">كروت من موبايلك${CUSTOM.length ? ' (' + num(CUSTOM.length) + ')' : ''}</div>` : ''}
      ${host ? '<div class="cta" id="start">ابدأ</div>' : '<p class="hint">استنى صاحب الغرفة يبدأ.</p>'}
    </div>`;
    const sh = document.getElementById('share');
    if (sh) sh.onclick = () => { navigator.clipboard && navigator.clipboard.writeText(link); toast('اللينك اتنسخ'); };
    app.querySelectorAll('.chip').forEach(c => {
      c.onclick = () => { if (host) act('mode', { mode: c.dataset.m }); else toast('الوضع على صاحب الغرفة'); };
    });
    const s = document.getElementById('start'); if (s) s.onclick = () => act('start');
    const up = document.getElementById('upload'); if (up) up.onclick = () => { uploadOpen = true; uploadScreen(); };
  }

  function promptCard(p) {
    if (!p) return '';
    if (p.kind === 'meme') return `<div class="prompt"><div class="lbl">الميم</div><img src="${srcOf(p.src)}" alt=""></div>`;
    return `<div class="prompt"><div class="lbl">الموقف</div><div class="t">${esc(p.text)}</div></div>`;
  }
  function srcOf(src) { return src && src.indexOf('custom:') === 0 ? (IMG[src.slice(7)] || '') : src; }
  function cardHtml(c, i, cls) {
    if (c.kind === 'meme') return `<div class="mcard ${cls || ''}" data-i="${i}"><img src="${srcOf(c.src)}" alt=""></div>`;
    return `<div class="scard ${cls || ''}" data-i="${i}">${esc(c.text)}</div>`;
  }

  function submitScreen(v) {
    const you = v.you;
    let body = '';
    if (you.isJudge) {
      body = `<div class="big">إنت الحكم</div>
        <p class="hint" style="text-align:center">${v.waitingCount ? `مستني ${num(v.waitingCount)} لاعبين يختاروا` : 'الكل اختار، اختار الكارت اللي يضحّك'}</p>
        ${you.isHost ? '<div class="cta ghost" id="force">خلّص الناقص</div>' : ''}`;
    } else if (you.submitted) {
      body = `<div class="big">اخترت ✓</div><p class="hint" style="text-align:center">مستنيين ${num(v.waitingCount)} لاعبين والباقي</p>`;
    } else {
      body = `<p class="hint">اختار ${v.prompt && v.prompt.kind === 'meme' ? 'الموقف' : 'الميم'} اللي يناسب الكارت:</p>
        <div class="grid">${you.hand.map((c, i) => cardHtml({ kind: v.prompt && v.prompt.kind === 'meme' ? 'sit' : 'meme', id: c.id, text: c.text, src: c.src }, i)).join('')}</div>`;
    }
    app.innerHTML = `<div class="screen">
      <div class="hud" style="display:flex;justify-content:space-between;font:800 13px Cairo;opacity:.7">
        <span>جولة ${num(v.round)} / ${num(v.totalRounds)}</span><span>${MODES[v.mode]}</span></div>
      ${promptCard(v.prompt)}
      ${body}
      <div class="spacer"></div>
      <div class="feed">${v.players.map(p => `${esc(p.name)}${p.isJudge ? ' (حكم)' : p.submitted ? ' ✓' : ''}`).join(' · ')}</div>
      ${v.you.isHost ? '<div class="hint" id="reset" style="text-align:center;text-decoration:underline">إعادة من الأول</div>' : ''}
    </div>`;
    const f = document.getElementById('force'); if (f) f.onclick = () => act('force');
    const rs = document.getElementById('reset'); if (rs) rs.onclick = () => act('restart');
    app.querySelectorAll('.mcard,.scard').forEach(el => { el.onclick = () => act('submit', { id: v.you.hand[+el.dataset.i].id }); });
  }

  function judgeScreen(v) {
    const you = v.you;
    if (you.isJudge) {
      app.innerHTML = `<div class="screen">
        <h2>اختار اللي يضحّك</h2>
        ${promptCard(v.prompt)}
        <div class="grid">${v.subs.map((c, i) => cardHtml(c, i)).join('')}</div>
      </div>`;
      app.querySelectorAll('.mcard,.scard').forEach(el => { el.onclick = () => act('pick', { idx: +el.dataset.i }); });
    } else {
      app.innerHTML = `<div class="screen">
        <h2>الحكم بيختار…</h2>
        ${promptCard(v.prompt)}
        <div class="grid">${v.subs.map((c, i) => cardHtml(c, i)).join('')}</div>
        <p class="hint" style="text-align:center">الكروت دي كلها من اللاعبين — مفيش أسماء.</p>
        ${you.isHost ? '<div class="hint" id="reset" style="text-align:center;text-decoration:underline">إعادة من الأول</div>' : ''}
      </div>`;
      const rs = document.getElementById('reset'); if (rs) rs.onclick = () => act('restart');
    }
  }

  function quizScreen(v) {
    const q = v.quiz; if (!q) return;
    const you = v.you;
    const answered = q.yourAnswer >= 0;
    app.innerHTML = `<div class="screen">
      <div class="hud" style="display:flex;justify-content:space-between;font:800 13px Cairo;opacity:.7">
        <span>سؤال ${num(v.round)} / ${num(v.totalRounds)}</span><span>أقوال</span></div>
      <div class="quote">«${esc(q.q)}»</div>
      <p class="hint">${answered ? 'مستنيين الباقي…' : 'مين قال القول ده؟'}</p>
      <div class="opts">${q.options.map((o, i) => `<div class="opt ${answered && q.yourAnswer === i ? 'on' : ''}" data-i="${i}">${esc(o)}</div>`).join('')}</div>
      <div class="spacer"></div>
      <div class="feed">${v.players.map(p => esc(p.name) + (p.answered ? ' ✓' : '')).join(' · ')}</div>
      ${you.isHost ? '<div class="hint" id="force" style="text-align:center;text-decoration:underline">خلّص الناقص</div>' : ''}
      ${you.isHost ? '<div class="hint" id="reset" style="text-align:center;text-decoration:underline">إعادة من الأول</div>' : ''}
    </div>`;
    if (!answered) app.querySelectorAll('.opt').forEach(el => { el.onclick = () => act('answer', { idx: +el.dataset.i }); });
    const f = document.getElementById('force'); if (f) f.onclick = () => act('forceAnswer');
    const rs = document.getElementById('reset'); if (rs) rs.onclick = () => act('restart');
  }

  function quizRevealScreen(v) {
    const q = v.quiz || {};
    const host = v.you.isHost;
    const right = v.players.filter(p => p.answered);
    app.innerHTML = `<div class="screen">
      <h2>الإجابة</h2>
      <div class="quote" style="font-size:19px">«${esc(q.q || '')}»</div>
      <div class="win"><div class="big">${esc(q.film || '')}</div><div class="hint" style="text-align:center">${num(q.year || '')} · ${esc(q.genre || '')}</div></div>
      <div class="opts">${(q.options || []).map((o, i) => `<div class="opt ${i === q.correct ? 'right' : (q.yourAnswer === i ? 'wrong' : '')}">${esc(o)}</div>`).join('')}</div>
      <div class="plist">${v.players.slice().sort((a, b) => b.score - a.score).map(p => `<div class="pl">${esc(p.name)}<span class="sc">${num(p.score)}</span></div>`).join('')}</div>
      <div class="spacer"></div>
      ${host ? `<div class="cta" id="next">${v.round >= v.totalRounds ? 'النتيجة' : 'السؤال الجاي'}</div>` : '<p class="hint" style="text-align:center">استنى صاحب الغرفة</p>'}
    </div>`;
    const n = document.getElementById('next'); if (n) n.onclick = () => act('next');
  }

  function uploadScreen() {
    app.innerHTML = `<div class="screen">
      <h2>كروت من موبايلك</h2>
      <p class="hint">اختار صور من معرض الموبايل، واكتب لكل صورة كلام. الصور بتفضل في الغرفة بس — مش بتترفع على أي سيرفر عام.</p>
      <input type="file" id="files" accept="image/*" multiple style="display:none">
      <div class="cta" id="pick">اختار صور</div>
      <div id="list" class="plist"></div>
      <div class="spacer"></div>
      <div class="cta" id="back">رجوع للغرفة</div>
    </div>`;
    const draw = () => {
      const box = document.getElementById('list');
      box.innerHTML = CUSTOM.map((c, i) => `<div class="upitem" data-i="${i}">
        <img src="${c.data}" alt="">
        <input type="text" class="upcap" data-i="${i}" value="${esc(c.caption)}" placeholder="كلام على الكارت">
        <button class="updel" data-i="${i}">حذف</button></div>`).join('');
      box.querySelectorAll('.upcap').forEach(inp => { inp.oninput = () => { CUSTOM[+inp.dataset.i].caption = inp.value; }; });
      box.querySelectorAll('.updel').forEach(b => { b.onclick = () => { CUSTOM.splice(+b.dataset.i, 1); draw(); }; });
    };
    draw();
    document.getElementById('pick').onclick = () => document.getElementById('files').click();
    document.getElementById('files').onchange = async (e) => {
      const files = Array.from(e.target.files || []);
      for (const f of files) {
        const data = await shrink(f);
        if (!data) continue;
        CUSTOM.push({ id: 'c' + String(CUSTOM.length + 1).padStart(3, '0') + Math.random().toString(36).slice(2, 4), caption: '', data: data });
      }
      draw();
    };
    document.getElementById('back').onclick = () => {
      uploadOpen = false;
      CUSTOM.forEach(c => { IMG[c.id] = c.data; });
      if (net) CUSTOM.forEach(c => net.send({ t: 'img', id: c.id, data: c.data }));
      lastSig = ''; render();
    };
  }

  function shrink(file) {
    return new Promise(res => {
      const fr = new FileReader();
      fr.onload = () => {
        const im = new Image();
        im.onload = () => {
          const max = 700;
          const k = Math.min(1, max / Math.max(im.width, im.height));
          const cv = document.createElement('canvas');
          cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
          cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
          res(cv.toDataURL('image/jpeg', 0.72));
        };
        im.onerror = () => res('');
        im.src = fr.result;
      };
      fr.onerror = () => res('');
      fr.readAsDataURL(file);
    });
  }

  function revealScreen(v) {
    const w = v.winner || {};
    const host = v.you.isHost;
    app.innerHTML = `<div class="screen">
      <h2>الكارت الفايز</h2>
      <div class="win">
        ${w.kind === 'meme' ? `<img src="${srcOf(w.src)}" style="width:100%;border-radius:6px;display:block">` : `<div style="font-weight:800;font-size:17px;line-height:1.5">${esc(w.text)}</div>`}
        <div class="big" style="margin-top:8px">${esc(w.name)} +${num(1)}</div>
      </div>
      <div class="plist">${v.players.slice().sort((a, b) => b.score - a.score).map(p => `<div class="pl">${esc(p.name)}<span class="sc">${num(p.score)}</span></div>`).join('')}</div>
      <div class="spacer"></div>
      ${host ? `<div class="cta" id="next">${v.round >= v.totalRounds ? 'النتيجة' : 'الجولة الجاية'}</div>` : '<p class="hint" style="text-align:center">استنى صاحب الغرفة</p>'}
    </div>`;
    const n = document.getElementById('next'); if (n) n.onclick = () => act('next');
  }

  function finishedScreen(v) {
    const top = v.players.slice().sort((a, b) => b.score - a.score);
    app.innerHTML = `<div class="screen">
      <h1 style="font-size:38px">خلصت</h1>
      <div class="win">${esc(top[0] ? top[0].name : '')} كسبان بـ${num(top[0] ? top[0].score : 0)} نقطة</div>
      <div class="plist">${top.map(p => `<div class="pl">${esc(p.name)}<span class="sc">${num(p.score)}</span></div>`).join('')}</div>
      <div class="spacer"></div>
      ${v.you.isHost ? '<div class="cta" id="again">نلعب تاني</div>' : ''}
    </div>`;
    const a = document.getElementById('again'); if (a) a.onclick = () => act('restart');
  }

  function sig(v) { return JSON.stringify([v.phase, v.mode, v.round, v.judgeId, v.submittedCount, v.subs.length, v.quiz && [v.quiz.q, v.quiz.revealed, v.quiz.yourAnswer, v.quiz.answeredCount], v.players.map(p => [p.id, p.score, p.submitted]), v.prompt && v.prompt.id, v.winner && v.winner.id, v.you && [v.you.isJudge, v.you.submitted, (v.you.hand || []).length]]); }

  function render() {
    if (!view) return;
    const v = view;
    const s = sig(v);
    if (s === lastSig && document.querySelector('.screen')) return;
    lastSig = s;
    if (!v.you) { if (!document.getElementById('name')) joinScreen(); return; }
    if (uploadOpen) return uploadScreen();
    if (v.phase === 'lobby') return lobby(v);
    if (v.phase === 'quiz') return quizScreen(v);
    if (v.phase === 'quiz_reveal') return quizRevealScreen(v);
    if (v.phase === 'submit') return submitScreen(v);
    if (v.phase === 'judge') return judgeScreen(v);
    if (v.phase === 'reveal') return revealScreen(v);
    return finishedScreen(v);
  }

  function boot() {
    if (!roomCode) return home();
    me = JSON.parse(sessionStorage.getItem('qa_me_' + roomCode) || 'null');
    hostIntent = localStorage.getItem('qa_owner_' + roomCode) === '1';
    if (!me) return joinScreen();
    if (hostIntent) { startHost(); act('join', { name: me.name, id: me.id }); view = engine.view(me.id); render(); return; }
    startGuest();
  }

  window.addEventListener('hashchange', () => { if (location.hash.indexOf('#/r/') === 0) location.reload(); });
  boot();
})();
