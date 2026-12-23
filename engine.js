/* Kashkoul engine — ارسم وخمّن. Host-authoritative state machine, no DOM. */
(function (root) {
  const REVEAL_MS = 6000;
  const PICK_MS = 30000;
  const READY_MS = 20000;
  const STEAL_MS = 20000;
  const LENGTHS = [45, 60, 90];
  const VALUES = { "سهل": 1, "متوسط": 2, "صعب": 3 };

  function rnd(n) { return Math.floor(Math.random() * n); }
  function uid() { return Math.random().toString(36).slice(2, 10); }
  function code4() {
    const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let s = "";
    for (let i = 0; i < 4; i++) s += A[rnd(A.length)];
    return s;
  }

  function createEngine(words, opts) {
    opts = opts || {};
    const st = {
      code: opts.code || code4(),
      phase: "lobby",
      round: 0,
      totalRounds: 0,
      players: [],
      hostId: null,
      teams: false,
      actorId: null,
      word: null,
      category: null,
      icon: null,
      difficulty: null,
      value: 0,
      roundLenMs: 60000,
      endsAt: 0,
      startedAt: 0,
      strokes: [],
      guesses: [],
      result: null,
      gallery: [],
      used: [],
      sweep: false,
      stealReason: "",
      stealUsed: false,
      createdAt: Date.now()
    };

    function humans() { return st.players.filter(p => !p.bot); }
    function byId(id) { return st.players.find(p => p.id === id) || null; }
    function teamOf(id) { const p = byId(id); return p ? p.team : ""; }
    function teamScore(t) { return st.players.filter(p => p.team === t).reduce((a, p) => a + p.score, 0); }
    function actorTeam() { return st.teams ? teamOf(st.actorId) : ""; }
    function guessed(team) {
      return st.guesses.some(g => g.correct && (!team || teamOf(g.playerId) === team));
    }
    function teamAllGuessed(team) {
      const members = st.players.filter(p => teamOf(p.id) === team && p.id !== st.actorId);
      if (!members.length) return false;
      return members.every(m => st.guesses.some(g => g.correct && g.playerId === m.id));
    }
    function pickWord(diff) {
      let pool = words.filter(w => !st.used.includes(w[1]) && w[3] === diff);
      if (!pool.length) pool = words.filter(w => w[3] === diff);
      if (!pool.length) pool = words.slice();
      const w = pool[rnd(pool.length)];
      st.used.push(w[1]);
      if (st.used.length > 80) st.used.shift();
      return w;
    }
    function nextActor() {
      if (st.teams) {
        const want = st.round % 2 === 1 ? "a" : "b";
        const pool = st.players.filter(p => p.team === want);
        if (pool.length) return pool.reduce((a, p) => (p.acts || 0) < (a.acts || 0) ? p : a, pool[0]);
      }
      const pool = st.players.slice();
      return pool.reduce((a, p) => (p.acts || 0) < (a.acts || 0) ? p : a, pool[0]);
    }
    function startRound(now) {
      if (st.round >= st.totalRounds) { st.phase = "finished"; return; }
      st.round += 1;
      const a = nextActor();
      st.actorId = a ? a.id : null;
      if (a) a.acts = (a.acts || 0) + 1;
      st.strokes = [];
      st.guesses = [];
      st.result = null;
      st.word = null; st.category = null; st.icon = null; st.difficulty = null; st.value = 0;
      st.sweep = false; st.stealUsed = false; st.stealReason = "";
      st.roundLenMs = 60000;
      st.endsAt = 0;
      st.startedAt = now;
      st.phase = "pick";
    }
    function addGuess(p, text, correct) {
      st.guesses.push({ playerId: p.id, name: p.name, text, correct });
      if (st.guesses.length > 40) st.guesses.shift();
    }
    function finishRound(reason, now) {
      st.phase = "reveal";
      st.endsAt = now;
      const winners = st.guesses.filter(g => g.correct).map(g => g.name);
      const points = {};
      st.guesses.filter(g => g.correct).forEach(g => { points[g.playerId] = g.points || 0; });
      if (st.sweep) st.players.forEach(p => { points[p.id] = (points[p.id] || 0) + 1; });
      st.result = {
        word: st.word, category: st.category, icon: st.icon, difficulty: st.difficulty,
        value: st.value, winners, points, sweep: st.sweep, reason: reason || ""
      };
      if (st.word && st.strokes.length) {
        st.gallery.push({ round: st.round, word: st.word, icon: st.icon, actor: (byId(st.actorId) || {}).name || "", strokes: st.strokes.slice(0, 400) });
        if (st.gallery.length > 40) st.gallery.shift();
      }
    }
    function endRound(reason, now) {
      if (!["round", "steal", "pick", "ready"].includes(st.phase)) return;
      if (st.teams && st.phase === "round" && !st.stealUsed && !guessed(actorTeam())) {
        st.stealUsed = true;
        st.stealReason = reason || "";
        st.phase = "steal";
        st.endsAt = now + STEAL_MS;
        return;
      }
      finishRound(reason, now);
    }

    const api = {
      state: st,
      /* ---- actions ---- */
      join(name, opts2) {
        opts2 = opts2 || {};
        name = String(name || "").trim().slice(0, 16) || "لاعب";
        let p = opts2.rejoinId ? byId(opts2.rejoinId) : null;
        if (p) { p.connected = true; p.name = name; return { id: p.id, token: p.token }; }
        const idx = st.players.length;
        p = {
          id: (opts2 && opts2.id) || uid(), token: uid(), name, score: 0, acts: 0,
          team: st.teams ? (idx % 2 === 0 ? "a" : "b") : "",
          connected: true, bot: false
        };
        st.players.push(p);
        if (!st.hostId) st.hostId = p.id;
        st.totalRounds = Math.max(6, st.players.length * 2);
        return { id: p.id, token: p.token };
      },
      leave(pid) { const p = byId(pid); if (p) p.connected = false; },
      setHost(pid) { if (byId(pid)) st.hostId = pid; },
      setTeams(on, byId_) {
        const p = byId(byId_);
        if (!p || p.id !== st.hostId || st.phase !== "lobby") return { error: "الفريقين قبل الماتش بس" };
        st.teams = !!on;
        st.players.forEach((pl, i) => { pl.team = st.teams ? (i % 2 === 0 ? "a" : "b") : ""; });
        return { ok: true };
      },
      start(pid, now) {
        const p = byId(pid);
        if (!p || p.id !== st.hostId) return { error: "البدء على صاحب الغرفة" };
        if (st.players.length < 2) return { error: "محتاجين لاعبين اتنين على الأقل" };
        if (["round", "pick", "ready", "steal"].includes(st.phase)) return { error: "الجولة شغالة" };
        if (st.phase === "finished") {
          st.round = 0; st.gallery = []; st.players.forEach(pl => { pl.score = 0; pl.acts = 0; });
        }
        startRound(now || Date.now());
        return { ok: true };
      },
      setup(pid, difficulty, seconds, now) {
        const p = byId(pid);
        if (!p || p.id !== st.actorId) return { error: "الاختيار على اللي بيرسم" };
        if (st.phase !== "pick") return { error: "مفيش جولة شغالة" };
        const diff = VALUES[difficulty] ? difficulty : "سهل";
        const w = pickWord(diff);
        st.word = w[1]; st.category = w[0]; st.icon = w[2]; st.difficulty = diff; st.value = VALUES[diff];
        st.roundLenMs = LENGTHS.includes(Number(seconds)) ? Number(seconds) * 1000 : 60000;
        st.phase = "ready";
        st.startedAt = now || Date.now();
        st.endsAt = 0;
        return { ok: true };
      },
      ready(pid, now) {
        const p = byId(pid);
        if (!p || p.id !== st.actorId) return { error: "البدء على اللي بيرسم" };
        if (st.phase !== "ready") return { error: "مفيش جولة شغالة" };
        st.phase = "round";
        st.startedAt = now || Date.now();
        st.endsAt = st.startedAt + st.roundLenMs;
        return { ok: true };
      },
      stroke(pid, points, now) {
        const p = byId(pid);
        if (!p || p.id !== st.actorId) return { error: "الرسم على اللي بيرسم" };
        if (st.phase !== "round" || !Array.isArray(points) || !points.length) return { error: "مفيش خط" };
        st.strokes.push(points.slice(0, 32).map(pt => [Math.round(pt[0]), Math.round(pt[1])]));
        if (st.strokes.length > 900) st.strokes.splice(0, st.strokes.length - 900);
        return { ok: true };
      },
      clear(pid) {
        const p = byId(pid);
        if (!p || p.id !== st.actorId) return { error: "المسح على اللي بيرسم" };
        st.strokes = [];
        return { ok: true };
      },
      guess(pid, text, now) {
        const p = byId(pid);
        if (!p) return { error: "ادخل الغرفة الأول" };
        if (!["round", "steal"].includes(st.phase)) return { error: "مفيش جولة شغالة" };
        if (p.id === st.actorId) return { error: "إنت اللي بترسم" };
        if (st.teams) {
          const mine = teamOf(p.id);
          if (st.phase === "round" && mine !== actorTeam()) return { error: "دور فريق تاني" };
          if (st.phase === "steal" && mine === actorTeam()) return { error: "فرصة الفريق التاني" };
        }
        if (st.guesses.some(g => g.correct && g.playerId === p.id)) return { error: "جاوبت صح خلاص" };
        const norm = s => String(s || "").replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();
        const g = norm(text), t = norm(st.word);
        if (!g) return { error: "اكتب تخمينك" };
        const ok = g === t || (g.length > 3 && t.includes(g)) || (t.length > 3 && g.includes(t));
        if (!ok) { addGuess(p, text.slice(0, 30), false); return { correct: false }; }
        p.score += st.value;
        const actor = byId(st.actorId);
        if (actor) actor.score += 1;
        st.guesses.push({ playerId: p.id, name: p.name, text: st.word, correct: true, points: st.value });
        if (st.teams) {
          if (st.phase === "steal") {
            endRound("الفريق التاني عرف", now || Date.now());
          } else if (teamAllGuessed(actorTeam())) {
            st.sweep = true;
            st.players.forEach(pl => { pl.score += 1; });
            endRound("الكل عرف", now || Date.now());
          }
        } else if (st.players.filter(pl => pl.id !== st.actorId && !pl.bot).every(pl => st.guesses.some(x => x.correct && x.playerId === pl.id))) {
          st.sweep = true;
          st.players.forEach(pl => { pl.score += 1; });
          endRound("الكل عرف", now || Date.now());
        }
        return { correct: true, points: st.value };
      },
      skip(pid, now) {
        const p = byId(pid);
        if (!p || p.id !== st.actorId) return { error: "ده للممثل بس" };
        endRound("اللي بيرسم عدّى", now || Date.now());
        return { ok: true };
      },
      next(pid, now) {
        const p = byId(pid);
        if (!p || p.id !== st.hostId) return { error: "على صاحب الغرفة" };
        if (st.phase === "finished") return { error: "الماتش خلص" };
        if (["round", "pick", "ready", "steal"].includes(st.phase)) { endRound("صاحب الغرفة قفل الجولة", now || Date.now()); return { ok: true }; }
        if (st.phase === "reveal") {
          if (st.round >= st.totalRounds) st.phase = "finished";
          else startRound(now || Date.now());
        }
        return { ok: true };
      },
      restart(pid) {
        const p = byId(pid);
        if (!p || p.id !== st.hostId) return { error: "على صاحب الغرفة" };
        st.phase = "lobby"; st.round = 0; st.strokes = []; st.guesses = []; st.result = null;
        st.gallery = []; st.word = null; st.actorId = null; st.used = []; st.endsAt = 0;
        st.players.forEach(pl => { pl.score = 0; pl.acts = 0; });
        return { ok: true };
      },
      tick(now) {
        now = now || Date.now();
        if (st.phase === "pick" && now - st.startedAt >= PICK_MS) {
          const diffs = ["سهل", "متوسط", "صعب"];
          api.setup(st.actorId, diffs[rnd(3)], 60, now);
        }
        if (st.phase === "ready" && now - st.startedAt >= READY_MS) api.ready(st.actorId, now);
        if (st.phase === "round" && st.endsAt && now >= st.endsAt) endRound("الوقت خلص", now);
        else if (st.phase === "steal" && now >= st.endsAt) finishRound("فرصة الفريق التاني خلصت", now);
        else if (st.phase === "reveal" && now >= st.endsAt + REVEAL_MS) {
          if (st.round >= st.totalRounds) st.phase = "finished";
          else startRound(now);
        }
      },
      /* ---- per-player view ---- */
      view(pid) {
        const me = pid ? byId(pid) : null;
        const isActor = !!me && me.id === st.actorId;
        const reveal = isActor || st.phase === "reveal" || st.phase === "finished";
        const v = {
          code: st.code, phase: st.phase, round: st.round, totalRounds: st.totalRounds,
          endsAt: st.endsAt, now: Date.now(), actorId: st.actorId, hostId: st.hostId,
          teams: st.teams, teamTurn: st.teams ? actorTeam() : "",
          category: (st.phase === "round" || reveal) ? st.category : "",
          difficulty: (st.phase === "round" || reveal) ? st.difficulty : "",
          value: (st.phase === "round" || reveal) ? st.value : 0,
          roundLenMs: st.roundLenMs, lengths: LENGTHS,
          strokes: st.strokes,
          guesses: st.guesses.filter(g => !g.correct).slice(-6).map(g => ({ name: g.name, text: g.text })),
          feed: st.guesses.slice(-8),
          result: st.result,
          sweep: st.sweep,
          players: st.players.map(p => ({ id: p.id, name: p.name, score: p.score, team: p.team, connected: p.connected, acts: p.acts || 0, guessed: st.guesses.some(g => g.correct && g.playerId === p.id), isHost: p.id === st.hostId, isActor: p.id === st.actorId })),
          you: me ? { id: me.id, name: me.name, isHost: me.id === st.hostId, isActor, team: me.team, guessed: st.guesses.some(g => g.correct && g.playerId === me.id) } : null
        };
        if (reveal) { v.word = st.word; v.icon = st.icon; }
        if (isActor && (st.phase === "ready" || st.phase === "round")) { v.word = st.word; v.icon = st.icon; }
        if (st.phase === "reveal" || st.phase === "finished") v.gallery = st.gallery;
        return v;
      }
    };
    return api;
  }

  root.KSH = root.KSH || {};
  root.KSH.createEngine = createEngine;
  if (typeof module !== "undefined" && module.exports) module.exports = { createEngine };
})(typeof window !== "undefined" ? window : globalThis);
