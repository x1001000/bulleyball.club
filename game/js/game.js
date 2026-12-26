/* =============================================================
   鬥牛盾 Bulleyball Shield — rules, AI, input, story, training
   Coordinates are metres on a real 18 x 9 m court: net at x = 0,
   3 m lines at x = ±3. Team A (yours, green) plays on x < 0,
   team B (blue) on x > 0. The camera sits behind team A, so
   "up" on the keyboard means toward the net (+x) and "right"
   means +z.

   The one added rule: inside the defending side's 3 m line is out.
   (Before the first pass you are the defending side; after it, the
   attacking side. A block is not a first pass.) As the game shows it:
   - inside each side's 3 m line there is a shield;
   - a team's shield drops the moment it attacks (spike jump or
     serve) and comes back when the other team touches the ball
     (a block touch does not count) or the rally ends;
   - a ball from the other team that comes down into a shielded
     zone bounces off: out;
   - so a spike blocked back into the attacker's own front zone
     is in, while a block touch that drops into the blocker's own
     (shielded) zone is out: "block out", the attacker's point.

   Like real play, dig-set-attack is not a must: in a match the
   player can jump and hit the ball back on the 1st or 2nd touch.
   ============================================================= */
(function () {
  "use strict";

  var E = window.BBEngine;
  var CX = 9, CZ = 4.5, ZONE = 3, NET = 2.43;
  var G = 9.0;              /* gravity, a touch floaty for readability */
  var BALL_R = 0.15;

  /* ------------------------------------------------------------ i18n */
  var DICT = window.BBG_I18N;
  var html = document.documentElement;
  var lang = "zh";
  try { lang = localStorage.getItem("bb-lang") || ""; } catch (e) { lang = ""; }
  if (lang !== "zh" && lang !== "en") lang = (navigator.language || "zh").toLowerCase().indexOf("zh") === 0 ? "zh" : "en";
  function t(k) { var d = DICT[lang] || DICT.zh; return d[k] !== undefined ? d[k] : (DICT.zh[k] || k); }
  function applyLang() {
    html.setAttribute("lang", lang === "zh" ? "zh-Hant" : "en");
    html.setAttribute("data-lang", lang);
    document.querySelectorAll("[data-i18n]").forEach(function (el) { el.textContent = t(el.getAttribute("data-i18n")); });
    document.title = t("meta.title");
    var sb = $("btn-sound");
    if (sb && window.BBAudio) sb.textContent = t(A.isMuted() ? "ui.soundOff" : "ui.soundOn");
    var vb = $("btn-view");
    if (vb) vb.textContent = t(view === "3d" ? "ui.viewPixel" : "ui.view3d");
    if (S && S.promptKey) setPrompt(S.promptKey);
    if (S && S.storyIdx >= 0) showStoryCard(S.storyIdx);
    try { localStorage.setItem("bb-lang", lang); } catch (e) {}
  }

  /* ------------------------------------------------------------ helpers */
  function $(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function sideOf(team) { return team === "A" ? -1 : 1; }
  function opp(team) { return team === "A" ? "B" : "A"; }
  function inCourt(p) { return Math.abs(p[0]) <= CX + 0.02 && Math.abs(p[2]) <= CZ + 0.02; }
  function zoneOf(p) { return Math.abs(p[0]) < ZONE ? (p[0] < 0 ? "A" : "B") : null; }

  /* ------------------------------------------------------------ state */
  var canvas = $("cv");
  /* two renderers share one game: the pixel one (engine.js, the homepage
     look) and a real-3D one (engine3.js on three.js). A canvas can hold
     only one kind of context, so switching reloads the page. */
  var view = "pixel";
  try {
    var qv = new URLSearchParams(location.search).get("view");
    view = qv || localStorage.getItem("bbg-view") || "3d";
  } catch (e) { view = "3d"; }
  if (view !== "pixel") view = "3d";
  var R3 = null;
  var touchUI = window.matchMedia("(pointer: coarse)").matches;

  var A = window.BBAudio || { play: function () {}, music: function () {}, isMuted: function () { return true; }, setMuted: function () {} };
  function sfx(n) { if (!S.quiet) A.play(n); }

  var S = {
    mode: "title", time: 0, hitstop: 0, tint: 0,
    players: [], ball: null,
    shieldOn: { A: true, B: true }, shields: { A: 1, B: 1 }, flash: { A: 0, B: 0 },
    fx: [], timers: [], marker: null,
    R: null, score: { A: 0, B: 0 }, target: 15, serving: "A", srvIdx: { A: 0, B: 0 },
    awaitServe: null, promptKey: null, storyIdx: -1, paused: false,
    camZ: 0, orbit: 0, hook: null, ai: { A: true, B: true }
  };

  function makePlayer(id, team, human, x, z) {
    return {
      id: id, team: team, side: sideOf(team), human: human,
      x: x, z: z, tx: x, tz: z, speed: 0, yaw: 0,
      y: 0, jt: -1, jdur: 0.8, jh: 0.8, attackJump: false,
      arm: 0.22, armL: 0.22, sword: 0, crouch: 0,
      charging: false, chargeT: 0, pose: null, poseT: 0, seed: Math.random() * 9, frozen: false
    };
  }
  function resetPlayers() {
    S.players = [
      makePlayer("A1", "A", true, -6.2, 1.6),
      makePlayer("A2", "A", false, -6.0, -1.8),
      makePlayer("B1", "B", false, 6.0, -1.6),
      makePlayer("B2", "B", false, 6.2, 1.8)
    ];
  }
  function human() { return S.players[0]; }
  function teamPlayers(team) { return S.players.filter(function (p) { return p.team === team; }); }
  function mate(pl) { return S.players.filter(function (p) { return p.team === pl.team && p !== pl; })[0]; }

  resetPlayers();
  S.ball = { p: [0, -5, 0], v: [0, 0, 0], show: false, live: false, lastTeam: null, lastKind: null, deadT: 0 };

  function later(sec, fn) { S.timers.push({ t: sec, fn: fn }); }
  function clearTimers() { S.timers.length = 0; }

  /* ------------------------------------------------------------ HUD */
  var callEl = $("call"), promptEl = $("prompt"), meterEl = $("meter");
  var callTimer = 0;
  function showCall(key, team) {
    callEl.textContent = t(key);
    callEl.className = "call show" + (team ? " t" + team : "");
    callTimer = 1.6;
  }
  function setPrompt(key) {
    S.promptKey = key;
    /* phones get their own wording where the controls differ */
    var k = key && touchUI && (DICT[lang] || DICT.zh)[key + ".touch"] !== undefined ? key + ".touch" : key;
    promptEl.textContent = k ? t(k) : "";
    promptEl.classList.toggle("show", !!key);
  }
  function syncScore() {
    $("scA").textContent = S.score.A;
    $("scB").textContent = S.score.B;
    $("srvA").classList.toggle("on", S.serving === "A" && S.mode === "match");
    $("srvB").classList.toggle("on", S.serving === "B" && S.mode === "match");
  }
  function syncShieldHud() {
    $("shA").classList.toggle("off", !S.shieldOn.A);
    $("shB").classList.toggle("off", !S.shieldOn.B);
  }

  /* ------------------------------------------------------------ shields */
  function setShield(team, on) {
    if (S.shieldOn[team] === on) return;
    S.shieldOn[team] = on;
    syncShieldHud();
    sfx(on ? "shieldUp" : "shatter");
    if (!on) {
      /* the shield shatters into sparks */
      var sd = sideOf(team);
      for (var i = 0; i < 16; i++) {
        S.fx.push({
          type: "shard", t: 0, dur: 0.9 + Math.random() * 0.5, s: rand(0.1, 0.22),
          p: [sd * rand(0.3, ZONE - 0.2), 0.2, rand(-CZ + 0.3, CZ - 0.3)],
          v: [rand(-1, 1), rand(2.5, 5), rand(-1, 1)],
          col: Math.random() < 0.5 ? [255, 122, 53] : [255, 192, 43]
        });
      }
    } else {
      S.flash[team] = 0.6;
    }
  }

  /* ------------------------------------------------------------ ball flight */
  function launch(from, to, T) {
    var b = S.ball;
    b.p = from.slice();
    b.v = [(to[0] - from[0]) / T, (to[1] - from[1] + 0.5 * G * T * T) / T, (to[2] - from[2]) / T];
    b.show = true; b.live = true;
    S.R.ft = 0;
  }
  /* time until the ball, descending, reaches height h (null if never) */
  function timeToHeight(h) {
    var b = S.ball, y0 = b.p[1], vy = b.v[1];
    var disc = vy * vy - 2 * G * (h - y0);
    if (disc < 0) return null;
    var tt = (vy + Math.sqrt(disc)) / G;
    return tt > 0 ? tt : null;
  }
  function posAt(tt) {
    var b = S.ball;
    return [b.p[0] + b.v[0] * tt, b.p[1] + b.v[1] * tt - 0.5 * G * tt * tt, b.p[2] + b.v[2] * tt];
  }
  /* pick a flight time that keeps the ball above the net tape */
  function clearNetT(from, to, T) {
    if ((from[0] < 0) === (to[0] < 0)) return T;
    for (var k = 0; k < 20; k++) {
      var u = from[0] / (from[0] - to[0]);
      var y = from[1] + (to[1] - from[1]) * u + 0.5 * G * (u * T) * (T - u * T);
      if (y > NET + 0.22) return T;
      T += 0.05;
    }
    return T;
  }

  /* ------------------------------------------------------------ rally */
  function newRally() {
    S.R = { phase: "live", next: null, ft: 0, block: null, attack: null };
    if (S.players && S.players[0]) S.players[0].freeAtk = false;
    S.marker = null;
  }

  /* the ball is coming to `team` from the other side: who plays it? */
  function planReceive(team, incoming) {
    var R = S.R;
    var tl = timeToHeight(BALL_R);
    if (tl === null) { R.next = null; return; }
    var L = posAt(tl);
    var sd = sideOf(team);
    if (sd * L[0] < 0) { R.next = null; return; }                     /* falls short on our side? not ours */
    if (!inCourt(L)) { R.next = null; S.marker = null; return; }      /* let it go: it's out */
    if (zoneOf(L) === team && S.shieldOn[team]) { R.next = null; S.marker = null; return; } /* the shield takes it */
    var hc = 0.85;
    var tc = timeToHeight(hc);
    if (tc === null) { hc = 0.4; tc = timeToHeight(hc); }
    var cp = posAt(tc);
    var mates = teamPlayers(team).filter(function (p) { return !p.frozen; });
    mates.sort(function (a, b) { return Math.hypot(a.x - cp[0], a.z - cp[2]) - Math.hypot(b.x - cp[0], b.z - cp[2]); });
    var actor = mates[0];
    if (!actor) { R.next = null; return; }                            /* a scripted scene: nobody plays it */
    var failP = { serve: 0.07, spike: 0.12 + 0.3 * (incoming.power || 0), free: 0.02, roll: 0.08, tip: 0.04 }[incoming.kind] || 0.05;
    R.next = { kind: "dig", team: team, actor: actor, cp: cp, tC: tc, fail: !actor.human && Math.random() < failP };
    if (actor.human) S.marker = { x: cp[0], z: cp[2] };
  }

  function contactNow(pl, kind) {
    pl.pose = kind; pl.poseT = 0.55;
    sfx(kind === "dig" ? "bump" : kind === "set" ? "set" : kind === "attack" ? "spike" : "bump");
    var b = S.ball;
    /* any clean touch by the other team gives the attacker its shield back */
    if (kind !== "block") setShield(opp(pl.team), true);
    b.lastTeam = pl.team; b.lastKind = kind;
    if (S.hook) S.hook(kind, pl);
  }

  function dig(pl) {
    contactNow(pl, "dig");
    var sd = pl.side;
    var sp = [sd * 2.4, 2.4, clamp(S.ball.p[2] * 0.3, -1.2, 1.2)];
    launch(S.ball.p.slice(), sp, S.mode === "tut" ? 1.5 : 1.35);
    var setter = mate(pl);
    S.R.attacker = pl;
    S.R.next = { kind: "set", team: pl.team, actor: setter, cp: sp, tC: S.R.ft + (S.mode === "tut" ? 1.5 : 1.35) };
    S.marker = setter.human ? { x: sp[0], z: sp[2] } : null;
  }

  function set(pl) {
    contactNow(pl, "set");
    var R = S.R, atk = R.attacker || mate(pl);
    var sd = pl.side;
    var za = atk.human ? clamp(atk.z, -3, 3) : (Math.random() < 0.5 ? -1 : 1) * rand(0.8, 2.6);
    var ap = [sd * 1.9, 3.15, za];
    setAttack(pl, atk, ap, S.mode === "tut" ? 1.45 : 1.25);
  }

  /* used by set() and by the scripted sets of the training */
  function setAttack(fromPl, atk, ap, T) {
    var R = S.R;
    launch(S.ball.p.slice(), ap, T);
    R.attacker = atk;
    R.next = { kind: "attack", team: atk.team, actor: atk, cp: ap, tC: T, hit: false };
    S.marker = atk.human ? { x: ap[0], z: ap[2] } : null;
    /* the other side puts up a blocker if it has one to spare */
    var def = opp(atk.team);
    R.blocker = null;
    if (!S.ai[def]) return;
    if (def === "B") {
      var bs = teamPlayers("B").filter(function (p) { return !p.frozen; });
      bs.sort(function (a, b) { return a.x - b.x; });
      if (bs.length && S.blockerOn !== false) R.blocker = bs[0];
    }
  }

  function startJump(pl, h, dur, attack) {
    pl.jt = 0; pl.jh = h; pl.jdur = dur; pl.attackJump = !!attack;
    pl.charging = false; pl.crouch = 0;
    if (attack) {
      sfx("sword");
      setShield(pl.team, false);
      pl.sword = 0.01;
      if (S.hook) S.hook("jump", pl);
    }
  }

  /* power 0..1, aim -1/0/1 (z), kind spike|tip|roll, quality 0..1 */
  function hit(pl, power, aim, kind, quality) {
    var R = S.R, b = S.ball;
    contactNow(pl, "attack");
    pl.pose = "swing"; pl.poseT = 0.4;
    R.next = null; S.marker = null;
    var os = -pl.side, from = b.p.slice(), to, T;
    if (quality < 0.2) {                                   /* mistimed: into the net */
      to = [pl.side * 0.05, 1.3, b.p[2]]; T = 0.32;
      launch(from, to, T); R.attack = null;
      return;
    }
    if (kind === "tip") {
      to = [os * rand(1.0, 2.4), BALL_R, clamp(aim * 2.6 + rand(-0.6, 0.6), -4, 4)];
      T = clearNetT(from, to, 1.0);
    } else if (kind === "roll") {
      to = [os * rand(4.6, 7.6), BALL_R, clamp(aim * 3 + rand(-0.8, 0.8), -4.1, 4.1)];
      T = clearNetT(from, to, 1.15);
    } else {
      var depth = 4.4 + power * 3.6;
      if (S.mode === "match" && quality < 0.45 && Math.random() < 0.3) depth = rand(9.4, 10.4);   /* sprayed long */
      to = [os * depth, BALL_R, clamp(aim * 3.7 + rand(-0.5, 0.5), -4.4, 4.4)];
      T = clearNetT(from, to, 0.62 - 0.22 * power);
    }
    launch(from, to, T);
    R.attack = { team: pl.team, kind: kind, power: power, z: to[2] };

    /* will their blocker get a hand on it? */
    R.block = null;
    var bl = R.blocker;
    if (kind === "spike" && bl && Math.abs(bl.z - from[2]) < 1.3) {
      var dz = Math.abs(to[2] - bl.z), chance;
      if (S.forceBlock === "kill") chance = 1;
      else if (S.forceBlock === "aim") chance = dz < 2.0 ? 1 : 0;
      else {
        chance = dz < 2.0 ? 0.42 : 0.1;
        if (power < 0.35) chance += 0.2;
      }
      if (Math.random() < chance) {
        R.block = { by: bl, kill: S.forceBlock ? true : Math.random() < 0.72 };
        var tx = (0 - from[0]) / b.v[0];
        bl.blockJumpAt = Math.max(0, tx - 0.32);
      }
    }
    if (!R.block) planReceive(opp(pl.team), { kind: kind, power: power });
  }

  function executeBlock(bl, kill) {
    var R = S.R, b = S.ball, atkTeam = opp(bl.team);
    contactNow(bl, "block");
    bl.pose = "block"; bl.poseT = 0.6;
    R.block = null; R.attack = null; R.next = null; S.marker = null;
    var as = sideOf(atkTeam), from = [as * 0.28, Math.max(b.p[1], 2.5), b.p[2]];
    if (kill) {
      /* straight down into the attacker's front zone, which has no shield */
      S.hitstop = 0.5; S.tint = 1;
      sfx("block");
      launch(from, [as * rand(0.9, 2.5), BALL_R, clamp(b.p[2] + rand(-0.8, 0.8), -4, 4)], 0.36);
      if (S.hook) S.hook("blocked", bl);
    } else {
      /* a touch that drops into the blocker's own shielded zone */
      var bs = sideOf(bl.team);
      launch(from, [bs * rand(1.0, 2.4), BALL_R, clamp(b.p[2] + rand(-1.5, 1.5), -4, 4)], 0.6);
    }
  }

  function freeBall(pl) {
    contactNow(pl, "dig");
    var os = -pl.side;
    var to = [os * rand(5, 7), BALL_R, rand(-3, 3)];
    launch(S.ball.p.slice(), to, clearNetT(S.ball.p, to, 1.5));
    S.R.next = null; S.marker = null;
    planReceive(opp(pl.team), { kind: "free" });
  }

  /* ------------------------------------------------------------ point */
  function endRally(winner, key, team) {
    var R = S.R;
    if (!R || R.phase !== "live") return;
    R.phase = "dead"; R.next = null; S.marker = null;
    S.ball.live = false; S.ball.deadT = 0;
    showCall(key, team || winner);
    sfx("whistle");
    if (S.mode === "match" || S.mode === "tut") sfx(winner === "A" ? "win" : "lose");
    if (S.hook && S.hook("point", { winner: winner, key: key }) === true) return;
    if (S.mode !== "match") return;
    later(1.7, function () {
      S.score[winner]++;
      if (winner !== S.serving) S.srvIdx[winner] ^= 1;
      S.serving = winner;
      syncScore();
      var l = opp(winner);
      if (S.score[winner] >= S.target && S.score[winner] - S.score[l] >= 2) { endMatch(winner); return; }
      later(0.5, prepareServe);
    });
  }

  function landed() {
    var b = S.ball, p = b.p, side = p[0] < 0 ? "A" : "B";
    if (!inCourt(p)) {
      endRally(opp(b.lastTeam), b.lastKind === "block" ? "call.blockOut" : "call.out");
      return;
    }
    var z = zoneOf(p);
    if (z && S.shieldOn[z]) {
      endRally(opp(side), b.lastTeam === side ? "call.drop" : "call.shield");
      return;
    }
    if (b.lastKind === "block" && z && z !== b.lastTeam) {
      S.fx.push({ type: "crack", x: p[0], z: p[2], t: 0, dur: 2.4, seed: (Math.random() * 1e6) | 0 });
      sfx("crack");
      endRally(opp(side), "call.blockIn");
      return;
    }
    endRally(opp(side), b.lastTeam === side ? "call.drop" : "call.in");
  }

  function shieldBounce(team) {
    var b = S.ball;
    S.fx.push({ type: "ripple", x: b.p[0], z: b.p[2], t: 0, dur: 1.2 });
    sfx("bounce");
    S.flash[team] = 1;
    b.p[1] = 0.45; b.v[1] = 3.4; b.v[0] *= -0.35; b.v[2] *= 0.35;
    var key = b.lastKind === "block" ? "call.blockOut" : "call.shield";
    endRally(opp(b.lastTeam), key);
  }

  /* ------------------------------------------------------------ serve */
  function placeForServe(team) {
    var sv = teamPlayers(team)[S.srvIdx[team]];
    var ot = opp(team), sd = sideOf(team), z = Math.random() < 0.5 ? -1.4 : 1.4;
    teamPlayers(team).forEach(function (p) {
      if (p === sv) { p.x = sd * 9.9; p.z = z; }
      else { p.x = sd * 5.2; p.z = -z * 1.3; }
      p.tx = p.x; p.tz = p.z;
    });
    teamPlayers(ot).forEach(function (p, i) {
      p.x = sideOf(ot) * 6.2; p.z = i ? 2.0 : -2.0; p.tx = p.x; p.tz = p.z;
    });
    return sv;
  }

  function prepareServe() {
    if (S.mode !== "match") return;
    newRally();
    setShield("A", true); setShield("B", true);
    var sv = placeForServe(S.serving);
    S.ball.show = true; S.ball.live = false;
    S.ball.p = [sv.x - sv.side * 0.2, 1.3, sv.z + 0.3];
    S.awaitServe = sv;
    if (sv.human) setPrompt("ui.serveHint");
    else later(1.1, function () { if (S.awaitServe === sv) doServe(sv, rand(0.35, 1), 0, false); });
  }

  var freeTipShown = false;
  function doServe(sv, power, aim, long) {
    S.awaitServe = null; setPrompt(null);
    if (S.mode === "match" && !freeTipShown) {
      freeTipShown = true; setPrompt("ui.freeAttack");
      later(6, function () { if (S.promptKey === "ui.freeAttack") setPrompt(null); });
    }
    var os = -sv.side, from = [sv.x - sv.side * 0.3, 2.7, sv.z], to;
    var r = Math.random();
    if (long) to = [os * rand(9.5, 10.6), BALL_R, rand(-3, 3)];
    else if (!sv.human && r < 0.09) to = [os * rand(1.2, 2.6), BALL_R, rand(-3.5, 3.5)];   /* a short one: the shield eats it */
    else if (!sv.human && r < 0.15) to = [os * rand(9.4, 10.4), BALL_R, rand(-3.5, 3.5)];
    else to = [os * (4.2 + power * 3.8), BALL_R, clamp(aim * 3.4 + rand(-0.8, 0.8), -4.2, 4.2)];
    sv.pose = "swing"; sv.poseT = 0.4; sv.jt = 0; sv.jh = 0.3; sv.jdur = 0.45; sv.attackJump = false;
    setShield(sv.team, false);
    sfx("serve");
    if (S.hook) S.hook("serve", sv);
    launch(from, to, clearNetT(from, to, 1.35 - 0.3 * power));
    S.ball.lastTeam = sv.team; S.ball.lastKind = "serve";
    planReceive(opp(sv.team), { kind: "serve" });
  }

  /* ------------------------------------------------------------ input */
  var keys = {};
  var input = { x: 0, z: 0, action: false };
  var actionDown = false;
  function readKeys() {
    var x = 0, z = 0;
    if (keys.ArrowUp || keys.KeyW) x += 1;
    if (keys.ArrowDown || keys.KeyS) x -= 1;
    if (keys.ArrowLeft || keys.KeyA) z -= 1;
    if (keys.ArrowRight || keys.KeyD) z += 1;
    if (joy.active) { x = joy.x; z = joy.z; }
    var l = Math.hypot(x, z);
    if (l > 1) { x /= l; z /= l; }
    input.x = x; input.z = z;
  }
  document.addEventListener("keydown", function (e) {
    if (e.code === "Space" || e.code === "Enter" || e.code === "KeyJ") {
      if (S.mode === "match" || S.mode === "tut") { e.preventDefault(); if (!e.repeat) pressAction(); }
      return;
    }
    if (e.code === "Escape" && S.mode === "match") { togglePause(); return; }
    if (/^Arrow/.test(e.code) && (S.mode === "match" || S.mode === "tut")) e.preventDefault();
    keys[e.code] = true;
  });
  document.addEventListener("keyup", function (e) {
    if (e.code === "Space" || e.code === "Enter" || e.code === "KeyJ") { releaseAction(); return; }
    keys[e.code] = false;
  });
  window.addEventListener("blur", function () { keys = {}; releaseAction(); });

  /* touch: left half = joystick, right half = action */
  var joy = { active: false, id: null, ox: 0, oy: 0, x: 0, z: 0 };
  var joyEl = $("joy"), knobEl = joyEl.querySelector("i");
  var gameEl = $("game");
  var actionTouch = null;
  gameEl.addEventListener("touchstart", function (e) {
    if (S.mode !== "match" && S.mode !== "tut") return;
    if (e.target.closest("button, a")) return;
    e.preventDefault();
    var rect = gameEl.getBoundingClientRect();
    for (var i = 0; i < e.changedTouches.length; i++) {
      var tc = e.changedTouches[i];
      if (tc.clientX - rect.left < rect.width / 2 && !joy.active) {
        joy.active = true; joy.id = tc.identifier; joy.ox = tc.clientX; joy.oy = tc.clientY; joy.x = 0; joy.z = 0;
        joyEl.style.left = (tc.clientX - rect.left) + "px"; joyEl.style.top = (tc.clientY - rect.top) + "px";
        joyEl.classList.add("show"); knobEl.style.transform = "translate(-50%,-50%)";
      } else if (actionTouch === null) {
        actionTouch = tc.identifier; pressAction();
      }
    }
  }, { passive: false });
  gameEl.addEventListener("touchmove", function (e) {
    for (var i = 0; i < e.changedTouches.length; i++) {
      var tc = e.changedTouches[i];
      if (joy.active && tc.identifier === joy.id) {
        e.preventDefault();
        var dx = tc.clientX - joy.ox, dy = tc.clientY - joy.oy, l = Math.hypot(dx, dy), m = 46;
        if (l > m) { dx = dx / l * m; dy = dy / l * m; }
        joy.z = dx / m; joy.x = -dy / m;
        knobEl.style.transform = "translate(calc(-50% + " + dx + "px), calc(-50% + " + dy + "px))";
      }
    }
  }, { passive: false });
  function touchEnd(e) {
    for (var i = 0; i < e.changedTouches.length; i++) {
      var tc = e.changedTouches[i];
      if (joy.active && tc.identifier === joy.id) { joy.active = false; joy.x = joy.z = 0; joyEl.classList.remove("show"); }
      if (tc.identifier === actionTouch) { actionTouch = null; releaseAction(); }
    }
  }
  gameEl.addEventListener("touchend", touchEnd);
  gameEl.addEventListener("touchcancel", touchEnd);
  /* mouse also works as an action button (desktop players without a keyboard focus) */
  canvas.addEventListener("mousedown", function () { if (S.mode === "match" || S.mode === "tut") pressAction(); });
  window.addEventListener("mouseup", function () { if (actionDown) releaseAction(); });

  function attackPendingFor(pl) {
    var R = S.R;
    return R && R.phase === "live" && R.next && R.next.kind === "attack" && R.next.actor === pl && !R.next.hit;
  }

  /* in a match the player may attack the 1st or 2nd touch instead of
     digging or setting it: any dig or set their team has coming that
     they are at least as close to as the planned player */
  function freeAttackFor(pl) {
    var R = S.R, nx = R && R.next;
    if (S.mode !== "match" || !nx || R.phase !== "live" || nx.team !== pl.team) return false;
    if (nx.kind !== "dig" && nx.kind !== "set") return false;
    if (nx.actor === pl) return true;
    return Math.hypot(pl.x - nx.cp[0], pl.z - nx.cp[2]) <= Math.hypot(nx.actor.x - nx.cp[0], nx.actor.z - nx.cp[2]);
  }

  function pressAction() {
    if (S.paused) return;
    actionDown = true;
    var h = human();
    if (h.jt >= 0) return;
    if (S.awaitServe === h) { h.charging = true; h.chargeT = 0; return; }
    if (attackPendingFor(h) || freeAttackFor(h)) { h.charging = true; h.chargeT = 0; return; }
    /* near the net with nothing to hit: a quick block jump */
    if (Math.abs(h.x) < 1.8) { startJump(h, 0.6, 0.72, false); h.pose = "block"; h.poseT = 0.72; }
  }
  function releaseAction() {
    if (!actionDown) return;
    actionDown = false;
    var h = human();
    if (!h.charging) return;
    var c = clamp(h.chargeT / 0.7, 0, 1);
    h.charging = false; h.crouch = 0;
    if (S.awaitServe === h) {
      doServe(h, c, Math.abs(input.z) > 0.4 ? Math.sign(input.z) : 0, h.chargeT > 1.5);
      return;
    }
    if (attackPendingFor(h)) startJump(h, 0.55 + 0.45 * c, 0.72 + 0.22 * c, true);
    else if (freeAttackFor(h)) {
      startJump(h, 0.55 + 0.45 * c, 0.72 + 0.22 * c, true);
      h.freeAtk = true;
      /* their front player tries to get to the net, usually too late */
      var def = opp(h.team), bs = teamPlayers(def).filter(function (p) { return !p.frozen; });
      bs.sort(function (a, b) { return Math.abs(a.x) - Math.abs(b.x); });
      if (S.ai[def] && bs.length && S.blockerOn !== false) S.R.blocker = bs[0];
    }
    h.charge = c;
  }

  /* ------------------------------------------------------------ AI + movement */
  function moveToward(pl, tx, tz, spd, dt) {
    var dx = tx - pl.x, dz = tz - pl.z, d = Math.hypot(dx, dz);
    if (d < 0.04) { pl.speed = 0; return; }
    var s = Math.min(d, spd * dt);
    pl.x += dx / d * s; pl.z += dz / d * s;
    pl.speed = s / dt;
  }

  function aiTargets() {
    var R = S.R, b = S.ball;
    S.players.forEach(function (p) {
      if (p.human || p.frozen) return;
      var sd = p.side, m = mate(p), nx = R && R.next;
      var tx = sd * 5.8, tz = p.id.charAt(1) === "1" ? -1.8 : 1.8;
      if (S.awaitServe) { p.tx = p.x; p.tz = p.z; return; }
      if (nx && nx.team === p.team) {
        if (nx.actor === p) {
          tx = nx.cp[0]; tz = nx.cp[2];
          if (nx.kind === "dig" && nx.fail) { tx += sd * 1.2; tz += (tz > 0 ? -1 : 1) * 0.9; }
          if (nx.kind === "attack") { /* approach from behind, then step in */
            var tl = nx.tC - R.ft;
            if (tl > 0.7) tx = nx.cp[0] + sd * 1.6;
          }
        } else if (nx.kind === "dig") { tx = sd * 2.6; tz = clamp(nx.cp[2] * -0.3, -1.5, 1.5); }
        else if (nx.kind === "set") { tx = sd * 3.6; tz = p.z; }
        else { tx = sd * 4.8; tz = clamp(-nx.cp[2] * 0.5, -2.5, 2.5); }
      } else if (R && R.blocker === p && (R.next || R.block)) {
        tx = sd * 0.5; tz = clamp(R.next ? R.next.cp[2] : b.p[2], -4, 4);
      } else if (R && R.phase === "live" && b.live) {
        /* defending: spread out deep, away from a teammate at the net */
        var other = m && Math.abs(m.x) < 1.2 ? "solo" : null;
        tx = sd * (other ? 6.2 : 6.0);
        tz = other ? clamp(-m.z * 0.6, -3, 3) : (p.id.charAt(1) === "1" ? -2.0 : 2.0);
        if (p.team === "A" && human()) tz = clamp(human().z > 0 ? -2.0 : 2.0, -3, 3);
      }
      p.tx = tx; p.tz = tz;
    });
  }

  function updatePlayers(dt) {
    var h = human(), b = S.ball;
    S.players.forEach(function (p) {
      if (p.human && (S.mode === "match" || S.mode === "tut")) {
        if (p.jt < 0 && !(S.awaitServe === p)) {
          /* while loading a spike the arrows aim the hit, so the player plants */
          var spd = p.charging ? 0 : 5.8;
          var nx = p.x + input.x * spd * dt, nz = p.z + input.z * spd * dt;
          p.speed = Math.hypot(input.x, input.z) * spd;
          p.x = nx; p.z = nz;
        } else if (S.awaitServe === p) {
          p.z = clamp(p.z + input.z * 3 * dt, -4.2, 4.2);
        }
      } else if (p.jt < 0) {
        moveToward(p, p.tx, p.tz, p.frozen ? 0 : 5.4, dt);
      }
      /* stay on your own side of the net and near the court */
      if (p.side * p.x < 0.35) p.x = p.side * 0.35;
      if (p.side * p.x > 11) p.x = p.side * 11;
      p.z = clamp(p.z, -6.6, 6.6);

      /* charge */
      if (p.charging) { p.chargeT += dt; p.crouch = Math.min(1, p.chargeT / 0.35); }
      /* jumps */
      if (p.jt >= 0) {
        p.jt += dt;
        var u = p.jt / p.jdur;
        if (u >= 1) { p.jt = -1; p.y = 0; p.attackJump = false; }
        else p.y = p.jh * Math.sin(Math.PI * u);
      }
      if (p.blockJumpAt !== undefined && S.R && S.R.ft >= p.blockJumpAt) {
        p.blockJumpAt = undefined;
        startJump(p, 0.6, 0.7, false); p.pose = "block"; p.poseT = 0.7;
      }
      /* face the ball */
      if (b.show) p.yaw = Math.atan2(b.p[0] - p.x, b.p[2] - p.z);
      else p.yaw = Math.atan2(-p.side, 0);
      /* arms */
      var arm = 0.22, armL = 0.22;
      if (p.poseT > 0) {
        p.poseT -= dt;
        if (p.pose === "dig") { arm = armL = 1.45; }
        else if (p.pose === "set") { arm = armL = 2.6; }
        else if (p.pose === "block") { arm = armL = 3.05; }
        else if (p.pose === "swing") { arm = 0.9 + p.poseT * 3; armL = 1.2; }
      }
      if (p.charging) { arm = 0.9; armL = 0.9; }
      if (p.attackJump && p.pose !== "swing") { arm = 1.2 + 1.8 * clamp(p.jt / (p.jdur * 0.5), 0, 1); armL = 1.6; }
      p.arm += (arm - p.arm) * Math.min(1, dt * 18);
      p.armL += (armL - p.armL) * Math.min(1, dt * 18);
      var sw = p.attackJump || (p.pose === "swing" && p.poseT > 0 && p.y > 0.05) ? 1 : 0;
      p.sword += (sw - p.sword) * Math.min(1, dt * 10);
    });
  }

  /* hand position at the top of a jump */
  function handOf(p) { return [p.x + p.side * -0.15, p.y + 2.3, p.z]; }

  /* ------------------------------------------------------------ rally step */
  function stepRally(dt) {
    var R = S.R, b = S.ball;
    if (!R) return;
    var prevX = b.p[0];
    if (b.show && (b.live || R.phase === "dead")) {
      b.p[0] += b.v[0] * dt; b.p[1] += b.v[1] * dt; b.p[2] += b.v[2] * dt;
      b.v[1] -= G * dt;
      R.ft += dt;
    }
    if (R.phase === "dead") {
      b.deadT += dt;
      if (b.p[1] < BALL_R) { b.p[1] = BALL_R; b.v[1] = Math.abs(b.v[1]) * 0.4; b.v[0] *= 0.6; b.v[2] *= 0.6; }
      if (b.deadT > 1.6) b.show = false;
      return;
    }
    if (!b.live) return;

    /* block at the net */
    if (R.block && ((prevX < 0) !== (b.p[0] < 0) || Math.abs(b.p[0]) < 0.3)) {
      executeBlock(R.block.by, R.block.kill); return;
    }
    /* the human blocking an incoming spike */
    if (R.attack && R.attack.kind === "spike" && R.attack.team === "B" && Math.abs(b.p[0]) < 0.35) {
      var h = human();
      var hand = handOf(h);
      if (h.jt >= 0 && Math.abs(h.x) < 1.4 && Math.abs(h.z - b.p[2]) < 1.1 && hand[1] + 0.35 > b.p[1]) {
        if (Math.random() < 0.7) { executeBlock(h, Math.random() < 0.8); return; }
      }
    }
    /* net */
    if ((prevX < 0) !== (b.p[0] < 0) && b.p[1] < NET + 0.05 && Math.abs(b.p[2]) < CZ + 0.5) {
      b.p[0] = prevX < 0 ? -0.15 : 0.15;
      b.v[0] = -b.v[0] * 0.2; b.v[2] *= 0.5; b.v[1] = Math.min(b.v[1], 0);
      R.next = null; S.marker = null; R.attack = null;
      sfx("net");
      if (S.hook) S.hook("net", null);
    }
    if ((prevX < 0) !== (b.p[0] < 0)) R.attack = R.attack && R.attack.kind === "spike" ? R.attack : null;

    /* planned contacts */
    var nx = R.next, hu = human();
    if (nx && nx.kind !== "attack" && hu.freeAtk) {
      if (hu.jt < 0) { hu.freeAtk = false; }                     /* landed without touching it */
      else {
        var fh = handOf(hu);
        var fd = Math.hypot(fh[0] - b.p[0], fh[1] - b.p[1], fh[2] - b.p[2]);
        if (fd < 1.0) {
          hu.freeAtk = false;
          var fq = 0.25 + 0.75 * clamp(1 - Math.abs(fh[1] - b.p[1]) / 1.0, 0, 1);
          hit(hu, clamp((hu.charge || 0.5) * 0.6 + fq * 0.4, 0, 1),
              Math.abs(input.z) > 0.35 ? Math.sign(input.z) : 0, input.x < -0.5 ? "tip" : "spike", fq);
          nx = null;
        }
      }
    }
    /* still loading when the ball arrives: play it the normal way */
    if (nx && nx.kind !== "attack" && hu.charging && R.ft >= nx.tC) { hu.charging = false; hu.crouch = 0; }
    if (nx && nx.kind !== "attack" && R.ft >= nx.tC && !hu.freeAtk) {
      var cands = teamPlayers(nx.team).filter(function (p) {
        if (p.frozen || p.jt >= 0) return false;
        if (nx.kind === "dig" && nx.fail && p === nx.actor) return false;
        if (nx.kind === "set" && p === R.attacker && nx.actor !== p) return false;
        var reach = p.human ? 1.4 : 1.25;
        return Math.hypot(p.x - b.p[0], p.z - b.p[2]) < reach;
      });
      cands.sort(function (a, c) { return (a === nx.actor ? -1 : 0) - (c === nx.actor ? -1 : 0); });
      R.next = null;
      if (cands.length) {
        if (nx.kind === "dig") dig(cands[0]);
        else if (nx.kind === "set") {
          if (cands[0] !== nx.actor) R.attacker = nx.actor;
          set(cands[0]);
        }
      } else { S.marker = null; if (S.hook) S.hook("miss", nx); }
    }
    nx = R.next;
    if (nx && nx.kind !== "attack" && hu.freeAtk && R.ft >= nx.tC && b.v[1] < 0 && b.p[1] < 1.1) {
      R.next = null; S.marker = null;
    }
    if (nx && nx.kind === "attack" && !nx.hit) {
      var a = nx.actor;
      if (!a.human) {
        if (a.jt < 0 && R.ft >= nx.tC - 0.42 && R.ft < nx.tC) startJump(a, 0.85, 0.84, true);
        if (R.ft >= nx.tC) {
          nx.hit = true;
          if (Math.hypot(a.x - b.p[0], a.z - b.p[2]) < 1.7) aiHit(a);
          else { R.next = null; if (S.hook) S.hook("miss", nx); }
        }
      } else {
        var hd = handOf(a);
        var d = Math.hypot(hd[0] - b.p[0], hd[1] - b.p[1], hd[2] - b.p[2]);
        var reach = S.mode === "tut" ? 1.15 : 1.0;
        if (a.attackJump && d < reach) {
          nx.hit = true;
          var q = clamp(1 - Math.abs(hd[1] - b.p[1]) / reach, 0, 1);
          q = 0.25 + 0.75 * q;
          var kind = input.x < -0.5 ? "tip" : "spike";
          var aim = Math.abs(input.z) > 0.35 ? Math.sign(input.z) : 0;
          hit(a, clamp((a.charge || 0.5) * 0.6 + q * 0.4, 0, 1), aim, kind, q);
        } else if (b.v[1] < 0 && b.p[1] < 1.1) {
          nx.hit = true; R.next = null; S.marker = null;
          if (a.jt < 0 && Math.hypot(a.x - b.p[0], a.z - b.p[2]) < 1.3) freeBall(a);
          else if (S.hook) S.hook("miss", nx);
        }
      }
    }

    /* shield */
    if (b.v[1] < 0 && b.p[1] < 0.45 && inCourt(b.p)) {
      var z = zoneOf(b.p);
      /* the shield stops the other team's ball, and a block touch dropping
         back into the blocker's own zone (block out, the attacker's point) */
      if (z && S.shieldOn[z] && (b.lastTeam !== z || b.lastKind === "block")) { shieldBounce(z); return; }
    }
    /* ground */
    if (b.p[1] <= BALL_R) { b.p[1] = BALL_R; sfx("land"); landed(); b.v[1] = Math.abs(b.v[1]) * 0.35; }
  }

  function aiHit(a) {
    var h = human(), r = Math.random();
    var aim = [-1, 0, 1][(Math.random() * 3) | 0];
    if (a.team === "B" && h.jt >= 0 && Math.abs(h.x) < 1.6) aim = h.z > a.z ? -1 : 1;
    var kind = r < 0.14 ? "roll" : "spike";
    hit(a, rand(0.5, 1), aim, kind, rand(0.6, 1));
  }

  /* ------------------------------------------------------------ fx + camera */
  function stepFx(dt) {
    for (var i = S.fx.length - 1; i >= 0; i--) {
      S.fx[i].t += dt;
      if (S.fx[i].t > S.fx[i].dur) S.fx.splice(i, 1);
    }
    ["A", "B"].forEach(function (k) {
      var target = S.shieldOn[k] ? 1 : 0;
      S.shields[k] += (target - S.shields[k]) * Math.min(1, dt * (target ? 4 : 12));
      S.flash[k] = Math.max(0, S.flash[k] - dt * 1.6);
    });
    S.tint = Math.max(0, S.tint - dt * 2.4);
  }

  function camera(dt) {
    var portrait = R3.W < R3.H;
    if (S.mode === "story" || S.mode === "title" || S.mode === "pick" || S.mode === "end") {
      /* a slow sweep from the near bank, river and city lights behind */
      S.orbit += dt * 0.08;
      var th = Math.sin(S.orbit) * 0.55;
      var dist = portrait ? 27 : 22;
      return { eye: [Math.sin(th) * dist, portrait ? 14 : 9.5, Math.cos(th) * dist], target: [0, 0.4, -1] };
    }
    var bz = S.ball.show ? S.ball.p[2] : 0;
    S.camZ += (bz * 0.3 - S.camZ) * Math.min(1, dt * 2);
    if (portrait) return { eye: [-15.5, 12.5, S.camZ * 0.5], target: [1.5, -1.6, S.camZ * 0.3] };
    return { eye: [-19.2, 8.4, S.camZ], target: [0.8, -0.2, S.camZ * 0.6] };
  }

  /* ------------------------------------------------------------ main loop */
  var last = performance.now();
  var pondScene = null;
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    if (S.paused) { render(0); return; }
    update(dt);
    var h = human();
    meterEl.classList.toggle("show", h.charging);
    meterEl.firstElementChild.style.width = Math.round(clamp(h.chargeT / 0.7, 0, 1) * 100) + "%";
    render(dt);
  }

  function update(dt) {
    S.time += dt;
    if (callTimer > 0) { callTimer -= dt; if (callTimer <= 0) callEl.classList.remove("show"); }
    if (S.hitstop > 0) { S.hitstop -= dt; return; }
    for (var i = S.timers.length - 1; i >= 0; i--) {
      var tm = S.timers[i];
      tm.t -= dt;
      if (tm.t <= 0) { S.timers.splice(i, 1); tm.fn(); }
    }
    readKeys();
    aiTargets();
    updatePlayers(dt);
    stepRally(dt);
    stepFx(dt);
    if (S.storyTick) S.storyTick(dt);
    if (gameEl.getAttribute("data-mode") !== S.mode) gameEl.setAttribute("data-mode", S.mode);
  }

  function render(dt) {
    if (pondScene) { pondScene.time = S.time; R3.render(pondScene); return; }
    R3.render({
      mode: "court", time: S.time, cam: camera(dt || 0),
      players: S.players, ball: S.ball, shields: S.shields, flash: S.flash,
      fx: S.fx, marker: S.marker,
      tint: S.tint > 0 ? "rgba(255,150,60," + (S.tint * 0.22).toFixed(2) + ")" : null
    });
  }

  function resize() {
    var r = gameEl.getBoundingClientRect();
    var asp = r.width / Math.max(1, r.height);
    if (!R3) return;
    if (view === "3d") { R3.resize(Math.round(r.width), Math.round(r.height)); return; }
    /* twice the homepage's pixel density: still pixel art, but sharper */
    if (asp >= 1) R3.resize(Math.min(1040, Math.round(432 * asp)), 432);
    else R3.resize(480, Math.min(1040, Math.round(480 / asp)));
  }
  window.addEventListener("resize", resize);

  /* ------------------------------------------------------------ screens */
  var screens = ["title", "story", "pick", "end", "pause"];
  function showScreen(name) {
    A.music(S.mode === "match" || S.mode === "tut" ? "match" : "story");
    screens.forEach(function (s) { $(s).hidden = s !== name; });
    gameEl.classList.toggle("playing", name === null);
  }

  function resetCourt() {
    clearTimers();
    resetPlayers();
    S.fx.length = 0; S.marker = null; S.hook = null; S.storyTick = null;
    S.forceBlock = null; S.blockerOn = true; S.ai = { A: true, B: true };
    S.awaitServe = null;
    S.ball.show = false; S.ball.live = false;
    newRally(); S.R.phase = "idle";
    setShield("A", true); setShield("B", true);
    S.shields.A = S.shields.B = 1;
    setPrompt(null);
    callEl.classList.remove("show");
    pondScene = null;
  }

  function toTitle() {
    resetCourt();
    S.mode = "title"; S.storyIdx = -1;
    showScreen("title");
    $("hud").hidden = true;
  }

  /* ---- story ---- */
  function showStoryCard(i) {
    S.storyIdx = i;
    $("story-num").textContent = (i + 1) + " / 6";
    $("story-h").textContent = t("story." + (i + 1) + ".h");
    $("story-p").textContent = t("story." + (i + 1));
  }
  function startStory() {
    resetCourt();
    S.mode = "story"; $("hud").hidden = true;
    showScreen("story");
    storyScene(0);
  }
  function storyScene(i) {
    showStoryCard(i);
    clearTimers(); S.storyTick = null; S.hook = null;
    if (i < 2) {
      var st = 0;
      pondScene = { mode: "pond", time: 0, swordY: i === 0 ? 0 : 1, glow: i === 0 ? 0 : 0.2, shieldForm: 0 };
      S.storyTick = function (dt) {
        st += dt;
        if (i === 0) {
          pondScene.swordY = Math.min(1, st / 2.2);
          pondScene.glow = st > 2.2 ? Math.min(0.25, (st - 2.2) * 0.2) : 0;
        } else {
          pondScene.glow = 0.25 + Math.min(0.75, st * 0.25);
          pondScene.shieldForm = clamp((st - 1.2) / 2, 0, 1);
        }
      };
      return;
    }
    pondScene = null;
    resetPlayersForDemo();
    if (i === 2 || i === 3) demoLoop(demoTip, 3.4);
    else if (i === 4) demoLoop(demoBlock, 5.6);
  }
  function resetPlayersForDemo() {
    resetPlayers();
    S.players.forEach(function (p) { p.human = false; });
    S.ai = { A: true, B: true };
    newRally(); S.R.phase = "idle";
    setShield("A", true); setShield("B", true);
  }
  function demoLoop(fn, every) {
    fn();
    later(every, function () { if (S.mode === "story") demoLoop(fn, every); });
  }
  function demoTip() {
    newRally();
    setShield("A", true); setShield("B", true);
    var a = S.players[1];
    a.x = a.tx = -1.6; a.z = a.tz = rand(-1.5, 1.5);
    S.players[2].x = S.players[2].tx = 6.4; S.players[3].x = S.players[3].tx = 6.0;
    S.players.forEach(function (p) { p.frozen = true; });
    S.ball.lastTeam = "A"; S.ball.lastKind = "attack";
    startJump(a, 0.5, 0.6, true);
    later(0.3, function () {
      launch([a.x + 0.2, 2.9, a.z], [rand(1.2, 2.2), BALL_R, rand(-2.5, 2.5)], 1.05);
      S.ball.lastTeam = "A"; S.ball.lastKind = "attack";
    });
  }
  function demoBlock() {
    newRally();
    setShield("A", true); setShield("B", true);
    var A1 = S.players[0], A2 = S.players[1], B1 = S.players[2], B2 = S.players[3];
    S.players.forEach(function (p) { p.frozen = false; });
    A1.x = -2.4; A1.z = -0.4; A2.x = -4.2; A2.z = 1.0;
    B1.x = 0.5; B1.z = 1.0; B2.x = 6.2; B2.z = -1.5;
    A1.frozen = true; B2.frozen = true;
    S.forceBlock = "kill";
    S.ball.show = true;
    S.ball.p = [-2.4, 2.4, -0.4];
    S.R.attacker = A2;
    setAttack(A1, A2, [-1.9, 3.15, 1.0], 1.25);
    S.R.blocker = B1;
    S.hook = function (ev) { if (ev === "point") return true; };
  }

  /* ---- training ---- */
  var tut = { act: 0, n: 0 };
  function startTutorial() {
    resetCourt();
    S.mode = "tut"; showScreen(null); $("hud").hidden = false;
    $("scorebar").classList.add("dim");
    tut.act = 1; tut.n = 0;
    act1();
  }
  function headline(key) { showCall(key); callTimer = 2.2; }

  /* on phones, outline the two halves of the screen until the first touch */
  var guideEl = $("touchguide"), guideTimer = null;
  function showTouchGuide() {
    if (!touchUI) return;
    guideEl.hidden = false;
    clearTimeout(guideTimer);
    guideTimer = setTimeout(function () { guideEl.hidden = true; }, 6000);
  }
  /* and, when the phone is upright, suggest turning it sideways (CSS shows it only in portrait) */
  var rotEl = $("rotatetip"), rotTimer = null;
  function showRotateTip() {
    if (!touchUI) return;
    rotEl.hidden = false;
    clearTimeout(rotTimer);
    rotTimer = setTimeout(function () { rotEl.hidden = true; }, 6000);
  }
  gameEl.addEventListener("touchstart", function () { guideEl.hidden = true; rotEl.hidden = true; }, { passive: true });

  function act1() {
    resetCourt(); S.mode = "tut";
    showTouchGuide(); showRotateTip();
    var h = human(), a2 = S.players[1], b1 = S.players[2], b2 = S.players[3];
    h.x = -6.2; h.z = 0.4; a2.x = a2.tx = -8.4; a2.z = a2.tz = -4.0; a2.frozen = true;
    b1.x = b1.tx = 1.6; b1.z = b1.tz = 0; b2.x = b2.tx = 6.4; b2.z = b2.tz = 1.5;
    b1.frozen = b2.frozen = true;
    S.ai.A = false;
    headline("tut.1.h");
    setPrompt("tut.1.a");
    tut.n = 0;
    later(2.4, act1Tip);
  }
  function act1Tip() {
    newRally();
    setShield("A", true); setShield("B", true);
    var b1 = S.players[2];
    b1.z = b1.tz = rand(-1.5, 1.5);
    startJump(b1, 0.5, 0.6, true);
    later(0.3, function () {
      launch([b1.x - 0.2, 2.9, b1.z], [-rand(1.2, 2.4), BALL_R, rand(-2.5, 2.5)], 1.15);
      S.ball.lastTeam = "B"; S.ball.lastKind = "attack";
      planReceive("A", { kind: "tip" });
    });
    S.hook = function (ev, d) {
      if (ev !== "point") return;
      tut.n++;
      setPrompt("tut.1.b");
      later(2.6, tut.n < 2 ? act1Tip : act1Deep);
      return true;
    };
  }
  function act1Deep(retry) {
    newRally();
    setShield("A", true); setShield("B", true);
    var b1 = S.players[2], h = human();
    setPrompt(retry ? "tut.1.miss" : "tut.1.c");
    startJump(b1, 0.3, 0.5, false);
    var tz = h.z > 0 ? rand(-3, -1.8) : rand(1.8, 3);
    later(0.6, function () {
      launch([b1.x - 0.2, 2.6, b1.z], [-rand(5.4, 7.2), BALL_R, tz], 2.0);
      S.ball.lastTeam = "B"; S.ball.lastKind = "free";
      setShield("B", true);
      planReceive("A", { kind: "free" });
    });
    S.hook = function (ev, pl) {
      if (ev === "dig") {
        S.R.next = null; S.marker = null;
        setPrompt("tut.1.ok");
        later(1.2, function () { S.ball.live = false; S.ball.show = false; S.R.phase = "dead"; });
        later(3.4, act2);
        S.hook = null;
        return;
      }
      if (ev === "point") { later(1.6, function () { act1Deep(true); }); return true; }
    };
  }

  function act2(retry) {
    resetCourt(); S.mode = "tut";
    var h = human(), a2 = S.players[1], b1 = S.players[2], b2 = S.players[3];
    h.x = -4.4; h.z = 1.6; a2.x = a2.tx = -2.4; a2.z = a2.tz = -0.4; a2.frozen = true;
    b1.x = b1.tx = 6.4; b1.z = b1.tz = -2; b2.x = b2.tx = 6.2; b2.z = b2.tz = 2;
    b1.frozen = b2.frozen = true;
    S.ai.A = false; S.ai.B = false;
    if (!retry) { headline("tut.2.h"); showTouchGuide(); }
    setPrompt(retry ? "tut.2.miss" : "tut.2.a");
    S.ball.show = true; S.ball.p = [-2.4, 1.3, -0.1];
    later(retry ? 1.6 : 2.6, function () {
      newRally();
      S.ball.p = [-2.4, 2.4, -0.4];
      a2.pose = "set"; a2.poseT = 0.5;
      S.ball.lastTeam = "A"; S.ball.lastKind = "set";
      setAttack(a2, h, [-1.9, 3.15, 1.2], 1.6);
    });
    S.hook = function (ev, d) {
      if (ev === "jump") setPrompt("tut.2.jump");
      if (ev === "point") {
        if (d.winner === "A") { setPrompt("tut.2.ok"); later(3.2, function () { act3(0); }); }
        else later(1.8, function () { act2(true); });
        return true;
      }
      if (ev === "miss" && d && d.team === "A") { later(0.1, function () { endRally("B", "call.drop", "B"); }); }
    };
  }

  function act3(stage) {
    resetCourt(); S.mode = "tut";
    var h = human(), a2 = S.players[1], b1 = S.players[2], b2 = S.players[3];
    h.x = -4.4; h.z = 1.6; a2.x = a2.tx = -2.4; a2.z = a2.tz = -0.4; a2.frozen = true;
    b1.x = b1.tx = 0.5; b1.z = b1.tz = 1.2; b2.x = b2.tx = 6.2; b2.z = b2.tz = -2;
    b2.frozen = true;
    S.ai.A = false;
    S.forceBlock = stage === 0 ? "kill" : "aim";
    if (stage === 0) headline("tut.3.h");
    setPrompt(stage === 0 ? "tut.3.a" : stage === 1 ? "tut.3.b" : "tut.3.again");
    S.ball.show = true; S.ball.p = [-2.4, 1.3, -0.1];
    later(2.6, function () {
      newRally();
      S.ball.p = [-2.4, 2.4, -0.4];
      a2.pose = "set"; a2.poseT = 0.5;
      S.ball.lastTeam = "A"; S.ball.lastKind = "set";
      setAttack(a2, h, [-1.9, 3.15, 1.2], 1.6);
      S.R.blocker = b1;
    });
    S.hook = function (ev, d) {
      if (ev === "jump") setPrompt(null);
      if (ev === "point") {
        if (d.key === "call.blockIn") {
          setPrompt("tut.3.blocked");
          later(3.4, function () { act3(stage === 0 ? 1 : 2); });
        } else if (d.winner === "A") {
          setPrompt("tut.3.ok");
          later(3.6, function () { headline("tut.done"); later(1.6, function () { pick(); }); });
        } else later(1.8, function () { act3(Math.max(1, stage)); });
        return true;
      }
      if (ev === "miss" && d && d.team === "A") { later(0.1, function () { endRally("B", "call.drop", "B"); }); }
    };
  }

  /* ---- match ---- */
  function pick() {
    resetCourt();
    S.mode = "pick"; $("hud").hidden = true;
    showScreen("pick");
  }
  function startMatch(target) {
    resetCourt();
    S.mode = "match"; S.target = target;
    S.score = { A: 0, B: 0 }; S.serving = "A"; S.srvIdx = { A: 0, B: 0 };
    $("scorebar").classList.remove("dim");
    $("target").textContent = target;
    syncScore(); syncShieldHud();
    showScreen(null); $("hud").hidden = false;
    showRotateTip();
    S.hook = function (ev, d) {
      if (ev === "miss") { /* nobody got there: the ball just keeps falling */ }
    };
    later(0.6, prepareServe);
  }
  function endMatch(winner) {
    S.mode = "end";
    $("hud").hidden = true;
    $("end-h").textContent = t(winner === "A" ? "end.win" : "end.lose");
    $("end-score").textContent = S.score.A + " : " + S.score.B;
    showScreen("end");
  }
  function togglePause() {
    S.paused = !S.paused;
    showScreen(S.paused ? "pause" : null);
  }

  /* ------------------------------------------------------------ wiring */
  $("btn-lang").addEventListener("click", function () { lang = lang === "zh" ? "en" : "zh"; applyLang(); });
  $("btn-story").addEventListener("click", startStory);
  $("btn-tut").addEventListener("click", startTutorial);
  $("btn-match").addEventListener("click", pick);
  $("story-next").addEventListener("click", function () {
    if (S.storyIdx < 5) storyScene(S.storyIdx + 1);
    else startTutorial();
  });
  $("story-skip").addEventListener("click", startTutorial);
  $("story-back").addEventListener("click", function () {
    if (S.storyIdx > 0) storyScene(S.storyIdx - 1);
    else toTitle();
  });
  $("btn-15").addEventListener("click", function () { startMatch(15); });
  $("btn-25").addEventListener("click", function () { startMatch(25); });
  $("btn-pick-back").addEventListener("click", toTitle);
  $("btn-again").addEventListener("click", pick);
  $("btn-pause").addEventListener("click", function () { if (S.mode === "match" || S.mode === "tut") togglePause(); });
  $("btn-resume").addEventListener("click", togglePause);
  $("btn-quit").addEventListener("click", function () { S.paused = false; toTitle(); });
  $("btn-skip-tut").addEventListener("click", function () { if (S.mode === "tut") pick(); });

  function syncMute() { $("btn-sound").textContent = t(A.isMuted() ? "ui.soundOff" : "ui.soundOn"); }
  $("btn-sound").addEventListener("click", function () { A.setMuted(!A.isMuted()); syncMute(); A.play("ui"); });
  $("btn-view").addEventListener("click", function () {
    var next = view === "3d" ? "pixel" : "3d";
    try { localStorage.setItem("bbg-view", next); } catch (e) {}
    location.search = "?view=" + next;
  });

  function boot() {
    if (view === "3d" && window.BBEngine3) R3 = window.BBEngine3.create(canvas);
    if (!R3) { view = "pixel"; R3 = E.create(canvas); }   /* no WebGL: fall back */
    canvas.classList.toggle("smooth", view === "3d");
    $("btn-view").textContent = t(view === "3d" ? "ui.viewPixel" : "ui.view3d");
    resize();
    toTitle();
    requestAnimationFrame(frame);
  }
  document.body.classList.toggle("touch", touchUI);
  applyLang();
  if (view === "3d") {
    /* load three.js only when the 3D view is wanted */
    var s1 = document.createElement("script");
    s1.src = "vendor/three-0.160.1.min.js";
    s1.onload = function () {
      var s2 = document.createElement("script");
      s2.src = "js/engine3.js"; s2.onload = boot; s2.onerror = boot;
      document.head.appendChild(s2);
    };
    s1.onerror = boot;
    document.head.appendChild(s1);
  } else boot();

  /* for automated checks */
  window.BBGame = { S: S, tick: function (sec) { S.quiet = true; for (var k = 0; k < sec * 60; k++) update(1 / 60); S.quiet = false; render(0); }, startMatch: startMatch, startTutorial: startTutorial, startStory: startStory, storyScene: storyScene, pick: pick };
})();
