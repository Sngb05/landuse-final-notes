(function () {
  'use strict';

  var D = window.DATA || { sessions: [], keywords: [], extraNotes: [], extraQuiz: [] };
  var EXAM = new Date('2026-12-14T14:00:00+09:00');
  var STORE = 'tiu-v1';
  var main = document.getElementById('main');
  var TYPE_NAME = { ox: 'OX', mcq: '4지선다', blank: '빈칸 채우기', match: '짝맞추기', order: '순서 배열', sort: '분류하기' };

  /* ---------- storage ---------- */
  var S = (function () {
    var base = { read: {}, ok: {}, q: {}, essay: {}, cram: {}, pw: '' };
    try {
      var saved = JSON.parse(localStorage.getItem(STORE) || '{}');
      for (var k in base) if (saved[k] == null) saved[k] = base[k];
      return saved;
    } catch (e) { return base; }
  })();
  function save() { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) { /* private mode */ } }

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(s) {
    return esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>');
  }
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function range(n) { var a = []; for (var i = 0; i < n; i++) a.push(i); return a; }

  /* ---------- data ---------- */
  var KW = {};
  var ORDER = [];
  var POOL = [];
  function validQ(q) {
    if (!q || !q.q || !TYPE_NAME[q.type]) return false;
    if (q.type === 'ox') return typeof q.a === 'boolean';
    if (q.type === 'mcq' || q.type === 'blank') return Array.isArray(q.choices) && q.choices.length >= 2 && q.a >= 0 && q.a < q.choices.length;
    if (q.type === 'match') return Array.isArray(q.pairs) && q.pairs.length >= 2;
    if (q.type === 'order') return Array.isArray(q.items) && q.items.length >= 3;
    if (q.type === 'sort') return Array.isArray(q.bins) && Array.isArray(q.items) && q.items.length >= 2;
    return false;
  }
  function index() {
    KW = {}; ORDER = []; POOL = [];
    D.keywords.forEach(function (k) { KW[k.id] = k; });
    D.sessions.forEach(function (s) {
      s.keywords.forEach(function (id) { if (KW[id]) { KW[id].session = s.id; ORDER.push(id); } });
    });
    D.keywords.forEach(function (k) {
      if (ORDER.indexOf(k.id) < 0) ORDER.push(k.id);
      (k.quiz || []).forEach(function (q, i) {
        if (validQ(q)) POOL.push(Object.assign({}, q, { id: k.id + '-' + i, k: k.id }));
      });
    });
    (D.extraQuiz || []).forEach(function (q, i) {
      if (validQ(q)) POOL.push(Object.assign({}, q, { id: 'X-' + i, k: '', src: 'note' }));
    });
  }
  function noteCount(k) { return (k.myNotes || []).length; }
  function kwLabel(id) { return id.charAt(0) === 'K' ? id.slice(1) : id; }

  /* ---------- 14강 잠금 ---------- */
  var miceOpen = false;
  function b64(s) { var bin = atob(s), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  function decryptMice(pw) {
    var E = window.MICE_ENC;
    if (!E || !window.crypto || !crypto.subtle) return Promise.reject(new Error('unsupported'));
    return crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']).then(function (km) {
      return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(E.salt), iterations: E.iter, hash: 'SHA-256' }, km, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    }).then(function (key) {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(E.iv) }, key, b64(E.ct));
    }).then(function (pt) {
      return JSON.parse(new TextDecoder().decode(pt));
    });
  }
  function mergeMice(m) {
    if (miceOpen) return;
    miceOpen = true;
    (m.keywords || []).forEach(function (k) { D.keywords.push(k); });
    D.sessions = D.sessions.filter(function (s) { return s.id !== 'mice'; });
    D.sessions.push({ id: 'mice', name: m.sessionName || '14강 MICE 개발계획', line: m.sessionLine || '', keywords: (m.keywords || []).map(function (k) { return k.id; }) });
    index();
  }

  /* ---------- status ---------- */
  function hoursLeft() { return Math.max(0, Math.ceil((EXAM - new Date()) / 36e5)); }
  function qStat(id) { return S.q[id] || { r: 0, w: 0, last: '' }; }
  function kwQuiz(id) {
    var qs = POOL.filter(function (q) { return q.k === id; });
    var done = qs.filter(function (q) { return qStat(q.id).last === 'r'; }).length;
    return { total: qs.length, done: done };
  }
  function nextKeyword() {
    for (var i = 0; i < ORDER.length; i++) if (!S.ok[ORDER[i]]) return ORDER[i];
    return ORDER[0];
  }

  /* ---------- views ---------- */
  function vHome() {
    var okN = ORDER.filter(function (id) { return S.ok[id]; }).length;
    var h = hoursLeft();
    var count = h > 0
      ? '<p class="count">' + h + '시간<small>12월 14일 월요일 오후 2시 시험까지</small></p>'
      : '<p class="count">시험 시간<small>아는 만큼 차분히 쓰면 됩니다</small></p>';
    var tiles = ORDER.map(function (id) {
      var k = KW[id];
      var cls = 'tile' + (S.ok[id] ? ' tile--ok' : S.read[id] ? ' tile--read' : '') + (noteCount(k) ? ' tile--note' : '');
      var state = S.ok[id] ? '이해함' : S.read[id] ? '읽음' : '아직';
      return '<a class="' + cls + '" href="#/k/' + id + '" aria-label="' + esc(k.title) + ', ' + state + (noteCount(k) ? ', 내 필기 있음' : '') + '">' +
        '<span class="tile__no">' + esc(kwLabel(id)) + '</span><span class="tile__name">' + esc(k.short || k.title) + '</span></a>';
    }).join('');
    if (window.MICE_ENC && !miceOpen) {
      tiles += '<a class="tile" href="#/lock" aria-label="14강 MICE, 잠김"><span class="tile__no">14강</span><span class="tile__name">암호로 열기</span></a>';
    }
    var sessions = D.sessions.map(function (s, i) {
      var rows = s.keywords.filter(function (id) { return KW[id]; }).map(function (id) {
        var k = KW[id], st = kwQuiz(id), tags = '';
        if (noteCount(k)) tags += '<span class="chip chip--mark">내 필기 ' + noteCount(k) + '</span>';
        if (S.ok[id]) tags += '<span class="chip chip--spot">이해함</span>';
        else if (st.total) tags += '<span class="chip">퀴즈 ' + st.done + '/' + st.total + '</span>';
        return '<a class="row" href="#/k/' + id + '"><span class="row__no">' + esc(kwLabel(id)) + '</span>' +
          '<span class="row__name">' + esc(k.title) + '<small>' + esc(k.core || '') + '</small></span>' +
          '<span class="row__tags">' + tags + '</span></a>';
      }).join('');
      return '<section class="panel" aria-labelledby="s' + i + '"><div class="panel__head"><h2 id="s' + i + '">' + esc(s.name) + '</h2>' +
        '<button class="link" data-act="start" data-mode="session" data-arg="' + esc(s.id) + '">이 묶음 퀴즈</button>' +
        (s.line ? '<p class="small">' + esc(s.line) + '</p>' : '') + '</div>' + rows + '</section>';
    }).join('');
    return '<div class="stack-lg"><section class="hero"><div class="hero__copy stack">' +
      '<h1>키워드를 이해로 끝내기</h1>' + count +
      '<p>교수님 키워드 ' + ORDER.length + '개 중 <strong>' + okN + '개</strong>를 이해했다고 찍었습니다. 내 필기가 있는 칸부터 보세요.</p>' +
      '<div class="actions"><a class="btn" href="#/k/' + nextKeyword() + '">이어서 공부하기</a>' +
      '<button class="btn btn--quiet" data-act="start" data-mode="mixed">10문제 풀기</button></div>' +
      '<div class="screen" aria-hidden="true"></div></div>' +
      '<div><div class="board">' + tiles + '</div>' +
      '<div class="legend"><span><i class="l-note"></i>내 필기 있음</span><span><i class="l-read"></i>읽음</span><span><i class="l-ok"></i>이해함</span></div></div></section>' +
      sessions +
      '<p class="foot">진행 상황은 이 기기의 브라우저에만 저장됩니다. 폰과 PC의 기록은 서로 따로입니다.</p></div>';
  }

  function vNote(id) {
    var k = KW[id];
    if (!k) return vMissing();
    if (!S.read[id]) { S.read[id] = 1; save(); }
    var i = ORDER.indexOf(id), prev = ORDER[i - 1], next = ORDER[i + 1];
    var st = kwQuiz(id);
    var sec = [];
    sec.push('<div class="crumb"><a class="link" href="#/">키워드 판</a>' +
      (k.lecture ? '<span class="chip">' + esc(k.lecture) + '</span>' : '') +
      (noteCount(k) ? '<span class="chip chip--mark">내 필기 ' + noteCount(k) + '</span>' : '') + '</div>' +
      '<h1>' + esc(k.title) + '</h1>' +
      '<p class="core"><span>한 문장으로</span>' + fmt(k.core) + '</p>');
    if (noteCount(k)) {
      sec.push('<section><h2>내 필기</h2>' + k.myNotes.map(function (n) {
        return '<div class="mine"><q>' + fmt(n.text) + '</q><p>' + fmt(n.meaning) + ' <span class="muted small">' + esc(n.page || '') + '</span></p></div>';
      }).join('') + '</section>');
    }
    if (k.why) sec.push('<section><h2>왜 있는 개념인가</h2><p>' + fmt(k.why) + '</p></section>');
    if (k.analogy) sec.push('<section><h2>쉽게 말하면</h2><p>' + fmt(k.analogy) + '</p></section>');
    if ((k.explain || []).length || k.table) {
      var ex = (k.explain || []).map(function (b) {
        return '<h3>' + esc(b.h) + '</h3><p>' + fmt(b.body) + '</p>' +
          (b.list && b.list.length ? '<ul>' + b.list.map(function (x) { return '<li>' + fmt(x) + '</li>'; }).join('') + '</ul>' : '');
      }).join('');
      var tb = '';
      if (k.table && k.table.rows && k.table.rows.length) {
        tb = '<div class="tablewrap"><table>' + (k.table.caption ? '<caption>' + esc(k.table.caption) + '</caption>' : '') +
          '<thead><tr>' + (k.table.head || []).map(function (h) { return '<th scope="col">' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          k.table.rows.map(function (r) { return '<tr>' + r.map(function (c, ci) { return ci === 0 ? '<th scope="row">' + fmt(c) + '</th>' : '<td>' + fmt(c) + '</td>'; }).join('') + '</tr>'; }).join('') +
          '</tbody></table></div>';
      }
      sec.push('<section class="stack"><h2>풀어서 이해하기</h2>' + ex + tb + '</section>');
    }
    if ((k.confusions || []).length) {
      sec.push('<section><h2>헷갈리기 쉬운 점</h2><ul>' + k.confusions.map(function (c) { return '<li>' + fmt(c) + '</li>'; }).join('') + '</ul></section>');
    }
    if ((k.mustNumbers || []).length || k.trend) {
      sec.push('<section><h2>숫자는 이것만</h2>' +
        ((k.mustNumbers || []).length ? '<dl>' + k.mustNumbers.map(function (m) { return '<div class="fig"><dt>' + fmt(m.label) + '</dt><dd>' + fmt(m.value) + '</dd></div>'; }).join('') + '</dl>' : '') +
        (k.trend ? '<p class="small" style="margin-top:var(--space-sm)"><strong>흐름만 알면 되는 것</strong> ' + fmt(k.trend) + '</p>' : '') + '</section>');
    }
    if (k.essay && k.essay.q) {
      sec.push('<section class="stack"><h2>서술형으로 나오면</h2><p><strong>' + fmt(k.essay.q) + '</strong></p>' +
        '<div class="actions"><a class="btn btn--quiet" href="#/essay/' + id + '">직접 써 보기</a></div></section>');
    }
    if (k.supplement) sec.push('<section><h2>알고 볼 점</h2><p class="small">' + fmt(k.supplement) + '</p></section>');
    sec.push('<nav class="pager" aria-label="앞뒤 키워드">' +
      (prev ? '<a class="link" href="#/k/' + prev + '">이전: ' + esc(KW[prev].short || KW[prev].title) + '</a>' : '<span></span>') +
      (next ? '<a class="link" href="#/k/' + next + '">다음: ' + esc(KW[next].short || KW[next].title) + '</a>' : '<span></span>') + '</nav>');
    var side = '<aside class="note__side"><div class="well">' +
      (st.total ? '<button class="btn" data-act="start" data-mode="keyword" data-arg="' + id + '">이 키워드 퀴즈 ' + st.total + '문제</button>' +
        '<p class="small">맞힌 문제 ' + st.done + ' / ' + st.total + '</p>' : '') +
      '<button class="btn ' + (S.ok[id] ? 'btn--on' : 'btn--quiet') + '" data-act="ok" data-arg="' + id + '" aria-pressed="' + (S.ok[id] ? 'true' : 'false') + '">' + (S.ok[id] ? '이해함으로 찍었어요' : '이해했어요') + '</button>' +
      '<p class="small">남에게 설명할 수 있으면 찍으세요. 키워드 판의 칸이 주홍색으로 바뀝니다.</p></div></aside>';
    return '<article class="note"><div class="note__body">' + sec.join('') + '</div>' + side + '</article>';
  }

  function allNotes() {
    var list = [];
    ORDER.forEach(function (id) {
      (KW[id].myNotes || []).forEach(function (n) { list.push({ n: n, k: id }); });
    });
    (D.extraNotes || []).forEach(function (n) { list.push({ n: n, k: KW[n.related] ? n.related : '' }); });
    return list;
  }
  function vNotes() {
    var list = allNotes();
    if (!list.length) return '<h1>내 필기</h1><p>모아 둔 필기가 없습니다.</p>';
    return '<div class="stack-lg"><div class="stack"><h1>내 필기 모아 보기</h1>' +
      '<p>수업 중 슬라이드에 직접 적은 ' + list.length + '곳입니다. 교수님이 말로 강조한 내용일 가능성이 높으니 먼저 보세요.</p>' +
      '<div class="actions"><button class="btn" data-act="start" data-mode="note">필기에서 나온 문제 풀기</button></div></div>' +
      '<div class="panel" style="padding-top:var(--space-md)">' + list.map(function (x) {
        return '<div class="mine"><q>' + fmt(x.n.text) + '</q><p>' + fmt(x.n.meaning || '') +
          ' <span class="muted small">' + esc(x.n.page || '') + '</span></p>' +
          (x.k ? '<p><a class="link small" href="#/k/' + x.k + '">' + esc(KW[x.k].title) + ' 노트</a></p>' : (x.n.context ? '<p class="small muted">' + fmt(x.n.context) + '</p>' : '')) + '</div>';
      }).join('') + '</div></div>';
  }

  /* ---------- quiz ---------- */
  var R = null;
  function weight(q) {
    var s = qStat(q.id), w = s.last === 'w' ? 4 : s.last === '' ? 3 : 1;
    if (q.src === 'note') w *= 1.6;
    return w;
  }
  function pickWeighted(list, n) {
    var bag = list.map(function (q) { return { q: q, key: Math.pow(Math.random(), 1 / weight(q)) }; });
    bag.sort(function (a, b) { return b.key - a.key; });
    return bag.slice(0, n).map(function (x) { return x.q; });
  }
  function spread(list) {
    var out = [], rest = list.slice();
    while (rest.length) {
      var last = out.length ? out[out.length - 1].type : '';
      var i = 0;
      for (var j = 0; j < rest.length; j++) if (rest[j].type !== last) { i = j; break; }
      out.push(rest.splice(i, 1)[0]);
    }
    return out;
  }
  function buildList(mode, arg) {
    if (mode === 'keyword') return shuffle(POOL.filter(function (q) { return q.k === arg; }));
    if (mode === 'session') {
      var s = D.sessions.filter(function (x) { return x.id === arg; })[0];
      return s ? pickWeighted(POOL.filter(function (q) { return s.keywords.indexOf(q.k) >= 0; }), 12) : [];
    }
    if (mode === 'wrong') return shuffle(POOL.filter(function (q) { return qStat(q.id).last === 'w'; })).slice(0, 15);
    if (mode === 'note') return pickWeighted(POOL.filter(function (q) { return q.src === 'note'; }), 12);
    if (mode === 'type') return pickWeighted(POOL.filter(function (q) { return q.type === arg; }), 10);
    if (mode === 'retry') return shuffle(arg || []);
    return pickWeighted(POOL, 10);
  }
  function startQuiz(mode, arg) {
    var list = spread(buildList(mode, arg));
    if (!list.length) { R = null; go('#/quiz'); return; }
    R = { list: list, i: 0, right: 0, streak: 0, missed: [], mode: mode, arg: arg, cur: null };
    prep();
    if (location.hash === '#/quiz/run') render(); else go('#/quiz/run');
  }
  function prep() {
    var q = R.list[R.i], c = { done: false, ok: false };
    if (q.type === 'mcq' || q.type === 'blank') c.order = shuffle(range(q.choices.length));
    if (q.type === 'match') { c.right = shuffle(range(q.pairs.length)); c.sel = null; c.map = {}; }
    if (q.type === 'order') {
      c.show = shuffle(range(q.items.length));
      if (c.show.every(function (v, i) { return v === i; })) c.show.reverse();
      c.seq = [];
    }
    if (q.type === 'sort') { c.show = shuffle(range(q.items.length)); c.put = {}; }
    R.cur = c;
  }
  function finish(ok) {
    var q = R.list[R.i], s = qStat(q.id);
    R.cur.done = true; R.cur.ok = ok;
    if (ok) { s.r++; s.last = 'r'; R.right++; R.streak++; } else { s.w++; s.last = 'w'; R.streak = 0; R.missed.push(q); }
    S.q[q.id] = s; save();
    render();
    var fb = document.getElementById('fb');
    if (fb) fb.focus();
  }

  function qBody(q, c) {
    var h = '';
    if (q.type === 'ox') {
      h = '<div class="opts opts--2">' + [true, false].map(function (v) {
        var cls = 'opt opt--big';
        if (c.done) cls += q.a === v ? ' is-right' : (c.pick === v ? ' is-wrong' : '');
        return '<button class="' + cls + '" data-act="ox" data-v="' + (v ? 1 : 0) + '"' + (c.done ? ' disabled' : '') + '>' + (v ? 'O' : 'X') + '<small>' + (v ? '맞다' : '틀리다') + '</small></button>';
      }).join('') + '</div>';
    } else if (q.type === 'mcq' || q.type === 'blank') {
      h = '<div class="opts">' + c.order.map(function (ci, n) {
        var cls = 'opt';
        if (c.done) cls += ci === q.a ? ' is-right' : (c.pick === ci ? ' is-wrong' : '');
        return '<button class="' + cls + '" data-act="pick" data-v="' + ci + '"' + (c.done ? ' disabled' : '') + '><span class="opt__n">' + (n + 1) + '</span><span>' + fmt(q.choices[ci]) + '</span></button>';
      }).join('') + '</div>';
    } else if (q.type === 'match') {
      var used = {};
      Object.keys(c.map).forEach(function (l) { used[c.map[l]] = +l; });
      var left = q.pairs.map(function (p, li) {
        var cls = 'opt', fix = '';
        if (c.done) { cls += c.map[li] === li ? ' is-right' : ' is-wrong'; if (c.map[li] !== li) fix = '<span class="opt__fix">정답: ' + fmt(p[1]) + '</span>'; }
        return '<button class="' + cls + '" data-act="ml" data-v="' + li + '" aria-pressed="' + (c.sel === li && !c.done ? 'true' : 'false') + '"' + (c.done ? ' disabled' : '') + '>' +
          '<span class="opt__n">' + (c.map[li] != null ? li + 1 : '') + '</span><span>' + fmt(p[0]) + fix + '</span></button>';
      }).join('');
      var right = c.right.map(function (ri) {
        return '<button class="opt" data-act="mr" data-v="' + ri + '"' + (c.done ? ' disabled' : '') + '><span class="opt__n">' + (used[ri] != null ? used[ri] + 1 : '') + '</span><span>' + fmt(q.pairs[ri][1]) + '</span></button>';
      }).join('');
      h = '<p class="quiz__hint">왼쪽을 누른 다음 짝이 되는 오른쪽을 누르세요. 같은 번호끼리 짝입니다.</p><div class="cols"><div class="opts">' + left + '</div><div class="opts">' + right + '</div></div>' +
        (c.done ? '' : '<div class="actions" style="margin-top:var(--space-lg)"><button class="btn" data-act="check"' + (Object.keys(c.map).length === q.pairs.length ? '' : ' disabled') + '>확인</button></div>');
    } else if (q.type === 'order') {
      h = '<p class="quiz__hint">순서대로 하나씩 누르세요. 다시 누르면 빠집니다.</p><div class="opts">' + c.show.map(function (ii) {
        var pos = c.seq.indexOf(ii), cls = 'opt';
        if (c.done) cls += pos === ii ? ' is-right' : ' is-wrong';
        return '<button class="' + cls + '" data-act="ord" data-v="' + ii + '" aria-pressed="' + (pos >= 0 && !c.done ? 'true' : 'false') + '"' + (c.done ? ' disabled' : '') + '><span class="opt__n">' + (pos >= 0 ? pos + 1 : '') + '</span><span>' + fmt(q.items[ii]) + '</span></button>';
      }).join('') + '</div>' +
        (c.done ? (c.ok ? '' : '<p class="quiz__hint"><strong>정답 순서</strong> ' + q.items.map(fmt).join(' 다음 ') + '</p>')
          : '<div class="actions" style="margin-top:var(--space-lg)"><button class="btn" data-act="check"' + (c.seq.length === q.items.length ? '' : ' disabled') + '>확인</button></div>');
    } else if (q.type === 'sort') {
      h = '<div style="margin-top:var(--space-lg)">' + c.show.map(function (ii) {
        var it = q.items[ii], cls = 'sortrow';
        if (c.done) cls += c.put[ii] === it[1] ? ' is-right' : ' is-wrong';
        return '<div class="' + cls + '"><p class="sortrow__t">' + fmt(it[0]) + '</p><div class="seg">' + q.bins.map(function (b, bi) {
          var bc = 'opt';
          if (c.done && bi === it[1]) bc += ' is-right';
          else if (c.done && c.put[ii] === bi) bc += ' is-wrong';
          return '<button class="' + bc + '" data-act="bin" data-v="' + ii + ':' + bi + '" aria-pressed="' + (c.put[ii] === bi && !c.done ? 'true' : 'false') + '"' + (c.done ? ' disabled' : '') + '>' + fmt(b) + '</button>';
        }).join('') + '</div></div>';
      }).join('') + '</div>' +
        (c.done ? '' : '<div class="actions" style="margin-top:var(--space-lg)"><button class="btn" data-act="check"' + (Object.keys(c.put).length === q.items.length ? '' : ' disabled') + '>확인</button></div>');
    }
    return h;
  }

  function vRun() {
    if (!R) return vQuiz();
    if (R.i >= R.list.length) return vResult();
    var q = R.list[R.i], c = R.cur, n = R.list.length;
    var text = q.type === 'blank' ? fmt(q.q).replace(/_{2,}/, '<span class="blank">' + (c.done ? fmt(q.choices[q.a]) : '&nbsp;') + '</span>') : fmt(q.q);
    var fb = '';
    if (c.done) {
      fb = '<div id="fb" class="fb ' + (c.ok ? 'fb--right' : 'fb--wrong') + '" tabindex="-1" role="status"><h3>' + (c.ok ? (R.streak >= 3 ? R.streak + '문제 연속 정답' : '맞았습니다') : '다시 볼 문제') + '</h3>' +
        '<p>' + fmt(q.why || '') + '</p><div class="actions"><button class="btn" data-act="next">' + (R.i + 1 < n ? '다음 문제' : '결과 보기') + '</button>' +
        (q.k && KW[q.k] ? '<a class="link" href="#/k/' + q.k + '">' + esc(KW[q.k].short || KW[q.k].title) + ' 노트</a>' : '') + '</div></div>';
    }
    return '<div class="quiz"><div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + n + '" aria-valuenow="' + R.i + '" aria-label="진행"><i style="transform:scaleX(' + ((R.i + (c.done ? 1 : 0)) / n) + ')"></i></div>' +
      '<div class="quiz__meta"><span>' + (R.i + 1) + ' / ' + n + '</span><span class="actions"><span class="chip">' + TYPE_NAME[q.type] + '</span>' + (q.src === 'note' ? '<span class="chip chip--mark">내 필기</span>' : '') + '</span></div>' +
      '<h1 class="quiz__q">' + text + '</h1>' + qBody(q, c) + fb + '</div>';
  }

  function vResult() {
    var n = R.list.length, missedK = {};
    R.missed.forEach(function (q) { if (q.k) missedK[q.k] = (missedK[q.k] || 0) + 1; });
    var rows = Object.keys(missedK).map(function (id) {
      return '<a class="row" href="#/k/' + id + '"><span class="row__no">' + esc(kwLabel(id)) + '</span><span class="row__name">' + esc(KW[id].title) + '</span><span class="row__tags"><span class="chip">' + missedK[id] + '문제</span></span></a>';
    }).join('');
    return '<div class="quiz stack-lg"><div class="stack"><h1>' + (R.right === n ? '전부 맞았습니다' : '끝까지 풀었습니다') + '</h1>' +
      '<p class="score">' + R.right + '<span class="muted" style="font-size:0.4em"> / ' + n + '</span></p>' +
      '<div class="actions">' + (R.missed.length ? '<button class="btn" data-act="retry">틀린 ' + R.missed.length + '문제 다시</button>' : '') +
      '<button class="btn ' + (R.missed.length ? 'btn--quiet' : '') + '" data-act="start" data-mode="mixed">새로 10문제</button><a class="link" href="#/">키워드 판</a></div></div>' +
      (rows ? '<section class="panel"><div class="panel__head"><h2>노트를 다시 볼 키워드</h2></div>' + rows + '</section>' : '') + '</div>';
  }

  function vQuiz() {
    var wrongN = POOL.filter(function (q) { return qStat(q.id).last === 'w'; }).length;
    var noteN = POOL.filter(function (q) { return q.src === 'note'; }).length;
    var seen = POOL.filter(function (q) { return qStat(q.id).last !== ''; }).length;
    function mode(m, arg, title, desc, off) {
      return '<button class="mode" data-act="start" data-mode="' + m + '"' + (arg ? ' data-arg="' + esc(arg) + '"' : '') + (off ? ' disabled' : '') + '><b>' + title + '</b><span>' + desc + '</span></button>';
    }
    if (!POOL.length) return '<h1>퀴즈</h1><p>아직 문제가 없습니다.</p>';
    var types = Object.keys(TYPE_NAME).filter(function (t) { return POOL.some(function (q) { return q.type === t; }); });
    return '<div class="stack-lg"><div class="stack"><h1>퀴즈</h1><p>전체 ' + POOL.length + '문제 중 ' + seen + '문제를 풀어 봤습니다. 틀린 문제와 안 푼 문제가 먼저 나옵니다.</p></div>' +
      '<div class="modes">' +
      mode('mixed', '', '섞어서 10문제', '모든 키워드에서 여러 형식으로') +
      mode('note', '', '내 필기에서 12문제', '필기한 내용에서 나온 ' + noteN + '문제 중', !noteN) +
      mode('wrong', '', '틀린 문제만', wrongN ? '지금 ' + wrongN + '문제가 남아 있습니다' : '아직 틀린 문제가 없습니다', !wrongN) +
      '</div>' +
      '<section><h2>묶음별로</h2><div class="modes" style="margin-top:var(--space-sm)">' + D.sessions.map(function (s) {
        var cnt = POOL.filter(function (q) { return s.keywords.indexOf(q.k) >= 0; }).length;
        return mode('session', s.id, esc(s.name), cnt + '문제 중 12문제', !cnt);
      }).join('') + '</div></section>' +
      '<section><h2>형식을 골라서</h2><div class="modes" style="margin-top:var(--space-sm)">' + types.map(function (t) {
        return mode('type', t, TYPE_NAME[t], POOL.filter(function (q) { return q.type === t; }).length + '문제 중 10문제');
      }).join('') + '</div></section></div>';
  }

  /* ---------- essay ---------- */
  function essayIds() { return ORDER.filter(function (id) { return KW[id].essay && KW[id].essay.q; }); }
  function vEssayList() {
    var ids = essayIds();
    if (!ids.length) return '<h1>서술형 연습</h1><p>아직 문제가 없습니다.</p>';
    var rows = ids.map(function (id) {
      var e = S.essay[id] || {}, k = KW[id], tag = '';
      var checked = (e.checks || []).filter(Boolean).length;
      if (e.checks && e.checks.length) tag = '<span class="chip chip--spot">자가채점 ' + checked + '/' + k.essay.points.length + '</span>';
      else if (e.text) tag = '<span class="chip">작성함</span>';
      return '<a class="row" href="#/essay/' + id + '"><span class="row__no">' + esc(kwLabel(id)) + '</span><span class="row__name">' + esc(k.essay.q) + '</span><span class="row__tags">' + tag + '</span></a>';
    }).join('');
    var todo = ids.filter(function (id) { return !(S.essay[id] && S.essay[id].text); });
    var pick = (todo.length ? todo : ids)[Math.floor(Math.random() * (todo.length ? todo.length : ids.length))];
    return '<div class="stack-lg"><div class="stack"><h1>서술형 연습</h1>' +
      '<p>개념을 이해했는지 보는 문제입니다. 숫자를 늘어놓기보다 무엇이고, 왜 필요하고, 무엇과 다른지를 쓰면 됩니다.</p>' +
      '<div class="actions"><a class="btn" href="#/essay/' + pick + '">아무 문제나 하나</a></div></div>' +
      '<div class="panel">' + rows + '</div></div>';
  }
  function vEssay(id) {
    var k = KW[id];
    if (!k || !k.essay) return vMissing();
    var e = S.essay[id] || { text: '', checks: null, model: false };
    var ids = essayIds(), i = ids.indexOf(id), next = ids[(i + 1) % ids.length];
    var points = '';
    if (e.checks) {
      points = '<fieldset class="stack" style="border:0;padding:0;margin:0"><legend><strong>내 답에 들어 있는 것에 표시하세요</strong></legend><div>' +
        k.essay.points.map(function (p, pi) {
          return '<label class="check"><input type="checkbox" data-act="pt" data-v="' + pi + '"' + (e.checks[pi] ? ' checked' : '') + '><span>' + fmt(p) + '</span></label>';
        }).join('') + '</div></fieldset>';
    }
    var model = e.model ? '<div class="well"><p><strong>모범답안</strong></p><p style="margin-top:var(--space-xs)">' + fmt(k.essay.model) + '</p></div>' : '';
    return '<div class="quiz stack-lg"><div class="stack"><div class="crumb"><a class="link" href="#/essay">서술형 목록</a><a class="link" href="#/k/' + id + '">' + esc(k.short || k.title) + ' 노트</a></div>' +
      '<h1 class="quiz__q">' + fmt(k.essay.q) + '</h1>' +
      '<div><label for="ans">내 답</label><textarea id="ans" data-id="' + id + '" placeholder="노트를 보지 않고, 친구에게 설명하듯 써 보세요.">' + esc(e.text || '') + '</textarea>' +
      '<p class="small muted">입력하는 대로 이 기기에 저장됩니다.</p></div>' +
      '<div class="actions">' + (e.checks ? '' : '<button class="btn" data-act="grade" data-arg="' + id + '">채점 포인트로 확인</button>') +
      (e.model ? '' : '<button class="btn btn--quiet" data-act="model" data-arg="' + id + '">모범답안 보기</button>') + '</div></div>' +
      points + model +
      '<nav class="pager" aria-label="다른 문제"><span></span><a class="link" href="#/essay/' + next + '">다음 문제</a></nav></div>';
  }

  /* ---------- cram ---------- */
  var C = null;
  function cramCards() {
    var cards = [];
    ORDER.forEach(function (id) {
      (KW[id].mustNumbers || []).forEach(function (m, i) { cards.push({ id: id + '#' + i, k: id, label: m.label, value: m.value }); });
    });
    return cards;
  }
  function cramDeck() {
    var cards = cramCards();
    var todo = cards.filter(function (c) { return S.cram[c.id] !== 'k'; });
    return { all: cards, deck: shuffle(todo) };
  }
  function vCram() {
    if (!C) { C = cramDeck(); C.i = 0; C.open = false; }
    var total = C.all.length, known = C.all.filter(function (c) { return S.cram[c.id] === 'k'; }).length;
    if (!total) return '<h1>암기 카드</h1><p>아직 카드가 없습니다.</p>';
    var head = '<div class="stack"><h1>암기 카드</h1><p>이해만으로는 못 쓰는 숫자 ' + total + '개입니다. ' + known + '개를 안다고 표시했습니다.</p>' +
      '<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + total + '" aria-valuenow="' + known + '" aria-label="아는 카드"><i style="transform:scaleX(' + (known / total) + ')"></i></div></div>';
    if (C.i >= C.deck.length) {
      return '<div class="quiz stack-lg">' + head + '<div class="card"><p class="card__q">' + (known === total ? '모든 카드를 안다고 표시했습니다' : '한 바퀴 돌았습니다') + '</p></div>' +
        '<div class="actions">' + (known < total ? '<button class="btn" data-act="cram-again">남은 카드 다시</button>' : '') + '<button class="btn btn--quiet" data-act="cram-reset">처음부터 전부</button></div></div>';
    }
    var c = C.deck[C.i];
    return '<div class="quiz stack-lg">' + head +
      '<div class="card" aria-live="polite"><p class="small muted">' + esc(KW[c.k].short || KW[c.k].title) + '</p><p class="card__q">' + fmt(c.label) + '</p>' +
      (C.open ? '<p class="card__a' + (String(c.value).length > 22 ? ' card__a--long' : '') + '">' + fmt(c.value) + '</p>' : '') + '</div>' +
      '<div class="actions">' + (C.open
        ? '<button class="btn" data-act="cram-k">알아요</button><button class="btn btn--quiet" data-act="cram-a">다시 볼래요</button><a class="link" href="#/k/' + c.k + '">노트</a>'
        : '<button class="btn" data-act="cram-open">답 보기</button>') + '</div></div>';
  }

  /* ---------- lock ---------- */
  function vLock(msg) {
    if (miceOpen) return '<h1>14강이 열렸습니다</h1><p><a class="link" href="#/">키워드 판으로</a></p>';
    return '<div class="quiz stack-lg"><div class="stack"><h1>14강 MICE 개발계획</h1>' +
      '<p>이 부분은 외부에 공유하면 안 되는 내용이라 암호로 잠가 두었습니다. 암호는 Mac의 토지이용계획 폴더에 있는 <strong>14강_암호.txt</strong>에 적혀 있습니다.</p></div>' +
      '<form class="stack" data-form="lock"><div><label for="pw">암호</label><input id="pw" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" required' + (msg ? ' aria-invalid="true" aria-describedby="pwerr"' : '') + '></div>' +
      (msg ? '<p id="pwerr" class="err" role="alert">' + esc(msg) + '</p>' : '') +
      '<label class="check" style="border:0"><input type="checkbox" id="keep" checked><span>이 기기에서는 다음부터 자동으로 열기</span></label>' +
      '<div class="actions"><button class="btn" type="submit">열기</button></div></form></div>';
  }
  function vMissing() { return '<div class="stack"><h1>찾는 화면이 없습니다</h1><p><a class="link" href="#/">키워드 판으로 돌아가기</a></p></div>'; }

  /* ---------- router ---------- */
  function go(h) { if (location.hash === h) render(); else location.hash = h; }
  function route() {
    var p = (location.hash || '#/').replace(/^#\/?/, '').split('/');
    return { name: p[0] || 'home', arg: p[1] ? decodeURIComponent(p[1]) : '' };
  }
  var lastRoute = '';
  function render() {
    var r = route(), html, nav = r.name;
    if (r.name === 'home') html = vHome();
    else if (r.name === 'k') { html = vNote(r.arg); nav = 'home'; }
    else if (r.name === 'notes') html = vNotes();
    else if (r.name === 'quiz') html = r.arg === 'run' ? vRun() : vQuiz();
    else if (r.name === 'essay') html = r.arg ? vEssay(r.arg) : vEssayList();
    else if (r.name === 'cram') html = vCram();
    else if (r.name === 'lock') { html = vLock(); nav = 'home'; }
    else html = vMissing();
    main.innerHTML = html;
    Array.prototype.forEach.call(document.querySelectorAll('[data-nav]'), function (a) {
      if (a.getAttribute('data-nav') === nav) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    var key = r.name + '/' + r.arg;
    if (key !== lastRoute) {
      lastRoute = key;
      window.scrollTo(0, 0);
      var h1 = main.querySelector('h1');
      document.title = (h1 ? h1.textContent + ' | ' : '') + '토지이용계획 기말 노트';
    }
  }

  /* ---------- events ---------- */
  main.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act]');
    if (!el || el.disabled || el.tagName === 'INPUT') return;
    var act = el.getAttribute('data-act'), v = el.getAttribute('data-v'), arg = el.getAttribute('data-arg');
    var q = R && R.list[R.i], c = R && R.cur;
    if (act === 'start') { startQuiz(el.getAttribute('data-mode'), arg); return; }
    if (act === 'retry') { startQuiz('retry', R.missed); return; }
    if (act === 'ok') { if (S.ok[arg]) delete S.ok[arg]; else S.ok[arg] = 1; save(); render(); return; }
    if (act === 'grade') { var e1 = S.essay[arg] || (S.essay[arg] = { text: '' }); e1.checks = KW[arg].essay.points.map(function () { return false; }); save(); render(); return; }
    if (act === 'model') { var e2 = S.essay[arg] || (S.essay[arg] = { text: '' }); e2.model = true; save(); render(); return; }
    if (act === 'cram-open') { C.open = true; render(); return; }
    if (act === 'cram-k' || act === 'cram-a') { S.cram[C.deck[C.i].id] = act === 'cram-k' ? 'k' : 'a'; save(); C.i++; C.open = false; render(); return; }
    if (act === 'cram-again') { C = null; render(); return; }
    if (act === 'cram-reset') { S.cram = {}; save(); C = null; render(); return; }
    if (!q || !c) return;
    if (act === 'next') { R.i++; if (R.i < R.list.length) prep(); render(); window.scrollTo(0, 0); return; }
    if (c.done) return;
    if (act === 'ox') { c.pick = v === '1'; finish(c.pick === q.a); return; }
    if (act === 'pick') { c.pick = +v; finish(c.pick === q.a); return; }
    if (act === 'ml') { c.sel = c.sel === +v ? null : +v; if (c.map[+v] != null) delete c.map[+v]; render(); return; }
    if (act === 'mr') {
      if (c.sel == null) return;
      Object.keys(c.map).forEach(function (l) { if (c.map[l] === +v) delete c.map[l]; });
      c.map[c.sel] = +v; c.sel = null; render(); return;
    }
    if (act === 'ord') { var p = c.seq.indexOf(+v); if (p >= 0) c.seq.splice(p, 1); else c.seq.push(+v); render(); return; }
    if (act === 'bin') { var parts = v.split(':'); c.put[+parts[0]] = +parts[1]; render(); return; }
    if (act === 'check') {
      var ok = false;
      if (q.type === 'match') ok = q.pairs.every(function (_, li) { return c.map[li] === li || q.pairs[c.map[li]][1] === q.pairs[li][1]; });
      if (q.type === 'order') ok = c.seq.every(function (x, i) { return x === i || q.items[x] === q.items[i]; });
      if (q.type === 'sort') ok = q.items.every(function (it, ii) { return c.put[ii] === it[1]; });
      finish(ok);
    }
  });
  main.addEventListener('change', function (ev) {
    var el = ev.target;
    if (el.getAttribute('data-act') === 'pt') {
      var id = route().arg, e = S.essay[id];
      if (e && e.checks) { e.checks[+el.getAttribute('data-v')] = el.checked; save(); }
    }
  });
  var typing = 0;
  main.addEventListener('input', function (ev) {
    var el = ev.target;
    if (el.id !== 'ans') return;
    var id = el.getAttribute('data-id');
    (S.essay[id] || (S.essay[id] = {})).text = el.value;
    clearTimeout(typing); typing = setTimeout(save, 400);
  });
  main.addEventListener('submit', function (ev) {
    var f = ev.target;
    if (f.getAttribute('data-form') !== 'lock') return;
    ev.preventDefault();
    var pw = (document.getElementById('pw').value || '').trim().toLowerCase();
    var keep = document.getElementById('keep').checked;
    var btn = f.querySelector('button');
    btn.setAttribute('aria-busy', 'true'); btn.disabled = true;
    decryptMice(pw).then(function (m) {
      S.pw = keep ? pw : ''; save();
      mergeMice(m); go('#/');
    }).catch(function (e) {
      main.innerHTML = vLock(e && e.message === 'unsupported' ? '이 브라우저에서는 열 수 없습니다. 주소가 https로 시작하는지 확인하세요.' : '암호가 맞지 않습니다. 다시 확인해 주세요.');
      var i = document.getElementById('pw'); if (i) i.focus();
    });
  });
  window.addEventListener('hashchange', render);
  window.addEventListener('pagehide', save);

  /* ---------- boot ---------- */
  index();
  render();
  if (S.pw && window.MICE_ENC) {
    decryptMice(S.pw).then(function (m) { mergeMice(m); render(); }).catch(function () { S.pw = ''; save(); });
  }
})();
