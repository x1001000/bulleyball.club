/* =============================================================
   鬥牛盾 Bulleyball Shield — pixel 3D renderer
   Same technique as the homepage court (assets/js/court3d.js):
   perspective projection + near-plane clipping + painter's
   algorithm into a low-resolution canvas that CSS upscales with
   image-rendering: pixelated. No dependencies.

   This file only draws. It knows nothing about rules or input:
   game.js hands it a plain "scene" object every frame.
   ============================================================= */
(function () {
  "use strict";

  var NEAR = 0.2;
  var FOV = 44 * Math.PI / 180;
  var FOCAL = 1 / Math.tan(FOV / 2);

  var COURT_X = 9, COURT_Z = 4.5, ZONE = 3;
  var NET_TOP = 2.43, NET_BOT = 1.43;

  /* night riverside palette (劍潭河濱) */
  var P = {
    skyTop: [6, 8, 26], skyBot: [30, 34, 82],
    ground: [30, 42, 64], groundAlt: [26, 37, 57],
    court: [104, 58, 54], zone: [64, 34, 38], line: [226, 224, 240],
    net: [206, 208, 226], post: [40, 42, 62], lamp: [255, 236, 168],
    river: [14, 26, 56], riverHi: [70, 110, 190],
    hill: [16, 22, 40], hill2: [22, 30, 52],
    win: [255, 214, 120],
    teamA: [255, 122, 53], teamB: [95, 162, 255],
    skin: [214, 172, 138], hair: [30, 24, 34], shoe: [28, 28, 40],
    ball: [255, 192, 43], ballDark: [198, 122, 30],
    shield: [255, 122, 53], sword: [255, 192, 43],
    light: [0.0, 0.95, 0.25], amb: 0.42, dif: 0.42, shadow: 0.44
  };

  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function mixArr(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
  function rgb(c) { return "rgb(" + (c[0] | 0) + "," + (c[1] | 0) + "," + (c[2] | 0) + ")"; }
  function shaded(c, k) {
    return "rgb(" + clamp(c[0] * k, 0, 255).toFixed(0) + "," +
      clamp(c[1] * k, 0, 255).toFixed(0) + "," + clamp(c[2] * k, 0, 255).toFixed(0) + ")";
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function rotate(p, yaw, pitch) {
    var y = p[1] * Math.cos(pitch) + p[2] * Math.sin(pitch);
    var z = -p[1] * Math.sin(pitch) + p[2] * Math.cos(pitch);
    var x = p[0];
    return [x * Math.cos(yaw) + z * Math.sin(yaw), y, -x * Math.sin(yaw) + z * Math.cos(yaw)];
  }
  var BOX_FACES = [
    [[0, 1, 0], [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]]],
    [[0, -1, 0], [[-1, -1, 1], [1, -1, 1], [1, -1, -1], [-1, -1, -1]]],
    [[0, 0, 1], [[-1, -1, 1], [-1, 1, 1], [1, 1, 1], [1, -1, 1]]],
    [[0, 0, -1], [[1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, -1]]],
    [[1, 0, 0], [[1, -1, 1], [1, 1, 1], [1, 1, -1], [1, -1, -1]]],
    [[-1, 0, 0], [[-1, -1, -1], [-1, 1, -1], [-1, 1, 1], [-1, -1, 1]]]
  ];

  function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.prims = [];
    var rnd = mulberry32(19620101);
    this.stars = [];
    for (var i = 0; i < 110; i++) this.stars.push([rnd(), rnd() * 0.55, rnd()]);
    this.lights = [];
    for (i = 0; i < 70; i++) this.lights.push([-60 + rnd() * 120, rnd()]);
    this.hills = [];
    for (i = 0; i < 9; i++) this.hills.push([-70 + i * 17 + rnd() * 6, 8 + rnd() * 14, 14 + rnd() * 10]);
    this.resize(384, 216);
  }

  /* pixel size of the canvas; the scale K keeps a similar horizontal
     field of view in portrait so the court is not cropped on phones */
  Renderer.prototype.resize = function (w, h) {
    this.W = w; this.H = h;
    this.px = Math.min(w, h) / 216;          /* 1 at the homepage's 216 px, 2 at double resolution */
    this.canvas.width = w; this.canvas.height = h;
    this.K = FOCAL * Math.min(h, w / 1.25) / 2;
    this.ctx.imageSmoothingEnabled = false;
  };

  Renderer.prototype.setCamera = function (eye, target) {
    var fx = target[0] - eye[0], fy = target[1] - eye[1], fz = target[2] - eye[2];
    var fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
    var rx = -fz, rz = fx;
    var rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
    var ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;
    this.cam = { e: eye, f: [fx, fy, fz], r: [rx, 0, rz], u: [ux, uy, uz] };
  };

  Renderer.prototype.view = function (p) {
    var c = this.cam;
    var dx = p[0] - c.e[0], dy = p[1] - c.e[1], dz = p[2] - c.e[2];
    return {
      x: dx * c.r[0] + dz * c.r[2],
      y: dx * c.u[0] + dy * c.u[1] + dz * c.u[2],
      z: dx * c.f[0] + dy * c.f[1] + dz * c.f[2]
    };
  };
  Renderer.prototype.proj = function (v) {
    var s = this.K / v.z;
    return [this.W / 2 + v.x * s, this.H / 2 - v.y * s];
  };
  /* world point -> screen pixel (or null when behind the camera) */
  Renderer.prototype.toScreen = function (p) {
    var v = this.view(p);
    if (v.z < NEAR) return null;
    return this.proj(v);
  };

  function clipNear(poly) {
    var out = [], n = poly.length, i, a, b, t;
    for (i = 0; i < n; i++) {
      a = poly[i]; b = poly[(i + 1) % n];
      var ain = a.z >= NEAR, bin = b.z >= NEAR;
      if (ain) out.push(a);
      if (ain !== bin) {
        t = (NEAR - a.z) / (b.z - a.z);
        out.push({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: NEAR });
      }
    }
    return out;
  }

  Renderer.prototype.poly = function (pts, color, shade, layer, alpha, glow) {
    var v = [], i, zsum = 0;
    for (i = 0; i < pts.length; i++) v.push(this.view(pts[i]));
    var c = clipNear(v);
    if (c.length < 3) return;
    var scr = [];
    for (i = 0; i < c.length; i++) { scr.push(this.proj(c[i])); zsum += c[i].z; }
    this.prims.push({ s: scr, d: zsum / c.length, c: color, k: shade, l: layer, a: alpha, g: glow });
  };
  Renderer.prototype.quad = function (a, b, c, d, color, shade, layer, alpha, glow) {
    this.poly([a, b, c, d], color, shade, layer, alpha, glow);
  };
  Renderer.prototype.rect = function (x0, x1, z0, z1, y, color, shade, layer, alpha, glow) {
    this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], color, shade, layer, alpha, glow);
  };
  Renderer.prototype.shadeOf = function (n) {
    var L = P.light;
    return P.amb + P.dif * Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
  };
  Renderer.prototype.box = function (c, s, yaw, pitch, color, layer, emissive, alpha) {
    var hx = s[0] / 2, hy = s[1] / 2, hz = s[2] / 2, i, j;
    for (i = 0; i < 6; i++) {
      var f = BOX_FACES[i];
      var n = rotate(f[0], yaw, pitch);
      var pts = [];
      for (j = 0; j < 4; j++) {
        var v = f[1][j];
        var p = rotate([v[0] * hx, v[1] * hy, v[2] * hz], yaw, pitch);
        pts.push([c[0] + p[0], c[1] + p[1], c[2] + p[2]]);
      }
      this.poly(pts, color, emissive ? 1.3 : this.shadeOf(n), layer, alpha, emissive);
    }
  };
  Renderer.prototype.sprite = function (p, radius, color, dark, layer) {
    var v = this.view(p);
    if (v.z < NEAR) return;
    var s = this.proj(v);
    this.prims.push({ ball: s, r: this.K * radius / v.z, d: v.z, c: color, c2: dark, l: layer || 10 });
  };
  /* flat ellipse on the ground, as a polygon */
  Renderer.prototype.ring = function (x, z, r, y, color, alpha, layer, glow, n) {
    n = n || 18;
    var pts = [];
    for (var i = 0; i < n; i++) {
      var a = i / n * Math.PI * 2;
      pts.push([x + Math.cos(a) * r, y, z + Math.sin(a) * r]);
    }
    this.poly(pts, color, 1.0, layer, alpha, glow);
  };

  /* ------------------------------------------------------ sky + river */
  Renderer.prototype.drawSky = function (ctx, time) {
    var W = this.W, H = this.H, i;
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, rgb(P.skyTop));
    g.addColorStop(1, rgb(P.skyBot));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    for (i = 0; i < this.stars.length; i++) {
      var s = this.stars[i];
      var tw = 0.55 + 0.45 * Math.sin(time * 1.6 + s[2] * 21);
      ctx.fillStyle = "rgba(255,255,255," + (tw * (0.3 + s[2] * 0.5)).toFixed(3) + ")";
      ctx.fillRect((s[0] * W) | 0, (s[1] * H) | 0, Math.round(this.px), Math.round(this.px));
    }
  };

  Renderer.prototype.buildBackdrop = function (time) {
    var i;
    /* far bank: dark hills (大屯山 silhouettes, unnamed) and city lights */
    for (i = 0; i < this.hills.length; i++) {
      var h = this.hills[i];
      this.poly([[h[0] - h[2], 0, -60], [h[0], h[1], -62], [h[0] + h[2], 0, -60]],
        i % 2 ? P.hill : P.hill2, 1.0, 0);
    }
    this.rect(-90, 90, -58, -26, 0.0, [20, 26, 44], 1.0, 0);
    for (i = 0; i < this.lights.length; i++) {
      var l = this.lights[i];
      var tw = 0.75 + 0.25 * Math.sin(time * 2 + l[1] * 30);
      this.rect(l[0], l[0] + 0.5, -27.5 - l[1] * 6, -27.1 - l[1] * 6, 0.02, P.win, tw * 1.1, 0, 0.9, true);
    }
    /* the river (基隆河) between the court and the far bank */
    this.rect(-90, 90, -26, -13, 0.0, P.river, 1.0, 1);
    for (i = 0; i < 16; i++) {
      var x = ((i * 13.7 + time * 0.8) % 120) - 60;
      var z = -15 - (i * 5.3 % 10);
      this.rect(x, x + 2.2, z, z + 0.12, 0.01, P.riverHi, 1.0, 1, 0.35);
    }
    /* near bank grass */
    this.rect(-90, 90, -13, 40, 0, P.ground, 1.0, 1);
    for (i = 0; i < 12; i++) this.rect(-60 + i * 11, -55 + i * 11, -13, 40, 0.004, P.groundAlt, 1.0, 1, 0.35);
  };

  /* ------------------------------------------------------ court */
  Renderer.prototype.buildCourt = function (sc) {
    var i;
    this.rect(-COURT_X - 1.6, COURT_X + 1.6, -COURT_Z - 1.6, COURT_Z + 1.6, 0.01, P.court, 0.92, 2);
    this.rect(-COURT_X, COURT_X, -COURT_Z, COURT_Z, 0.02, P.court, 1.0, 3);
    this.rect(-ZONE, 0, -COURT_Z, COURT_Z, 0.03, P.zone, 1.0, 4);
    this.rect(0, ZONE, -COURT_Z, COURT_Z, 0.03, P.zone, 1.0, 4);

    /* the shields: one per side, glowing in the front zone */
    var sh = sc.shields || { A: 1, B: 1 };
    this.drawShield(-1, sh.A, sc.time, sc.flash && sc.flash.A);
    this.drawShield(1, sh.B, sc.time, sc.flash && sc.flash.B);

    var lw = 0.07;
    var L = [
      [-COURT_X - lw, COURT_X + lw, -COURT_Z - lw, -COURT_Z + lw],
      [-COURT_X - lw, COURT_X + lw, COURT_Z - lw, COURT_Z + lw],
      [-COURT_X - lw, -COURT_X + lw, -COURT_Z, COURT_Z],
      [COURT_X - lw, COURT_X + lw, -COURT_Z, COURT_Z],
      [-lw, lw, -COURT_Z, COURT_Z]
    ];
    for (i = 0; i < L.length; i++) this.rect(L[i][0], L[i][1], L[i][2], L[i][3], 0.04, P.line, 1.0, 6);
    /* 3 m lines glow with their shield */
    this.rect(-ZONE - lw, -ZONE + lw, -COURT_Z, COURT_Z, 0.04,
      mixArr(P.line, P.shield, sh.A), 1.0 + sh.A * 0.3, 6, 1, sh.A > 0.5);
    this.rect(ZONE - lw, ZONE + lw, -COURT_Z, COURT_Z, 0.04,
      mixArr(P.line, P.shield, sh.B), 1.0 + sh.B * 0.3, 6, 1, sh.B > 0.5);

    /* floodlights */
    var masts = [[-11.8, -7.6], [-11.8, 7.6], [11.8, -7.6], [11.8, 7.6]];
    this.lamps = [];
    for (i = 0; i < masts.length; i++) {
      var m = masts[i];
      this.box([m[0], 4.1, m[1]], [0.28, 8.2, 0.28], 0, 0, P.post, 10);
      this.box([m[0], 8.5, m[1]], [1.5, 0.55, 0.8], 0, 0, P.lamp, 10, true);
      this.lamps.push([m[0], 8.4, m[1]]);
    }

    /* net */
    this.box([0, 1.35, -COURT_Z - 0.55], [0.16, 2.7, 0.16], 0, 0, P.post, 10);
    this.box([0, 1.35, COURT_Z + 0.55], [0.16, 2.7, 0.16], 0, 0, P.post, 10);
    this.quad([0, NET_TOP, -COURT_Z - 0.5], [0, NET_TOP, COURT_Z + 0.5],
      [0, NET_TOP - 0.11, COURT_Z + 0.5], [0, NET_TOP - 0.11, -COURT_Z - 0.5], P.net, 1.05, 10);
    for (i = 0; i <= 22; i++) {
      var z = -COURT_Z - 0.5 + i * ((COURT_Z + 0.5) * 2 / 22);
      this.quad([0, NET_TOP - 0.11, z], [0, NET_TOP - 0.11, z + 0.035],
        [0, NET_BOT, z + 0.035], [0, NET_BOT, z], P.net, 1.0, 10, 0.5);
    }
    for (i = 0; i <= 4; i++) {
      var yy = NET_BOT + i * (NET_TOP - 0.11 - NET_BOT) / 4;
      this.quad([0, yy, -COURT_Z - 0.5], [0, yy, COURT_Z + 0.5],
        [0, yy - 0.035, COURT_Z + 0.5], [0, yy - 0.035, -COURT_Z - 0.5], P.net, 1.0, 10, 0.5);
    }
    this.box([0, NET_TOP + 0.35, -COURT_Z], [0.06, 1.6, 0.06], 0, 0, [240, 60, 60], 10, true);
    this.box([0, NET_TOP + 0.35, COURT_Z], [0.06, 1.6, 0.06], 0, 0, [240, 60, 60], 10, true);
  };

  /* side = -1 (A, x<0) or +1 (B, x>0); level 0..1 */
  Renderer.prototype.drawShield = function (side, level, time, flash) {
    if (level < 0.02 && !flash) return;
    var x0 = side < 0 ? -ZONE : 0, x1 = side < 0 ? 0 : ZONE;
    var pulse = 0.8 + 0.2 * Math.sin(time * 3.2);
    var a = clamp(level * 0.42 * pulse + (flash || 0) * 0.5, 0, 0.9);
    this.rect(x0, x1, -COURT_Z, COURT_Z, 0.035, P.shield, 1.25, 5, a, true);
    /* water-like ripple bands drifting across the zone (the 潭) */
    for (var i = 0; i < 3; i++) {
      var u = ((time * 0.35 + i / 3) % 1);
      var bx = side < 0 ? -u * ZONE : u * ZONE;
      this.rect(bx - 0.06, bx + 0.06, -COURT_Z, COURT_Z, 0.037, [255, 214, 140], 1.3, 5,
        level * 0.35 * Math.sin(u * Math.PI), true);
    }
    /* a low translucent wall along the 3 m line */
    var wx = side * ZONE;
    this.quad([wx, 0.04, -COURT_Z], [wx, 0.04, COURT_Z], [wx, 0.04 + 0.5 * level, COURT_Z],
      [wx, 0.04 + 0.5 * level, -COURT_Z], P.shield, 1.3, 10, level * 0.28, true);
  };

  /* ------------------------------------------------------ players */
  Renderer.prototype.drawPlayer = function (pl, time) {
    var col = pl.team === "A" ? P.teamA : P.teamB;
    var yaw = pl.yaw, self = this, i;
    var speed = clamp(pl.speed || 0, 0, 6);
    var step = Math.sin(time * 11 + (pl.seed || 0)) * speed * 0.08;
    var y0 = pl.y + Math.abs(Math.sin(time * 11)) * speed * 0.01;

    var sh = 0.34 + pl.y * 0.06;
    this.rect(pl.x - sh, pl.x + sh, pl.z - sh * 0.78, pl.z + sh * 0.78, 0.05,
      mixArr(P.court, [0, 0, 0], P.shadow), 1.0, 7, clamp(0.72 - pl.y * 0.28, 0.2, 0.72));
    if (pl.human) {
      this.ring(pl.x, pl.z, 0.62, 0.045, P.ball, 0.55 + 0.25 * Math.sin(time * 6), 7, true, 14);
      this.ring(pl.x, pl.z, 0.5, 0.046, mixArr(P.court, [0, 0, 0], 0.2), 1, 7, false, 14);
    }

    function place(l) {
      var r = rotate(l, yaw, 0);
      return [pl.x + r[0], y0 + r[1], pl.z + r[2]];
    }
    function limb(joint, len, thick, ang, color) {
      var mid = rotate([0, -len / 2, 0], 0, ang);
      var c = place([joint[0] + mid[0], joint[1] + mid[1], joint[2] + mid[2]]);
      self.box(c, [thick, len, thick], yaw, ang, color, 10);
      var tip = rotate([0, -len, 0], 0, ang);
      return [joint[0] + tip[0], joint[1] + tip[1], joint[2] + tip[2]];
    }
    var LEG = 0.78, ARM = 0.58;
    var crouch = pl.crouch || 0;
    var hips = [[-0.13, LEG - crouch * 0.18, step + crouch * 0.5], [0.13, LEG - crouch * 0.18, -step + crouch * 0.5]];
    for (i = 0; i < 2; i++) {
      var foot = limb([hips[i][0], hips[i][1], 0], LEG, 0.19, hips[i][2], col);
      this.box(place([foot[0], foot[1] + 0.06, foot[2] + 0.05]), [0.22, 0.12, 0.3], yaw, 0, P.shoe, 10);
    }
    var tb = LEG - crouch * 0.18;
    this.box(place([0, tb + 0.31, 0]), [0.52, 0.62, 0.3], yaw, 0, col, 10);
    this.box(place([0, tb + 0.66, 0]), [0.34, 0.12, 0.3], yaw, 0, P.skin, 10);
    this.box(place([0, tb + 0.86, 0]), [0.33, 0.33, 0.31], yaw, 0, P.skin, 10);
    this.box(place([0, tb + 1.02, -0.01]), [0.35, 0.12, 0.33], yaw, 0, P.hair, 10);
    var armL = pl.armL !== undefined ? pl.armL : pl.arm;
    limb([-0.33, tb + 0.56, 0], ARM, 0.16, armL + 0.06, P.skin);
    var hand = limb([0.33, tb + 0.56, 0], ARM, 0.16, pl.arm - 0.06, P.skin);
    /* the sword of light: drawn from the hitting hand while attacking */
    if (pl.sword > 0.02) {
      var dir = rotate([0, -1, 0], 0, pl.arm);
      var len = 1.25 * pl.sword;
      var mid = [hand[0] + dir[0] * len / 2, hand[1] + dir[1] * len / 2, hand[2] + dir[2] * len / 2];
      this.box(place(mid), [0.1, len, 0.1], yaw, pl.arm, P.sword, 11, true, 0.95);
      this.box(place(mid), [0.26, len * 1.08, 0.26], yaw, pl.arm, [255, 236, 170], 11, true, 0.25);
    }
  };

  /* ------------------------------------------------------ effects */
  Renderer.prototype.drawFx = function (fx) {
    for (var i = 0; i < fx.length; i++) {
      var f = fx[i], u = clamp(f.t / f.dur, 0, 1);
      if (f.type === "ripple") {
        for (var k = 0; k < 3; k++) {
          var uu = u - k * 0.18;
          if (uu <= 0 || uu >= 1) continue;
          this.ring(f.x, f.z, 0.25 + uu * 2.4, 0.06 + k * 0.001, f.col || P.ball, (1 - uu) * 0.8, 8, true, 22);
        }
      } else if (f.type === "shard") {
        var p = [f.p[0] + f.v[0] * f.t, f.p[1] + f.v[1] * f.t - 4.9 * f.t * f.t, f.p[2] + f.v[2] * f.t];
        if (p[1] < 0.05) p[1] = 0.05;
        this.box(p, [f.s, f.s, f.s], f.t * 7, f.t * 5, f.col, 11, true, 1 - u);
      } else if (f.type === "crack") {
        var rnd = mulberry32(f.seed);
        for (var j = 0; j < 9; j++) {
          var a = rnd() * Math.PI * 2, len = (0.9 + rnd() * 1.6) * Math.min(1, f.t * 8);
          var ca = Math.cos(a), sa = Math.sin(a), w = 0.09;
          this.quad([f.x - sa * w, 0.055, f.z + ca * w], [f.x + sa * w, 0.055, f.z - ca * w],
            [f.x + ca * len + sa * 0.02, 0.055, f.z + sa * len - ca * 0.02], [f.x + ca * len, 0.055, f.z + sa * len],
            [10, 6, 12], 1, 8, 0.95 * (1 - u * u));
          this.quad([f.x - sa * w * 0.4, 0.056, f.z + ca * w * 0.4], [f.x + sa * w * 0.4, 0.056, f.z - ca * w * 0.4],
            [f.x + ca * len * 0.8, 0.056, f.z + sa * len * 0.8], [f.x + ca * len * 0.8, 0.056, f.z + sa * len * 0.8],
            [255, 150, 60], 1.2, 8, 0.8 * (1 - u), true);
        }
        this.ring(f.x, f.z, 0.45, 0.056, [255, 210, 120], (1 - u) * 0.9, 8, true, 12);
      }
    }
  };

  /* ------------------------------------------------------ the pond (story) */
  Renderer.prototype.drawPond = function (ctx, sc) {
    /* drawn in 216-px-tall units, scaled up to the real canvas */
    var k = this.px;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    this.drawPondScaled(ctx, sc, this.W / k, this.H / k);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  };
  Renderer.prototype.drawPondScaled = function (ctx, sc, W, H) {
    var t = sc.time, i;
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#05061a"); g.addColorStop(0.45, "#121a44"); g.addColorStop(0.46, "#0a1230");
    g.addColorStop(1, "#040818");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    for (i = 0; i < this.stars.length; i++) {
      var s = this.stars[i];
      if (s[1] > 0.42) continue;
      ctx.fillStyle = "rgba(255,255,255," + (0.3 + 0.4 * Math.sin(t * 1.5 + s[2] * 20)).toFixed(2) + ")";
      ctx.fillRect((s[0] * W) | 0, (s[1] * H) | 0, 1, 1);
    }
    /* hills on the horizon */
    ctx.fillStyle = "#0c1128";
    for (i = 0; i < this.hills.length; i++) {
      var h = this.hills[i], cx = (h[0] + 70) / 140 * W, hh = h[1] * 2.2;
      ctx.beginPath(); ctx.moveTo(cx - h[2] * 3, H * 0.455); ctx.lineTo(cx, H * 0.455 - hh);
      ctx.lineTo(cx + h[2] * 3, H * 0.455); ctx.fill();
    }
    var cx0 = W / 2, cy0 = H * 0.66;
    /* the glow under the water: 劍潭夜光 */
    var glow = sc.glow || 0;
    if (glow > 0) {
      var rg = ctx.createRadialGradient(cx0, cy0 + 8, 0, cx0, cy0 + 8, 70);
      rg.addColorStop(0, "rgba(255,150,70," + (0.55 * glow).toFixed(2) + ")");
      rg.addColorStop(1, "rgba(255,150,70,0)");
      ctx.fillStyle = rg; ctx.fillRect(0, H * 0.46, W, H);
    }
    /* ripples */
    for (i = 0; i < 4; i++) {
      var u = ((t * 0.25 + i / 4) % 1);
      ctx.strokeStyle = "rgba(150,180,255," + ((1 - u) * 0.45).toFixed(2) + ")";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(cx0, cy0, 6 + u * 90, 2 + u * 22, 0, 0, 7); ctx.stroke();
    }
    /* the sword, falling then sinking */
    var sy = sc.swordY;
    if (sy !== undefined && sy !== null) {
      var y = H * 0.1 + sy * (cy0 + 30 - H * 0.1);
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, W, sy < 0.86 ? H : cy0); ctx.clip();
      ctx.fillStyle = "#ffd66a"; ctx.fillRect(cx0 - 1, y - 30, 3, 26);           /* blade */
      ctx.fillStyle = "#ffffff"; ctx.fillRect(cx0, y - 30, 1, 24);
      ctx.fillStyle = "#b5651d"; ctx.fillRect(cx0 - 5, y - 4, 11, 2);            /* guard */
      ctx.fillStyle = "#6b3a1e"; ctx.fillRect(cx0 - 1, y - 2, 3, 7);             /* grip */
      ctx.restore();
      if (sy >= 0.86) {
        ctx.fillStyle = "rgba(255,192,43," + (0.25 + 0.2 * Math.sin(t * 3)).toFixed(2) + ")";
        ctx.fillRect(cx0 - 1, cy0, 3, 26);
      }
    }
    /* a shield shape forming from the glow */
    if (sc.shieldForm) {
      var f = sc.shieldForm;
      ctx.strokeStyle = "rgba(255,122,53," + (0.9 * f).toFixed(2) + ")";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx0 - 22 * f, cy0 - 26); ctx.lineTo(cx0 + 22 * f, cy0 - 26);
      ctx.lineTo(cx0 + 20 * f, cy0 - 4); ctx.lineTo(cx0, cy0 + 12 * f); ctx.lineTo(cx0 - 20 * f, cy0 - 4);
      ctx.closePath(); ctx.stroke();
    }
  };

  /* ------------------------------------------------------ frame */
  Renderer.prototype.render = function (sc) {
    var ctx = this.ctx, i, j;
    if (sc.mode === "pond") { this.drawPond(ctx, sc); return; }
    this.prims.length = 0;
    this.setCamera(sc.cam.eye, sc.cam.target);
    this.drawSky(ctx, sc.time);
    this.buildBackdrop(sc.time);
    this.buildCourt(sc);

    if (sc.marker) {
      var m = sc.marker;
      this.ring(m.x, m.z, 0.55 + 0.08 * Math.sin(sc.time * 8), 0.05, P.ball, 0.85, 7, true, 16);
      this.ring(m.x, m.z, 0.2, 0.051, P.ball, 0.9, 7, true, 10);
    }
    for (i = 0; i < sc.players.length; i++) this.drawPlayer(sc.players[i], sc.time);
    if (sc.fx) this.drawFx(sc.fx);

    var b = sc.ball;
    if (b && b.show) {
      this.rect(b.p[0] - 0.18, b.p[0] + 0.18, b.p[2] - 0.18, b.p[2] + 0.18, 0.05,
        mixArr(P.court, [0, 0, 0], P.shadow), 1.0, 7, clamp(1 - b.p[1] / 6, 0.15, 0.75));
      this.sprite(b.p, 0.3, P.ball, P.ballDark, 10);
    }

    this.prims.sort(function (a, c) { return a.l - c.l || c.d - a.d; });
    for (i = 0; i < this.prims.length; i++) {
      var q = this.prims[i];
      ctx.globalAlpha = q.a === undefined ? 1 : clamp(q.a, 0, 1);
      if (q.ball) {
        ctx.fillStyle = "rgba(0,0,16,0.55)";
        ctx.beginPath(); ctx.arc(q.ball[0], q.ball[1], q.r + 0.9 * this.px, 0, 7); ctx.fill();
        ctx.fillStyle = rgb(q.c2);
        ctx.beginPath(); ctx.arc(q.ball[0], q.ball[1], q.r, 0, 7); ctx.fill();
        ctx.fillStyle = rgb(q.c);
        ctx.beginPath(); ctx.arc(q.ball[0] - q.r * 0.24, q.ball[1] - q.r * 0.28, q.r * 0.78, 0, 7); ctx.fill();
        continue;
      }
      if (q.g) ctx.globalCompositeOperation = "lighter";
      var col = shaded(q.c, q.k);
      ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = 0.7 * this.px;
      ctx.beginPath();
      ctx.moveTo(q.s[0][0], q.s[0][1]);
      for (j = 1; j < q.s.length; j++) ctx.lineTo(q.s[j][0], q.s[j][1]);
      ctx.closePath(); ctx.fill();
      if (!q.a || q.a >= 1) ctx.stroke();
      if (q.g) ctx.globalCompositeOperation = "source-over";
    }
    ctx.globalAlpha = 1;

    /* floodlight bloom */
    ctx.globalCompositeOperation = "lighter";
    for (i = 0; i < this.lamps.length; i++) {
      var s = this.toScreen(this.lamps[i]);
      if (!s) continue;
      var r = 24 * this.px;
      var g = ctx.createRadialGradient(s[0], s[1], 0, s[0], s[1], r);
      g.addColorStop(0, "rgba(255,224,150,0.5)");
      g.addColorStop(1, "rgba(255,224,150,0)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(s[0], s[1], r, 0, 7); ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";

    /* full-screen tint (hit-stop flash) */
    if (sc.tint) {
      ctx.fillStyle = sc.tint;
      ctx.fillRect(0, 0, this.W, this.H);
    }
  };

  window.BBEngine = {
    create: function (canvas) { return new Renderer(canvas); },
    COURT_X: COURT_X, COURT_Z: COURT_Z, ZONE: ZONE, NET_TOP: NET_TOP
  };
})();
