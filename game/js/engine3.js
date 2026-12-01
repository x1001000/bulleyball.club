/* =============================================================
   鬥牛盾 Bulleyball Shield — real 3D renderer (three.js / WebGL)
   A drop-in alternative to engine.js: same create / resize /
   render(scene) interface, so game.js (rules, AI, input, story)
   does not change. Picked with ?view=3d, or the toggle button.
   three.js is vendored in game/vendor so the page makes no
   extra network requests and the version never shifts under us.
   ============================================================= */
(function () {
  "use strict";
  var T = window.THREE;
  if (!T) return;

  var CX = 9, CZ = 4.5, ZONE = 3, NET_TOP = 2.43, NET_BOT = 1.43;
  var ORANGE = 0xff7a35, YELLOW = 0xffc02b, BLUE = 0x5fa2ff;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function std(color, opts) {
    var o = { color: color, roughness: 0.75, metalness: 0.0 };
    for (var k in opts) o[k] = opts[k];
    return new T.MeshStandardMaterial(o);
  }
  function glowMat(color, opacity) {
    return new T.MeshBasicMaterial({
      color: color, transparent: true, opacity: opacity, blending: T.AdditiveBlending,
      depthWrite: false, side: T.DoubleSide
    });
  }
  function radialTexture(inner, outer) {
    var c = document.createElement("canvas"); c.width = c.height = 128;
    var g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, inner); gr.addColorStop(1, outer);
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    var tx = new T.CanvasTexture(c); tx.colorSpace = T.SRGBColorSpace;
    return tx;
  }
  function addBox(parent, size, pos, mat, shadow) {
    var m = new T.Mesh(new T.BoxGeometry(size[0], size[1], size[2]), mat);
    m.position.set(pos[0], pos[1], pos[2]);
    if (shadow) { m.castShadow = true; m.receiveShadow = true; }
    parent.add(m);
    return m;
  }

  /* ---------------------------------------------------------- player rig */
  function Player(scene, team) {
    var col = team === "A" ? 0xe8662a : 0x3f7fd8;
    var shirt = std(col, { roughness: 0.6 });
    var shorts = std(team === "A" ? 0x2a1a22 : 0x18203a);
    var skin = std(0xd6a684, { roughness: 0.55 });
    var hair = std(0x1e1820);
    var shoe = std(0xf2f2f2);
    var root = new T.Group();
    var body = new T.Group(); root.add(body);
    function cap(r, len, mat) {
      var m = new T.Mesh(new T.CapsuleGeometry(r, len, 6, 12), mat);
      m.castShadow = true; return m;
    }
    /* legs pivot at the hips */
    this.legs = [];
    for (var i = 0; i < 2; i++) {
      var hip = new T.Group(); hip.position.set(i ? 0.12 : -0.12, 0.86, 0);
      var thigh = cap(0.085, 0.36, shorts); thigh.position.y = -0.22; hip.add(thigh);
      var shin = cap(0.07, 0.38, skin); shin.position.y = -0.6; hip.add(shin);
      var sh = new T.Mesh(new T.BoxGeometry(0.15, 0.1, 0.28), shoe); sh.position.set(0, -0.83, 0.05); sh.castShadow = true; hip.add(sh);
      body.add(hip); this.legs.push(hip);
    }
    var torso = cap(0.21, 0.42, shirt); torso.position.y = 1.2; torso.scale.set(1.05, 1, 0.7); body.add(torso);
    var num = new T.Mesh(new T.PlaneGeometry(0.18, 0.18), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }));
    num.position.set(0, 1.25, -0.15); num.rotation.y = Math.PI; body.add(num);
    var neck = cap(0.06, 0.06, skin); neck.position.y = 1.55; body.add(neck);
    var head = new T.Mesh(new T.SphereGeometry(0.15, 18, 14), skin); head.position.y = 1.72; head.castShadow = true; body.add(head);
    var hr = new T.Mesh(new T.SphereGeometry(0.158, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hair);
    hr.position.y = 1.735; hr.rotation.x = -0.25; body.add(hr);
    /* arms pivot at the shoulders */
    this.arms = [];
    for (i = 0; i < 2; i++) {
      var sho = new T.Group(); sho.position.set(i ? 0.29 : -0.29, 1.43, 0);
      var up = cap(0.06, 0.26, shirt); up.position.y = -0.15; sho.add(up);
      var lo = cap(0.052, 0.26, skin); lo.position.y = -0.44; sho.add(lo);
      body.add(sho); this.arms.push(sho);
    }
    /* the sword of light, held in the hitting (right) hand */
    var sw = new T.Group();
    var blade = new T.Mesh(new T.BoxGeometry(0.06, 1.2, 0.06), new T.MeshBasicMaterial({ color: 0xfff2c0 }));
    blade.position.y = -0.62 - 0.6; sw.add(blade);
    var aura = new T.Mesh(new T.BoxGeometry(0.22, 1.32, 0.22), glowMat(YELLOW, 0.45));
    aura.position.y = -0.62 - 0.6; sw.add(aura);
    this.arms[1].add(sw); this.sword = sw;
    /* the ring under the human player */
    var ring = new T.Mesh(new T.RingGeometry(0.5, 0.62, 40), glowMat(YELLOW, 0.8));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; root.add(ring);
    this.ring = ring;
    this.root = root; this.body = body;
    scene.add(root);
  }
  Player.prototype.update = function (pl, time) {
    this.root.position.set(pl.x, 0, pl.z);
    this.body.position.y = pl.y - (pl.crouch || 0) * 0.12;
    this.body.rotation.y = pl.yaw;
    var speed = clamp(pl.speed || 0, 0, 6);
    var step = Math.sin(time * 11 + (pl.seed || 0)) * speed * 0.08;
    var cr = (pl.crouch || 0) * 0.5;
    this.legs[0].rotation.x = -(step + cr);
    this.legs[1].rotation.x = -(-step + cr);
    var armL = pl.armL !== undefined ? pl.armL : pl.arm;
    this.arms[0].rotation.x = -(armL + 0.06);
    this.arms[1].rotation.x = -(pl.arm - 0.06);
    this.sword.visible = pl.sword > 0.05;
    this.sword.scale.set(1, Math.max(0.05, pl.sword), 1);
    this.ring.visible = !!pl.human;
    if (pl.human) this.ring.material.opacity = 0.55 + 0.3 * Math.sin(time * 6);
  };

  /* ---------------------------------------------------------- renderer */
  function Renderer(canvas) {
    var r = new T.WebGLRenderer({ canvas: canvas, antialias: true });
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.PCFSoftShadowMap;
    r.toneMapping = T.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.15;
    this.r = r;
    this.canvas = canvas;
    this.camera = new T.PerspectiveCamera(44, 16 / 9, 0.2, 400);
    this.court = this.buildCourt();
    this.pond = this.buildPond();
    this.W = 16; this.H = 9;
  }

  Renderer.prototype.resize = function (w, h) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = w; this.H = h;
    this.r.setPixelRatio(dpr);
    this.r.setSize(w, h, false);
    this.camera.aspect = w / h;
    /* same framing rule as the pixel renderer: keep a similar
       horizontal view in portrait so the court is not cropped */
    var vf = 44 * Math.PI / 180;
    if (h > w / 1.25) vf = 2 * Math.atan(Math.tan(vf / 2) * h / (w / 1.25));
    this.camera.fov = vf * 180 / Math.PI;
    this.camera.updateProjectionMatrix();
  };

  Renderer.prototype.skyAndStars = function (scene, seed) {
    var c = document.createElement("canvas"); c.width = 4; c.height = 256;
    var g = c.getContext("2d"), gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, "#04051a"); gr.addColorStop(0.55, "#121a48"); gr.addColorStop(1, "#24306a");
    g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
    var tx = new T.CanvasTexture(c); tx.colorSpace = T.SRGBColorSpace;
    scene.background = tx;
    var rnd = mulberry32(seed), pts = [];
    for (var i = 0; i < 500; i++) {
      var th = rnd() * Math.PI * 2, ph = rnd() * 0.5 + 0.05;
      pts.push(Math.cos(th) * Math.cos(ph) * 180, Math.sin(ph) * 180, Math.sin(th) * Math.cos(ph) * 180);
    }
    var geo = new T.BufferGeometry(); geo.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
    var stars = new T.Points(geo, new T.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.8 }));
    scene.add(stars);
    scene.fog = new T.Fog(0x0e1336, 45, 150);
  };

  Renderer.prototype.hills = function (scene, z, color) {
    var rnd = mulberry32(19620101);
    var mat = std(color, { roughness: 1 });
    for (var i = 0; i < 9; i++) {
      var h = 10 + rnd() * 16, w = 22 + rnd() * 18;
      var m = new T.Mesh(new T.ConeGeometry(w, h, 7), mat);
      m.position.set(-80 + i * 20 + rnd() * 8, h / 2 - 1, z - rnd() * 10);
      m.scale.z = 0.4;
      scene.add(m);
    }
  };

  Renderer.prototype.buildCourt = function () {
    var s = new T.Scene(), i;
    this.skyAndStars(s, 7);
    /* lights: moonlight + four floodlights */
    s.add(new T.HemisphereLight(0x8090ff, 0x202030, 0.55));
    var key = new T.DirectionalLight(0xfff0dd, 1.9);
    key.position.set(-6, 22, 9);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    var sc = key.shadow.camera; sc.left = -14; sc.right = 14; sc.top = 10; sc.bottom = -10; sc.near = 1; sc.far = 60;
    key.shadow.bias = -0.0004;
    s.add(key);
    var masts = [[-11.8, -7.6], [-11.8, 7.6], [11.8, -7.6], [11.8, 7.6]];
    var post = std(0x2a2c40, { metalness: 0.4, roughness: 0.5 });
    var glowTex = radialTexture("rgba(255,230,170,0.9)", "rgba(255,230,170,0)");
    for (i = 0; i < 4; i++) {
      var m = masts[i];
      addBox(s, [0.25, 8.2, 0.25], [m[0], 4.1, m[1]], post);
      addBox(s, [1.5, 0.5, 0.8], [m[0], 8.5, m[1]], new T.MeshBasicMaterial({ color: 0xfff1c8 }));
      var pl = new T.PointLight(0xffe2b0, 0.6, 40, 0); pl.position.set(m[0], 8, m[1]); s.add(pl);
      var spr = new T.Sprite(new T.SpriteMaterial({ map: glowTex, blending: T.AdditiveBlending, depthWrite: false, transparent: true }));
      spr.position.set(m[0], 8.5, m[1]); spr.scale.set(6, 6, 1); s.add(spr);
    }

    /* ground, river, far bank */
    var grass = new T.Mesh(new T.PlaneGeometry(200, 60), std(0x1c2a3c, { roughness: 1 }));
    grass.rotation.x = -Math.PI / 2; grass.position.set(0, -0.01, 16); grass.receiveShadow = true; s.add(grass);
    var river = new T.Mesh(new T.PlaneGeometry(220, 14), std(0x0b1838, { roughness: 0.15, metalness: 0.6 }));
    river.rotation.x = -Math.PI / 2; river.position.set(0, -0.15, -19.5); s.add(river);
    this.riverGlints = [];
    for (i = 0; i < 18; i++) {
      var gl = new T.Mesh(new T.PlaneGeometry(2.6, 0.12), glowMat(0x6a8cff, 0.35));
      gl.rotation.x = -Math.PI / 2; gl.position.set(-60 + i * 7, -0.12, -15 - (i * 5.3 % 9)); s.add(gl);
      this.riverGlints.push(gl);
    }
    var bank = new T.Mesh(new T.PlaneGeometry(220, 40), std(0x141a2c, { roughness: 1 }));
    bank.rotation.x = -Math.PI / 2; bank.position.set(0, -0.05, -46); s.add(bank);
    var rnd = mulberry32(42), winMat = new T.MeshBasicMaterial({ color: 0xffd27a });
    for (i = 0; i < 26; i++) {
      var bw = 3 + rnd() * 5, bh = 3 + rnd() * 14, bx = -70 + i * 5.6 + rnd() * 2;
      addBox(s, [bw, bh, 3], [bx, bh / 2, -32 - rnd() * 6], std(0x1a2038, { roughness: 0.9 }));
      for (var j = 0; j < 6; j++) {
        if (rnd() < 0.4) continue;
        addBox(s, [0.5, 0.7, 0.05], [bx - bw / 2 + 0.6 + rnd() * (bw - 1.2), 1 + rnd() * (bh - 2), -30.4], winMat);
      }
    }
    this.hills(s, -70, 0x10162c);

    /* court */
    var surround = new T.Mesh(new T.PlaneGeometry(CX * 2 + 3.2, CZ * 2 + 3.2), std(0x7a3e34, { roughness: 0.85 }));
    surround.rotation.x = -Math.PI / 2; surround.receiveShadow = true; s.add(surround);
    var floor = new T.Mesh(new T.PlaneGeometry(CX * 2, CZ * 2), std(0x9a5040, { roughness: 0.7 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = 0.005; floor.receiveShadow = true; s.add(floor);
    for (i = -1; i <= 1; i += 2) {
      var zf = new T.Mesh(new T.PlaneGeometry(ZONE, CZ * 2), std(0x6a3030, { roughness: 0.7 }));
      zf.rotation.x = -Math.PI / 2; zf.position.set(i * ZONE / 2, 0.008, 0); zf.receiveShadow = true; s.add(zf);
    }
    var lineMat = std(0xf4f2ff, { roughness: 0.5, emissive: 0x333344 });
    var lw = 0.06;
    [[0, -CZ, CX * 2 + lw, lw], [0, CZ, CX * 2 + lw, lw], [-CX, 0, lw, CZ * 2], [CX, 0, lw, CZ * 2], [0, 0, lw, CZ * 2]].forEach(function (l) {
      var m = new T.Mesh(new T.PlaneGeometry(l[2], l[3]), lineMat);
      m.rotation.x = -Math.PI / 2; m.position.set(l[0], 0.012, l[1]); m.receiveShadow = true; s.add(m);
    });
    this.threeLines = {};
    for (i = -1; i <= 1; i += 2) {
      var tl = new T.Mesh(new T.PlaneGeometry(lw * 1.4, CZ * 2), new T.MeshBasicMaterial({ color: 0xffffff }));
      tl.rotation.x = -Math.PI / 2; tl.position.set(i * ZONE, 0.013, 0); s.add(tl);
      this.threeLines[i < 0 ? "A" : "B"] = tl;
    }

    /* the shields */
    this.shields = {};
    var self = this;
    ["A", "B"].forEach(function (team) {
      var sd = team === "A" ? -1 : 1, g = new T.Group();
      var plane = new T.Mesh(new T.PlaneGeometry(ZONE, CZ * 2), glowMat(ORANGE, 0.3));
      plane.rotation.x = -Math.PI / 2; plane.position.set(sd * ZONE / 2, 0.02, 0); g.add(plane);
      var bands = [];
      for (var k = 0; k < 3; k++) {
        var b = new T.Mesh(new T.PlaneGeometry(0.14, CZ * 2), glowMat(0xffd08a, 0.3));
        b.rotation.x = -Math.PI / 2; b.position.y = 0.022; g.add(b); bands.push(b);
      }
      var wall = new T.Mesh(new T.PlaneGeometry(CZ * 2, 1), glowMat(ORANGE, 0.22));
      wall.rotation.y = Math.PI / 2; wall.position.set(sd * ZONE, 0.5, 0); g.add(wall);
      var dome = new T.Mesh(new T.PlaneGeometry(ZONE, CZ * 2), glowMat(ORANGE, 0.08));
      dome.rotation.x = -Math.PI / 2; dome.position.set(sd * ZONE / 2, 0.55, 0); g.add(dome);
      s.add(g);
      self.shields[team] = { g: g, plane: plane, bands: bands, wall: wall, dome: dome, sd: sd };
    });

    /* net */
    addBox(s, [0.12, 2.6, 0.12], [0, 1.3, -CZ - 0.55], post, true);
    addBox(s, [0.12, 2.6, 0.12], [0, 1.3, CZ + 0.55], post, true);
    addBox(s, [0.04, 0.08, CZ * 2 + 1], [0, NET_TOP - 0.04, 0], std(0xf4f4f8), true);
    addBox(s, [0.03, 0.05, CZ * 2 + 1], [0, NET_BOT, 0], std(0xf4f4f8));
    var nc = document.createElement("canvas"); nc.width = 512; nc.height = 64;
    var ng = nc.getContext("2d"); ng.strokeStyle = "rgba(235,235,250,0.85)"; ng.lineWidth = 2;
    for (i = 0; i <= 512; i += 10) { ng.beginPath(); ng.moveTo(i, 0); ng.lineTo(i, 64); ng.stroke(); }
    for (i = 0; i <= 64; i += 10) { ng.beginPath(); ng.moveTo(0, i); ng.lineTo(512, i); ng.stroke(); }
    var ntx = new T.CanvasTexture(nc);
    var net = new T.Mesh(new T.PlaneGeometry(CZ * 2 + 1, NET_TOP - NET_BOT - 0.06),
      new T.MeshBasicMaterial({ map: ntx, transparent: true, side: T.DoubleSide, depthWrite: false }));
    net.rotation.y = Math.PI / 2; net.position.set(0, (NET_TOP + NET_BOT) / 2 - 0.03, 0); s.add(net);
    var antMat = new T.MeshBasicMaterial({ color: 0xf04040 });
    addBox(s, [0.05, 1.6, 0.05], [0, NET_TOP + 0.35, -CZ], antMat);
    addBox(s, [0.05, 1.6, 0.05], [0, NET_TOP + 0.35, CZ], antMat);

    /* ball */
    var bc = document.createElement("canvas"); bc.width = 256; bc.height = 128;
    var bg = bc.getContext("2d");
    bg.fillStyle = "#ffc02b"; bg.fillRect(0, 0, 256, 128);
    bg.fillStyle = "#3f7fd8"; bg.fillRect(0, 40, 256, 18);
    bg.fillStyle = "#ffffff"; bg.fillRect(0, 76, 256, 18);
    var btx = new T.CanvasTexture(bc); btx.colorSpace = T.SRGBColorSpace;
    this.ball = new T.Mesh(new T.SphereGeometry(0.21, 28, 20), std(0xffffff, { map: btx, roughness: 0.45 }));
    this.ball.castShadow = true; s.add(this.ball);
    var bglow = new T.Sprite(new T.SpriteMaterial({ map: radialTexture("rgba(255,200,80,0.5)", "rgba(255,200,80,0)"), blending: T.AdditiveBlending, depthWrite: false, transparent: true }));
    bglow.scale.set(1.2, 1.2, 1); this.ball.add(bglow);

    /* marker ring */
    this.marker = new T.Group();
    var mr = new T.Mesh(new T.RingGeometry(0.48, 0.6, 40), glowMat(YELLOW, 0.9)); mr.rotation.x = -Math.PI / 2;
    var md = new T.Mesh(new T.CircleGeometry(0.16, 20), glowMat(YELLOW, 0.9)); md.rotation.x = -Math.PI / 2;
    this.marker.add(mr); this.marker.add(md); this.marker.position.y = 0.03; s.add(this.marker);

    /* fx pools */
    this.fxGroup = new T.Group(); s.add(this.fxGroup);
    this.ripples = []; this.shards = []; this.cracks = [];
    for (i = 0; i < 12; i++) {
      var rp = new T.Mesh(new T.RingGeometry(0.9, 1, 48), glowMat(YELLOW, 0)); rp.rotation.x = -Math.PI / 2; rp.visible = false;
      this.fxGroup.add(rp); this.ripples.push(rp);
    }
    for (i = 0; i < 48; i++) {
      var sh = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial({ color: ORANGE, transparent: true }));
      sh.visible = false; this.fxGroup.add(sh); this.shards.push(sh);
    }
    for (i = 0; i < 3; i++) {
      var cr = new T.Mesh(new T.PlaneGeometry(4.4, 4.4), new T.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      cr.rotation.x = -Math.PI / 2; cr.position.y = 0.025; cr.visible = false; this.fxGroup.add(cr); this.cracks.push(cr);
    }
    this.crackTex = {};

    /* hit-stop tint: a sheet just in front of the camera */
    this.tint = new T.Mesh(new T.PlaneGeometry(4, 4), new T.MeshBasicMaterial({ color: 0xff9a40, transparent: true, opacity: 0, depthTest: false, depthWrite: false }));
    this.tint.position.z = -0.5; this.tint.renderOrder = 999;
    this.camera.add(this.tint); s.add(this.camera);

    this.players = [];
    this.scene = s;
    return s;
  };

  Renderer.prototype.crackTexture = function (seed) {
    if (this.crackTex[seed]) return this.crackTex[seed];
    var c = document.createElement("canvas"); c.width = c.height = 256;
    var g = c.getContext("2d"), rnd = mulberry32(seed);
    g.lineCap = "round";
    for (var pass = 0; pass < 2; pass++) {
      var r2 = mulberry32(seed);
      g.strokeStyle = pass ? "rgba(255,170,70,0.95)" : "rgba(10,6,12,0.95)";
      g.lineWidth = pass ? 2 : 6;
      for (var i = 0; i < 10; i++) {
        var a = r2() * Math.PI * 2, len = 40 + r2() * 80, x = 128, y = 128;
        g.beginPath(); g.moveTo(x, y);
        for (var k = 0; k < 4; k++) {
          a += (r2() - 0.5) * 0.8; x += Math.cos(a) * len / 4; y += Math.sin(a) * len / 4;
          g.lineTo(x, y);
        }
        g.stroke();
      }
    }
    var tx = new T.CanvasTexture(c); tx.colorSpace = T.SRGBColorSpace;
    this.crackTex[seed] = tx;
    return tx;
  };

  Renderer.prototype.updateFx = function (fx) {
    var ri = 0, si = 0, ci = 0, i, k;
    for (i = 0; i < fx.length; i++) {
      var f = fx[i], u = clamp(f.t / f.dur, 0, 1);
      if (f.type === "ripple") {
        for (k = 0; k < 3 && ri < this.ripples.length; k++) {
          var uu = u - k * 0.18;
          if (uu <= 0 || uu >= 1) continue;
          var rp = this.ripples[ri++];
          rp.visible = true; rp.position.set(f.x, 0.035 + k * 0.002, f.z);
          var sc = 0.3 + uu * 2.6; rp.scale.set(sc, sc, sc);
          rp.material.opacity = (1 - uu) * 0.9;
        }
      } else if (f.type === "shard" && si < this.shards.length) {
        var sh = this.shards[si++];
        var y = Math.max(0.05, f.p[1] + f.v[1] * f.t - 4.9 * f.t * f.t);
        sh.visible = true;
        sh.position.set(f.p[0] + f.v[0] * f.t, y, f.p[2] + f.v[2] * f.t);
        sh.scale.set(f.s, f.s, f.s);
        sh.rotation.set(f.t * 5, f.t * 7, 0);
        sh.material.color.setRGB(f.col[0] / 255, f.col[1] / 255, f.col[2] / 255, T.SRGBColorSpace);
        sh.material.opacity = 1 - u;
      } else if (f.type === "crack" && ci < this.cracks.length) {
        var cr = this.cracks[ci++];
        cr.visible = true; cr.position.set(f.x, 0.025, f.z);
        cr.material.map = this.crackTexture(f.seed); cr.material.needsUpdate = true;
        var s = Math.min(1, f.t * 8); cr.scale.set(s, s, s);
        cr.material.opacity = 1 - u * u;
      }
    }
    for (; ri < this.ripples.length; ri++) this.ripples[ri].visible = false;
    for (; si < this.shards.length; si++) this.shards[si].visible = false;
    for (; ci < this.cracks.length; ci++) this.cracks[ci].visible = false;
  };

  Renderer.prototype.renderCourt = function (sc) {
    var i, s = this.scene, time = sc.time;
    while (this.players.length < sc.players.length) this.players.push(new Player(s, sc.players[this.players.length].team));
    for (i = 0; i < sc.players.length; i++) this.players[i].update(sc.players[i], time);

    var sh = sc.shields || { A: 1, B: 1 };
    for (var team in this.shields) {
      var o = this.shields[team], lv = sh[team], fl = (sc.flash && sc.flash[team]) || 0;
      var pulse = 0.8 + 0.2 * Math.sin(time * 3.2);
      o.plane.material.opacity = clamp(lv * 0.34 * pulse + fl * 0.45, 0, 0.9);
      o.dome.material.opacity = lv * 0.07 + fl * 0.15;
      o.wall.scale.y = Math.max(0.001, lv); o.wall.position.y = 0.5 * lv;
      o.wall.material.opacity = lv * 0.22;
      for (var k = 0; k < 3; k++) {
        var u = (time * 0.35 + k / 3) % 1;
        o.bands[k].position.x = o.sd * u * ZONE;
        o.bands[k].material.opacity = lv * 0.4 * Math.sin(u * Math.PI);
      }
      this.threeLines[team].material.color.setHex(lv > 0.5 ? 0xffb070 : 0xffffff);
      o.g.visible = lv > 0.01 || fl > 0.01;
    }
    for (i = 0; i < this.riverGlints.length; i++) {
      var g = this.riverGlints[i];
      g.position.x = ((i * 7 + time * 0.8) % 126) - 63;
    }

    var b = sc.ball;
    this.ball.visible = !!(b && b.show);
    if (this.ball.visible) {
      this.ball.position.set(b.p[0], b.p[1], b.p[2]);
      this.ball.rotation.x += 0.12; this.ball.rotation.z += 0.05;
    }
    this.marker.visible = !!sc.marker;
    if (sc.marker) {
      this.marker.position.set(sc.marker.x, 0.03, sc.marker.z);
      var ms = 1 + 0.1 * Math.sin(time * 8); this.marker.scale.set(ms, 1, ms);
    }
    this.updateFx(sc.fx || []);
    var m = sc.tint && /,([\d.]+)\)$/.exec(sc.tint);
    this.tint.material.opacity = m ? parseFloat(m[1]) : 0;

    var c = sc.cam;
    this.camera.position.set(c.eye[0], c.eye[1], c.eye[2]);
    this.camera.lookAt(c.target[0], c.target[1], c.target[2]);
    this.r.render(s, this.camera);
  };

  /* ---------------------------------------------------------- the pond (story) */
  Renderer.prototype.buildPond = function () {
    var s = new T.Scene();
    this.skyAndStars(s, 3);
    s.fog = new T.Fog(0x0a1030, 30, 120);
    s.add(new T.HemisphereLight(0x8090e0, 0x101020, 1.1));
    var water = new T.Mesh(new T.PlaneGeometry(300, 300),
      std(0x16245a, { roughness: 0.25, metalness: 0.5 }));
    water.rotation.x = -Math.PI / 2; s.add(water);
    this.hills(s, -55, 0x0c1128);
    var moon = new T.DirectionalLight(0xb0c0ff, 1.2); moon.position.set(10, 20, -30); s.add(moon);
    var mg = new T.Sprite(new T.SpriteMaterial({ map: radialTexture("rgba(235,240,255,1)", "rgba(235,240,255,0)"), transparent: true, depthWrite: false }));
    mg.position.set(18, 26, -90); mg.scale.set(14, 14, 1); s.add(mg);
    var mr = new T.Mesh(new T.PlaneGeometry(2.4, 60), new T.MeshBasicMaterial({ map: radialTexture("rgba(200,215,255,0.35)", "rgba(200,215,255,0)"), transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
    mr.rotation.x = -Math.PI / 2; mr.position.set(9, 0.02, -50); s.add(mr);
    /* sword */
    var sw = new T.Group();
    var blade = new T.Mesh(new T.BoxGeometry(0.12, 2.4, 0.03), std(0xe8ecf6, { metalness: 0.9, roughness: 0.2, emissive: 0x332a10 }));
    blade.position.y = 1.2; sw.add(blade);
    var guard = new T.Mesh(new T.BoxGeometry(0.6, 0.08, 0.1), std(0xb5651d, { metalness: 0.6, roughness: 0.4 }));
    sw.add(guard);
    var grip = new T.Mesh(new T.CylinderGeometry(0.04, 0.04, 0.5, 10), std(0x5a2e18));
    grip.position.y = -0.27; sw.add(grip);
    sw.rotation.z = Math.PI; s.add(sw);
    this.pSword = sw;
    /* the light under the water */
    this.pLight = new T.PointLight(0xff8a40, 0, 30, 1.5); this.pLight.position.set(0, -0.8, 0); s.add(this.pLight);
    this.pGlow = new T.Mesh(new T.CircleGeometry(4, 40), new T.MeshBasicMaterial({
      map: radialTexture("rgba(255,150,70,1)", "rgba(255,150,70,0)"), transparent: true, blending: T.AdditiveBlending, depthWrite: false }));
    this.pGlow.rotation.x = -Math.PI / 2; this.pGlow.position.y = 0.02; s.add(this.pGlow);
    this.pRipples = [];
    for (var i = 0; i < 4; i++) {
      var rp = new T.Mesh(new T.RingGeometry(0.95, 1, 64), glowMat(0x96b4ff, 0.4));
      rp.rotation.x = -Math.PI / 2; rp.position.y = 0.03; s.add(rp); this.pRipples.push(rp);
    }
    /* the shield taking shape */
    var shape = new T.Shape();
    shape.moveTo(-1.2, 1.4); shape.lineTo(1.2, 1.4); shape.lineTo(1.1, 0.2); shape.lineTo(0, -0.9); shape.lineTo(-1.1, 0.2); shape.closePath();
    var pts = shape.getPoints();
    var lg = new T.BufferGeometry().setFromPoints(pts.concat([pts[0]]));
    this.pShield = new T.Line(lg, new T.LineBasicMaterial({ color: ORANGE, transparent: true, opacity: 0 }));
    this.pShieldFill = new T.Mesh(new T.ShapeGeometry(shape), glowMat(ORANGE, 0));
    this.pShield.position.set(0, 1.6, 0); this.pShieldFill.position.set(0, 1.6, 0);
    s.add(this.pShield); s.add(this.pShieldFill);
    this.pCam = new T.PerspectiveCamera(44, 16 / 9, 0.1, 400);
    return s;
  };

  Renderer.prototype.renderPond = function (sc) {
    var t = sc.time, i;
    var y = sc.swordY === null || sc.swordY === undefined ? 1 : sc.swordY;
    this.pSword.position.set(0, 12 - y * 13.2, 0);
    this.pSword.rotation.y = t * 0.3;
    var glow = sc.glow || 0;
    this.pLight.intensity = glow * 3;
    this.pGlow.material.opacity = glow;
    this.pGlow.scale.setScalar(0.6 + glow * 0.8);
    for (i = 0; i < 4; i++) {
      var u = (t * 0.25 + i / 4) % 1;
      this.pRipples[i].scale.setScalar(0.4 + u * 9);
      this.pRipples[i].material.opacity = (1 - u) * 0.45;
    }
    var f = sc.shieldForm || 0;
    this.pShield.material.opacity = f; this.pShieldFill.material.opacity = f * 0.25;
    this.pShield.scale.setScalar(0.4 + f * 0.6); this.pShieldFill.scale.setScalar(0.4 + f * 0.6);
    this.pCam.aspect = this.camera.aspect; this.pCam.fov = this.camera.fov; this.pCam.updateProjectionMatrix();
    this.pCam.position.set(Math.sin(t * 0.05) * 2, 3.2, 12);
    this.pCam.lookAt(0, 1.6, 0);
    this.r.render(this.pond, this.pCam);
  };

  Renderer.prototype.render = function (sc) {
    if (sc.mode === "pond") this.renderPond(sc);
    else this.renderCourt(sc);
  };

  window.BBEngine3 = {
    create: function (canvas) {
      try { return new Renderer(canvas); } catch (e) { return null; }
    }
  };
})();
