/* =============================================================
   鬥牛盾 Bulleyball Shield — sound
   Every effect is synthesised with the Web Audio API, so there
   are no sound files to download or license. Background music,
   when there is some, is a looping <audio> file per scene.
   Browsers only allow sound after the player has tapped or
   pressed a key, so the context is created on the first input.
   ============================================================= */
(function () {
  "use strict";
  var ctx = null, master = null, noiseBuf = null;
  var muted = false;
  try { muted = localStorage.getItem("bbg-mute") === "1"; } catch (e) {}
  var tracks = {}, current = null, wantTrack = null;

  function unlock() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.55;
      master.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === "suspended") ctx.resume();
    if (wantTrack) music(wantTrack);
  }
  ["pointerdown", "keydown", "touchstart"].forEach(function (ev) {
    window.addEventListener(ev, unlock, { passive: true });
  });

  /* ---------- building blocks ---------- */
  function env(g, t0, a, peak, dec) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + dec);
  }
  function tone(type, f0, f1, dur, vol, delay) {
    if (!ctx || muted) return;
    var t0 = ctx.currentTime + (delay || 0);
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    env(g, t0, 0.005, vol, dur);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  function noise(filterType, f0, f1, q, dur, vol, delay) {
    if (!ctx || muted) return;
    var t0 = ctx.currentTime + (delay || 0);
    var s = ctx.createBufferSource(); s.buffer = noiseBuf;
    var f = ctx.createBiquadFilter(); f.type = filterType; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    var g = ctx.createGain();
    env(g, t0, 0.004, vol, dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t0, Math.random() * 0.5); s.stop(t0 + dur + 0.05);
  }

  /* ---------- the effects ---------- */
  var SFX = {
    bump: function () { tone("sine", 210, 120, 0.12, 0.5); noise("lowpass", 700, 300, 0.7, 0.07, 0.35); },
    set: function () { tone("sine", 300, 220, 0.1, 0.35); noise("lowpass", 1200, 500, 0.7, 0.05, 0.2); },
    spike: function () { tone("sine", 160, 60, 0.18, 0.7); noise("bandpass", 2200, 900, 0.9, 0.12, 0.7); },
    serve: function () { tone("sine", 190, 90, 0.14, 0.5); noise("bandpass", 1800, 800, 0.9, 0.09, 0.45); },
    /* drawing the sword: a metallic ring */
    sword: function () {
      noise("highpass", 1500, 7000, 0.8, 0.28, 0.22);
      tone("triangle", 1180, 2350, 0.35, 0.12);
      tone("sine", 3520, 3520, 0.5, 0.05, 0.05);
    },
    /* the shield shattering: glassy tinkles */
    shatter: function () {
      for (var i = 0; i < 6; i++) tone("sine", 1800 + Math.random() * 2600, 1500, 0.22, 0.06, i * 0.03);
      noise("highpass", 4000, 3000, 0.5, 0.18, 0.1);
    },
    shieldUp: function () { tone("sine", 330, 660, 0.35, 0.05); },
    /* a ball bouncing off the shield: a water drop and a chime */
    bounce: function () {
      tone("sine", 900, 380, 0.16, 0.45);
      tone("triangle", 1320, 1320, 0.6, 0.12, 0.04);
      tone("triangle", 1980, 1980, 0.5, 0.07, 0.09);
    },
    /* a kill block: deep impact */
    block: function () {
      tone("sine", 110, 38, 0.45, 0.9);
      noise("lowpass", 900, 120, 0.8, 0.35, 0.6);
      tone("square", 70, 50, 0.12, 0.08);
    },
    crack: function () { noise("bandpass", 600, 200, 1.2, 0.3, 0.6); tone("sine", 80, 40, 0.3, 0.4); },
    net: function () { noise("lowpass", 500, 200, 0.6, 0.2, 0.4); },
    land: function () { tone("sine", 140, 70, 0.1, 0.35); noise("lowpass", 600, 200, 0.6, 0.06, 0.25); },
    whistle: function () {
      if (!ctx || muted) return;
      var t0 = ctx.currentTime + 0.05;
      var o = ctx.createOscillator(), lfo = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
      o.type = "sine"; o.frequency.value = 2900;
      lfo.frequency.value = 28; lg.gain.value = 120;
      lfo.connect(lg); lg.connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.02);
      g.gain.setValueAtTime(0.12, t0 + 0.32);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.4);
      o.connect(g); g.connect(master);
      o.start(t0); lfo.start(t0); o.stop(t0 + 0.45); lfo.stop(t0 + 0.45);
    },
    win: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone("square", f, f, 0.12, 0.06, 0.45 + i * 0.08); }); },
    lose: function () { [392, 330, 262].forEach(function (f, i) { tone("triangle", f, f, 0.16, 0.08, 0.45 + i * 0.1); }); },
    ui: function () { tone("square", 880, 880, 0.04, 0.04); }
  };

  /* ---------- music ---------- */
  function music(name) {
    wantTrack = name;
    var src = window.BBG_MUSIC && window.BBG_MUSIC[name];
    if (current && current !== tracks[name]) { current.pause(); }
    if (!src || muted || !ctx) { current = null; return; }
    var a = tracks[name];
    if (!a) {
      a = new Audio(src); a.loop = true; a.volume = 0.45; a.preload = "auto";
      tracks[name] = a;
    }
    current = a;
    var p = a.play();
    if (p && p.catch) p.catch(function () {});
  }

  window.BBAudio = {
    play: function (name) { if (SFX[name]) SFX[name](); },
    music: music,
    isMuted: function () { return muted; },
    setMuted: function (m) {
      muted = !!m;
      try { localStorage.setItem("bbg-mute", muted ? "1" : "0"); } catch (e) {}
      if (master) master.gain.value = muted ? 0 : 0.55;
      if (muted && current) current.pause();
      else if (!muted && wantTrack) music(wantTrack);
    }
  };
})();
