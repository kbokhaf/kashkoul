/* قول أميم — محرك اللعبة. حالة على صاحب الغرفة، من غير DOM. */
(function (root) {
  const HAND = { normal: 5, reversed: 5, teams: 3 };
  const ROUNDS = { normal: 0, reversed: 0, teams: 4, quotes: 8 };

  function uid() { return Math.random().toString(36).slice(2, 9); }
  function shuffle(a) { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = r[i]; r[i] = r[j]; r[j] = t; } return r; }

  function createEngine(decks, opts) {
    opts = opts || {};
    const st = {
      code: opts.code || "QAMM",
      phase: "lobby", mode: "normal", players: [], hostId: null, judgeId: null,
      round: 0, totalRounds: 0, prompt: null, subs: [], winner: null, winnerCard: null,
      memeDeck: [], sitDeck: [], history: [], handSize: 5
    };

    function byId(id) { return st.players.filter(p => p.id === id)[0] || null; }
    function alive() { return st.players.filter(p => p.connected); }
    function needPromptKind() { return st.mode === "reversed" ? "sit" : "meme"; }
    function needHandKind() { return st.mode === "reversed" ? "meme" : "sit"; }
    function deckOf(kind) { return kind === "meme" ? st.memeDeck : st.sitDeck; }
    function draw(kind, n) {
      const d = deckOf(kind), out = [];
      for (let i = 0; i < n; i++) {
        if (!d.length) { const src = kind === "meme" ? decks.memes : decks.sits; d.push.apply(d, shuffle(src)); }
        out.push(d.pop());
      }
      return out;
    }
    function refill(p) { while (p.hand.length < st.handSize) p.hand.push(draw(needHandKind(), 1)[0]); }
    function cardText(kind, id) {
      if (kind === "sit") { const n = parseInt(String(id).slice(1), 10); return decks.sits[n - 1] || ""; }
      return "";
    }
    function cardSrc(kind, id) {
      if (kind !== "meme") return "";
      return String(id).charAt(0) === "c" ? "custom:" + id : "cards/" + id + ".svg";
    }

    const api = {
      state: st,
      join(name, o) {
        o = o || {};
        name = String(name || "").trim().slice(0, 14) || "لاعب";
        let p = o.rejoinId ? byId(o.rejoinId) : null;
        if (p) { p.connected = true; p.name = name; return { id: p.id, token: p.token }; }
        p = { id: o.id || uid(), token: uid(), name, score: 0, hand: [], team: "", connected: true, submitted: false };
        st.players.push(p);
        if (!st.hostId) st.hostId = p.id;
        return { id: p.id, token: p.token };
      },
      leave(pid) { const p = byId(pid); if (p) p.connected = false; },
      setHost(pid) { if (byId(pid)) st.hostId = pid; },

      setMode(pid, mode) {
        const p = byId(pid);
        if (!p || p.id !== st.hostId) return { error: "على صاحب الغرفة" };
        if (st.phase !== "lobby") return { error: "الوضع قبل ما نبدأ" };
        if (["normal", "reversed", "teams", "quotes"].indexOf(mode) < 0) return { error: "وضع مش معروف" };
        st.mode = mode;
        return { ok: true };
      },

      start(pid) {
        const p = byId(pid);
        if (!p || p.id !== st.hostId) return { error: "البدء على صاحب الغرفة" };
        const n = alive().length;
        if (st.mode === "quotes") {
          if (!decks.quotes || !decks.quotes.length) return { error: "مفيش أقوال متاحة" };
          if (n < 2) return { error: "محتاجين لاعبين اتنين" };
          st.players.forEach(pl => { pl.score = 0; pl.hand = []; });
          st.quizOrder = shuffle(decks.quotes.map((_, i) => i));
          st.round = 0;
          st.totalRounds = Math.min(ROUNDS.quotes, decks.quotes.length);
          st.history = [];
          api.nextQuiz();
          return { ok: true };
        }
        if (n < (st.mode === "teams" ? 4 : 3)) return { error: st.mode === "teams" ? "فريقين محتاجين ٤ لاعبين" : "محتاجين ٣ لاعبين على الأقل" };
        const baseMemes = decks.memes.map((_, i) => "m" + String(i + 1).padStart(3, "0"));
        const custom = (opts && opts.customIds) ? opts.customIds.slice() : [];
        st.memeDeck = shuffle(baseMemes.concat(custom));
        st.sitDeck = shuffle(decks.sits.map((_, i) => "s" + String(i + 1).padStart(3, "0")));
        st.handSize = HAND[st.mode];
        st.round = 0;
        st.totalRounds = ROUNDS[st.mode] || n;
        st.players.forEach((pl, i) => {
          pl.score = 0; pl.hand = []; pl.submitted = false;
          pl.team = st.mode === "teams" ? (i % 2 ? "b" : "a") : "";
        });
        st.players.forEach(pl => refill(pl));
        api.nextTurn();
        return { ok: true };
      },

      nextQuiz() {
        st.round += 1;
        if (st.round > st.totalRounds) { st.phase = "finished"; return; }
        const qi = st.quizOrder[(st.round - 1) % st.quizOrder.length];
        const item = decks.quotes[qi];
        const others = shuffle(decks.quotes.filter((x, i) => i !== qi).map(x => x.film));
        const opts = shuffle([item.film].concat(others.filter((f, i, a) => a.indexOf(f) === i).slice(0, 3)));
        st.quiz = { idx: qi, q: item.q, film: item.film, year: item.year, genre: item.genre,
                    options: opts, correct: opts.indexOf(item.film), answers: {}, revealed: false };
        st.phase = "quiz";
      },

      answer(pid, choice) {
        if (st.phase !== "quiz" || !st.quiz) return { error: "مش وقت الإجابة" };
        const p = byId(pid);
        if (!p) return { error: "ادخل الغرفة" };
        if (st.quiz.answers[pid] !== undefined) return { error: "جاوبت خلاص" };
        const c = Number(choice);
        if (!(c >= 0 && c < st.quiz.options.length)) return { error: "اختيار مش موجود" };
        st.quiz.answers[pid] = c;
        if (c === st.quiz.correct) p.score += 1;
        const waiting = alive().filter(x => st.quiz.answers[x.id] === undefined);
        if (!waiting.length) { st.quiz.revealed = true; st.phase = "quiz_reveal"; }
        return { ok: true };
      },

      forceAnswer(pid) {
        const p = byId(pid);
        if (!p || p.id !== st.hostId) return { error: "على صاحب الغرفة" };
        if (st.phase !== "quiz") return { error: "مش وقتها" };
        alive().forEach(x => { if (st.quiz.answers[x.id] === undefined) api.answer(x.id, 0); });
        st.quiz.revealed = true; st.phase = "quiz_reveal";
        return { ok: true };
      },

      nextTurn() {
        st.round += 1;
        st.subs = []; st.winner = null; st.winnerCard = null;
        const pool = alive();
        st.judgeId = pool[(st.round - 1) % pool.length].id;
        const kind = needPromptKind();
        const id = draw(kind, 1)[0];
        st.prompt = { kind, id, text: cardText(kind, id) };
        st.players.forEach(pl => { pl.submitted = false; });
        st.phase = "submit";
      },

      submit(pid, cardId) {
        const p = byId(pid);
        if (!p) return { error: "ادخل الغرفة" };
        if (st.phase !== "submit") return { error: "مش وقت الاختيار" };
        if (p.id === st.judgeId) return { error: "إنت الحكم" };
        if (st.subs.some(s => s.pid === pid)) return { error: "اخترت خلاص" };
        const i = p.hand.indexOf(cardId);
        if (i < 0) return { error: "الكارت مش في إيدك" };
        p.hand.splice(i, 1);
        const kind = needHandKind();
        st.subs.push({ pid: pid, kind: kind, id: cardId, text: cardText(kind, cardId) });
        p.submitted = true;
        refill(p);
        const waiting = alive().filter(x => x.id !== st.judgeId && !st.subs.some(s => s.pid === x.id));
        if (!waiting.length) st.phase = "judge";
        return { ok: true };
      },

      force(pid) {
        const p = byId(pid);
        if (!p || p.id !== st.hostId) return { error: "على صاحب الغرفة" };
        if (st.phase !== "submit") return { error: "مش وقتها" };
        alive().filter(x => x.id !== st.judgeId && !st.subs.some(s => s.pid === x.id)).forEach(x => {
          if (x.hand.length) api.submit(x.id, x.hand[0]);
        });
        if (st.phase === "submit") st.phase = "judge";
        return { ok: true };
      },

      pick(pid, idx) {
        const p = byId(pid);
        if (!p || p.id !== st.judgeId) return { error: "الاختيار على الحكم" };
        if (st.phase !== "judge") return { error: "لسه مفيش كروت" };
        const s = st.subs[idx];
        if (!s) return { error: "كارت مش موجود" };
        const owner = byId(s.pid);
        if (owner) owner.score += 1;
        st.winner = s.pid; st.winnerCard = s; st.phase = "reveal";
        st.history.push({ round: st.round, prompt: st.prompt, winner: s.pid, card: s });
        return { ok: true };
      },

      next(pid) {
        const p = byId(pid);
        if (!p || p.id !== st.hostId) return { error: "على صاحب الغرفة" };
        if (st.mode === "quotes") {
          if (st.phase !== "quiz_reveal") return { error: "لسه" };
          if (st.round >= st.totalRounds) { st.phase = "finished"; return { ok: true }; }
          api.nextQuiz();
          return { ok: true };
        }
        if (st.phase !== "reveal") return { error: "لسه" };
        if (st.round >= st.totalRounds) { st.phase = "finished"; return { ok: true }; }
        api.nextTurn();
        return { ok: true };
      },

      restart(pid) {
        const p = byId(pid);
        if (!p || p.id !== st.hostId) return { error: "على صاحب الغرفة" };
        st.phase = "lobby"; st.round = 0; st.subs = []; st.winner = null; st.prompt = null; st.history = [];
        st.players.forEach(pl => { pl.score = 0; pl.hand = []; pl.submitted = false; });
        return { ok: true };
      },

      view(pid) {
        const me = pid ? byId(pid) : null;
        const isJudge = !!me && me.id === st.judgeId;
        const reveal = st.phase === "reveal" || st.phase === "finished";
        const v = {
          code: st.code, phase: st.phase, mode: st.mode, round: st.round, totalRounds: st.totalRounds,
          hostId: st.hostId, judgeId: st.judgeId, handSize: st.handSize,
          prompt: st.prompt ? { kind: st.prompt.kind, id: st.prompt.id, text: st.prompt.text, src: cardSrc(st.prompt.kind, st.prompt.id) } : null,
          submittedCount: st.subs.length,
          waitingCount: alive().filter(x => x.id !== st.judgeId && !st.subs.some(s => s.pid === x.id)).length,
          subs: st.phase === "judge" ? st.subs.map(s => ({ kind: s.kind, id: s.id, text: s.text, src: cardSrc(s.kind, s.id) })) : [],
          quiz: st.quiz ? {
            q: st.quiz.q, options: st.quiz.options, revealed: st.quiz.revealed,
            film: st.quiz.revealed ? st.quiz.film : "", year: st.quiz.revealed ? st.quiz.year : "",
            correct: st.quiz.revealed ? st.quiz.correct : -1,
            yourAnswer: me && st.quiz.answers[me.id] !== undefined ? st.quiz.answers[me.id] : -1,
            answeredCount: Object.keys(st.quiz.answers).length
          } : null,
          winner: reveal && st.winnerCard ? { pid: st.winner, kind: st.winnerCard.kind, id: st.winnerCard.id, text: st.winnerCard.text, src: cardSrc(st.winnerCard.kind, st.winnerCard.id), name: (byId(st.winner) || {}).name || "" } : null,
          players: st.players.map(p => ({ id: p.id, name: p.name, score: p.score, team: p.team, connected: p.connected, submitted: p.submitted, isHost: p.id === st.hostId, isJudge: p.id === st.judgeId, answered: st.quiz ? st.quiz.answers[p.id] !== undefined : false })),
          you: me ? {
            id: me.id, name: me.name, isHost: me.id === st.hostId, isJudge: isJudge,
            team: me.team, submitted: me.submitted,
            hand: me.hand.map(id => ({ id: id, text: cardText(needHandKind(), id), src: cardSrc(needHandKind(), id) }))
          } : null
        };
        if (reveal) v.history = st.history.slice(-6);
        return v;
      }
    };
    return api;
  }

  root.QA = root.QA || {};
  root.QA.createEngine = createEngine;
  if (typeof module !== "undefined" && module.exports) module.exports = { createEngine };
})(typeof window !== "undefined" ? window : globalThis);
