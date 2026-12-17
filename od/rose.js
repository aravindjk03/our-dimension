/* ══════════════════════════════════════════════════════════════
   THE ROSE THAT IS WRITTEN          ·  od/rose.js  ·  component
   ══════════════════════════════════════════════════════════════

   A rose whose petals are not coloured surfaces with writing laid on
   top — they ARE the writing. Every red petal carries strips reading

        "i love you and i will marry you"

   and every green leaf and sepal carries

        "i am sorry papa"

   Not one texture tiled over and over: ten thousand and five thousand
   separate pieces of geometry, shared out across the blades by surface
   area so the writing lies at an even density, each strip sitting on
   the petal's own curved surface, turned to follow it, shrinking as the
   petal narrows so the silhouette stays a rose.

   The counts are exact. LOVE_N and SORRY_N are what gets built, and the
   component reports back what it actually placed (`counts`) so the
   number can be checked rather than taken on trust.

   All fifteen thousand ride in three InstancedMesh draw calls, so this
   costs a phone almost nothing.

   Usage:  const rose = OD.Rose({ night: 0.4, leanZ: 0.05 });
           parent.add(rose.group);
           // each frame:   rose.update(dt, T);
           // for picking:  rose.pickable  → [meshes]
   ══════════════════════════════════════════════════════════════ */
(function(OD){
"use strict";

const { TAU, clamp, TIER } = OD;

const LOVE    = 'i love you and i will marry you';
const SORRY   = 'i am sorry papa';
const LOVE_N  = 10000;
const SORRY_N = 5000;

/* ── the word strip ────────────────────────────────────────────
   One phrase, white, on a transparent 8:1 canvas. White because the
   colour arrives per instance — a petal is dark wine at the base and
   blush at the tip, and the words take that gradient with it.      */
const ASPECT = 8;
function strip(text){
  const W = 1024, H = 128;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const face = '"Caveat", "Segoe Script", "Bradley Hand", cursive';
  function draw(){
    g.clearRect(0, 0, W, H);
    g.font = `500 100px ${face}`;
    const m = g.measureText(text).width || 1;
    const f = clamp(100 * (W - 34) / m, 24, 112);
    g.font = `500 ${f.toFixed(1)}px ${face}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    /* a stroke under the fill: a hairline hand disappears the moment the
       strip is a few pixels wide on screen, and the whole rose goes back
       to being a smear. Fattened, the writing survives mipmapping. */
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.lineWidth = Math.max(4, f*0.078);
    g.strokeStyle = '#ffffff';
    g.strokeText(text, W/2, H*0.54);
    g.fillStyle = '#ffffff';
    g.fillText(text, W/2, H*0.54);
  }
  draw();
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  t.anisotropy = 4;
  /* Caveat arrives over the network. If it lands after this ran, the
     words were drawn in the fallback hand — so draw them again. */
  if(document.fonts && document.fonts.load){
    document.fonts.load('500 100px "Caveat"')
      .then(()=>{ draw(); t.needsUpdate = true; })
      .catch(()=>{});
  }
  return t;
}

/* ── the shape of one blade ────────────────────────────────────
   A petal, a sepal and a leaf are the same surface with different
   numbers: a width profile along its length, edges cupped toward the
   flower's axis, a lean outward, a tip that reflexes, a rim that
   waves. u runs across it, v from base to tip.                    */
function surfaceOf(P){
  const widthAt = v =>
    Math.pow(Math.sin(Math.PI*Math.pow(clamp(v, 0, 1), P.vexp)), P.wexp);
  const at = function(u, v, out){
    const e = (u - 0.5)*2;
    const w = widthAt(v);
    return out.set(
      e * P.W * w,
      v * P.H,
      P.cup  * e*e * P.W * (0.30 + 0.70*v)
      + P.arc  * P.H * v*v
      + P.curl * P.H * Math.pow(v, 4)
      + P.wave * P.W * Math.sin(e*3.2) * v*v
    );
  };
  at.widthAt = widthAt;
  let s = 0; for(let i=0; i<64; i++) s += widthAt((i + 0.5)/64);
  at.area = (s/64) * 2*P.W * P.H;         // the blade's real surface area
  return at;
}

/* integers summing to exactly `total`, shared out by weight
   (largest remainder, so not one repetition is lost or invented) */
function apportion(total, weights){
  const sum = weights.reduce((a, b)=> a + b, 0) || 1;
  const raw = weights.map(w => total*w/sum);
  const out = raw.map(Math.floor);
  let left  = total - out.reduce((a, b)=> a + b, 0);
  const order = raw.map((r, i)=>({ i, f: r - Math.floor(r) }))
                   .sort((a, b)=> b.f - a.f);
  for(let k = 0; left > 0 && order.length; k++, left--) out[order[k % order.length].i]++;
  return out;
}

/* Where the words sit on a blade. Not a square grid — lines of text: as
   many to a row as the blade is wide in word-lengths, and then as many
   rows as it takes. That is what makes a petal look written on rather
   than sprinkled, and it comes out at the same line spacing on every
   blade of the flower. Jittered, because a ruled page is not a hand. */
function spots(n, span, len){
  const cols = Math.max(1, Math.round(span/Math.max(len, 1e-4)));
  const rows = Math.max(1, Math.ceil(n/cols));
  const out = [];
  for(let r = 0; r < rows && out.length < n; r++){
    for(let c = 0; c < cols && out.length < n; c++){
      out.push({
        u: clamp((c + 0.5 + (Math.random() - 0.5)*0.74)/cols, 0.02, 0.98),
        v: clamp((r + 0.5 + (Math.random() - 0.5)*0.40)/rows, 0.055, 0.955)
      });
    }
  }
  return out;
}

/* ── the blades of the flower ──────────────────────────────────
   Five whorls, outermost first: wide and reflexed on the outside,
   small and cupped at the heart.                                  */
const WHORLS = [
  { n:10, W:1.95, H:3.10, rad:1.00, y:-0.30, tilt:1.26, cup:-0.30, arc: 0.30, curl: 0.10, wave:0.07, c0:0x6E0A20, c1:0xE86A8C },
  { n: 9, W:1.78, H:2.80, rad:0.82, y:-0.10, tilt:0.98, cup:-0.38, arc: 0.22, curl: 0.08, wave:0.06, c0:0x7E1028, c1:0xEE7C9A },
  { n: 8, W:1.55, H:2.40, rad:0.62, y: 0.08, tilt:0.70, cup:-0.46, arc: 0.14, curl: 0.05, wave:0.05, c0:0x8C1630, c1:0xF28CA6 },
  { n: 6, W:1.25, H:1.95, rad:0.42, y: 0.22, tilt:0.44, cup:-0.56, arc: 0.08, curl: 0.02, wave:0.04, c0:0x9A1C38, c1:0xF69EB4 },
  { n: 4, W:0.95, H:1.45, rad:0.22, y: 0.34, tilt:0.22, cup:-0.70, arc: 0.02, curl: 0.00, wave:0.03, c0:0xA62240, c1:0xF8B0C0 }
];
const PETAL = { vexp:0.72, wexp:0.55 };
const SEPAL = { vexp:0.34, wexp:1.30 };
const LEAF  = { vexp:0.44, wexp:0.95 };

const STEM_H = 7.2;
const LEAF_AT = [
  { y:2.15, a:0.35, tilt:1.18 },
  { y:3.20, a:2.60, tilt:1.26 },
  { y:4.15, a:4.90, tilt:1.14 },
  { y:5.05, a:1.50, tilt:1.30 },
  { y:5.85, a:3.80, tilt:1.22 }
];

OD.Rose = function(opts){
  opts = opts || {};
  const night = opts.night || 0;
  const leanX = opts.leanX || 0, leanZ = opts.leanZ || 0;
  const GRID  = TIER === 'mobile' ? { nu: 8, nv: 13 } : { nu: 11, nv: 19 };

  const group = new THREE.Group();          // the whole rose
  const bloom = new THREE.Group();          // the head alone, so it can breathe
  bloom.position.y = STEM_H;
  group.add(bloom);
  group.rotation.set(leanX, 0, leanZ);

  /* ── every blade, with the matrix that puts it in place ─────── */
  const petals = [], sepals = [], leaves = [];

  WHORLS.forEach((wh, wi)=>{
    const S = surfaceOf(Object.assign({}, PETAL, wh));
    for(let k = 0; k < wh.n; k++){
      const a = (k/wh.n)*TAU + wi*2.39996;            // a golden turn per whorl
      const m = new THREE.Matrix4();
      m.makeRotationFromEuler(
        new THREE.Euler(wh.tilt + (Math.random() - 0.5)*0.10, a, 0, 'YXZ'));
      m.setPosition(Math.sin(a)*wh.rad, wh.y, Math.cos(a)*wh.rad);
      petals.push({ S, m, c0: wh.c0, c1: wh.c1, W: wh.W, H: wh.H });
    }
  });

  for(let k = 0; k < 5; k++){                          // sepals, under the bloom
    const P = Object.assign({ W:0.50, H:2.50, cup:-0.25, arc:-0.40, curl:-0.10, wave:0.03 }, SEPAL);
    const S = surfaceOf(P);
    const a = (k/5)*TAU + 0.31;
    const m = new THREE.Matrix4();
    m.makeRotationFromEuler(new THREE.Euler(2.34, a, 0, 'YXZ'));
    m.setPosition(Math.sin(a)*0.52, -0.62, Math.cos(a)*0.52);
    sepals.push({ S, m, c0:0x1F3A18, c1:0x4C7A32, W: P.W, H: P.H });
  }

  LEAF_AT.forEach(L=>{                                 // leaves, down the stem
    const P = Object.assign({ W:1.45, H:3.30, cup:-0.16, arc:0.26, curl:0.06, wave:0.09 }, LEAF);
    const S = surfaceOf(P);
    const m = new THREE.Matrix4();
    m.makeRotationFromEuler(new THREE.Euler(L.tilt, L.a, 0, 'YXZ'));
    m.setPosition(Math.sin(L.a)*0.22, L.y, Math.cos(L.a)*0.22);
    leaves.push({ S, m, c0:0x1B3415, c1:0x568434, W: P.W, H: P.H });
  });

  /* ── the bodies ────────────────────────────────────────────────
        All the blades of one group merged into a single geometry, so
        forty-seven of them cost two draw calls and the flower still
        reads as a solid thing from across the island.               */
  function bodyOf(list){
    const nu = GRID.nu, nv = GRID.nv, per = (nu + 1)*(nv + 1);
    const pos = new Float32Array(list.length*per*3);
    const nrm = new Float32Array(list.length*per*3);
    const uvs = new Float32Array(list.length*per*2);
    const col = new Float32Array(list.length*per*3);
    const idx = [];
    const p = new THREE.Vector3(), q = new THREE.Vector3(), r = new THREE.Vector3();
    const du = new THREE.Vector3(), dv = new THREE.Vector3(), nn = new THREE.Vector3();
    const cA = new THREE.Color(), cB = new THREE.Color(), cc = new THREE.Color();
    const h = 0.01;

    list.forEach((b, bi)=>{
      const nm = new THREE.Matrix3().getNormalMatrix(b.m);
      cA.copy(OD.sc(b.c0)); cB.copy(OD.sc(b.c1));
      const o = bi*per;
      for(let j = 0; j <= nv; j++){
        const v = j/nv;
        /* the blade comes to a point at both ends, where the surface
           has no width and the derivatives collapse — so take the
           normal from a little way inside and keep the point sharp */
        const vn = clamp(v, 0.03, 0.97);
        for(let i = 0; i <= nu; i++){
          const u = i/nu, un = clamp(u, 0.02, 0.98);
          const w = o + j*(nu + 1) + i, w3 = w*3;
          b.S(u, v, p).applyMatrix4(b.m);
          du.subVectors(b.S(un + h, vn, q), b.S(un - h, vn, r));
          dv.subVectors(b.S(un, vn + h, q), b.S(un, vn - h, r));
          nn.crossVectors(du, dv);
          if(nn.lengthSq() < 1e-12) nn.set(0, 0, 1);
          nn.applyMatrix3(nm).normalize();
          pos[w3] = p.x; pos[w3 + 1] = p.y; pos[w3 + 2] = p.z;
          nrm[w3] = nn.x; nrm[w3 + 1] = nn.y; nrm[w3 + 2] = nn.z;
          uvs[w*2] = u; uvs[w*2 + 1] = v;
          /* The body is only what shows BETWEEN the lines of writing —
             the dark of the page, not the ink. Keep it well under the
             word colour or the words vanish into their own petal. */
          cc.copy(cA).lerp(cB, Math.pow(v, 0.78)).multiplyScalar(0.40);
          col[w3] = cc.r; col[w3 + 1] = cc.g; col[w3 + 2] = cc.b;
        }
      }
      for(let j = 0; j < nv; j++){
        for(let i = 0; i < nu; i++){
          const a = o + j*(nu + 1) + i, c = a + nu + 1;
          idx.push(a, c, a + 1, a + 1, c, c + 1);
        }
      }
    });

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal',   new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('uv',       new THREE.BufferAttribute(uvs, 2));
    g.setAttribute('color',    new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }

  const bodyMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.56, metalness: 0.0,
    side: THREE.DoubleSide, envMapIntensity: 0.45,
    emissive: OD.sc(0x2A0712), emissiveIntensity: 0.10 + night*0.26
  });

  const bloomBody = new THREE.Mesh(bodyOf(petals.concat(sepals)), bodyMat);
  const leafBody  = new THREE.Mesh(bodyOf(leaves), bodyMat);
  bloom.add(bloomBody);
  group.add(leafBody);

  /* ── the words ─────────────────────────────────────────────────
        The totals are apportioned across the blades by area first, so
        the heart of the rose is written on as densely as the outermost
        petal — then each host group gets its own InstancedMesh, built
        from its slice of that one apportionment. The strip length is
        solved for from the area, for a coverage a little over one: the
        lines lie shoulder to shoulder and overlap here and there, the
        way handwriting fills a page.                                 */
  const quad = new THREE.PlaneGeometry(1, 1);
  (function white(){                        /* a white vertex colour, so the
     per-instance colour is the only thing tinting the glyphs */
    const n = quad.attributes.position.count;
    quad.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n*3).fill(1), 3));
  })();

  function wordMat(text, tint){
    return new THREE.MeshStandardMaterial({
      /* A cutout, not a blend: fifteen thousand overlapping strips have
         no sane sort order, and the depth buffer settles it for free.
         The threshold is deliberately low. A line of handwriting is only
         about a quarter ink, so by the time the strip is a few pixels
         wide its mip average falls under any ordinary threshold and the
         whole thing is discarded — the rose would shed its writing at
         exactly the distance you first see it. Low, the lines thicken
         into colour as you walk away and resolve back into words as you
         come near. */
      map: strip(text), transparent: false, alphaTest: 0.14,
      side: THREE.DoubleSide, vertexColors: true,
      roughness: 0.46, metalness: 0.0, envMapIntensity: 0.3,
      emissive: OD.sc(tint), emissiveIntensity: 0.08 + night*0.26
    });
  }

  function plan(groupsOfBlades, total, cover){
    const flat  = [].concat.apply([], groupsOfBlades);
    const areas = flat.map(b => b.S.area);
    const share = apportion(total, areas);
    const sum   = areas.reduce((a, b)=> a + b, 0);
    const len   = Math.sqrt(ASPECT * cover * sum / Math.max(total, 1));
    const map   = new Map();
    flat.forEach((b, i)=> map.set(b, share[i]));
    return { share: map, len, hgt: len/ASPECT };
  }

  function sow(list, pl, material, host){
    let total = 0;
    list.forEach(b => total += pl.share.get(b) || 0);
    const mesh = new THREE.InstancedMesh(quad, material, Math.max(total, 1));
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);

    const p = new THREE.Vector3(), q = new THREE.Vector3(), r = new THREE.Vector3();
    const tg = new THREE.Vector3(), bt = new THREE.Vector3(), nn = new THREE.Vector3();
    const m = new THREE.Matrix4(), sv = new THREE.Vector3();
    const cA = new THREE.Color(), cB = new THREE.Color(), cc = new THREE.Color();
    const h = 0.012;
    let w = 0;

    list.forEach(bl=>{
      const n = pl.share.get(bl) || 0;
      if(!n) return;
      cA.copy(OD.sc(bl.c0)); cB.copy(OD.sc(bl.c1));
      const where = spots(n, 2*bl.W, pl.len);
      for(let k = 0; k < n; k++){
        const v = where[k].v;
        /* A line of writing has to end before the petal does. Measure the
           petal's width right here, shorten the line to fit it, then slide
           it inside the edges — otherwise the words hang off the rim and
           the whole flower frays into speckle. */
        const wv = bl.S.widthAt(v), localW = 2*bl.W*wv;
        const wlen = Math.min(pl.len*(0.42 + 0.58*wv), localW*0.94);
        const inset = localW > 1e-5 ? clamp((wlen/2)/localW, 0, 0.47) : 0.47;
        const u = inset + where[k].u*(1 - 2*inset);
        bl.S(u, v, p).applyMatrix4(bl.m);
        tg.subVectors(bl.S(clamp(u + h, 0, 1), v, q), bl.S(clamp(u - h, 0, 1), v, r))
          .transformDirection(bl.m);
        bt.subVectors(bl.S(u, clamp(v + h, 0, 1), q), bl.S(u, clamp(v - h, 0, 1), r))
          .transformDirection(bl.m);
        nn.crossVectors(tg, bt);
        /* a blade comes to a point at the tip: if the surface has no
           width there, fall back to a sane frame rather than drop the
           word — the totals have to come out exact */
        if(nn.lengthSq() < 1e-12 || tg.lengthSq() < 1e-12){
          tg.set(1, 0, 0).transformDirection(bl.m);
          nn.set(0, 0, 1).transformDirection(bl.m);
        }
        nn.normalize(); tg.normalize();
        bt.crossVectors(nn, tg).normalize();

        /* half the words on each face, so the inside of the bloom is
           written on too — and the back ones are turned around, or
           they would read backwards from in there */
        if(k & 1){ tg.negate(); nn.negate(); bt.crossVectors(nn, tg).normalize(); }
        p.addScaledVector(nn, 0.016);

        sv.set(wlen, wlen/ASPECT, 1);
        m.makeBasis(tg, bt, nn);
        m.setPosition(p);
        m.scale(sv);
        mesh.setMatrixAt(w, m);

        cc.copy(cA).lerp(cB, clamp(Math.pow(v, 0.7) + (Math.random() - 0.5)*0.12, 0, 1));
        mesh.setColorAt(w, cc);
        w++;
      }
    });

    mesh.count = w;
    mesh.instanceMatrix.needsUpdate = true;
    if(mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    host.add(mesh);
    mesh.userData.written = w;
    return mesh;
  }

  const lovePlan  = plan([petals], LOVE_N, 2.30);
  const sorryPlan = plan([sepals, leaves], SORRY_N, 2.10);

  /* the ink carries a little light of its own, in its own colour —
     a pink glow on the green leaves made them look bruised */
  const loveMat  = wordMat(LOVE,  0xFF9FB4);
  const sorryMat = wordMat(SORRY, 0xA8D98A);

  const loveMesh  = sow(petals, lovePlan,  loveMat,  bloom);
  const sepalMesh = sow(sepals, sorryPlan, sorryMat, bloom);
  const leafMesh  = sow(leaves, sorryPlan, sorryMat, group);

  /* ── stem, thorns, receptacle ──────────────────────────────── */
  const greenMat = new THREE.MeshStandardMaterial({
    color: OD.sc(0x2C4A1E), roughness: 0.72, metalness: 0.0, envMapIntensity: 0.4
  });

  (function stem(){
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3( 0.00, 0.00,         0.00),
      new THREE.Vector3( 0.26, STEM_H*0.26, -0.18),
      new THREE.Vector3(-0.18, STEM_H*0.54,  0.20),
      new THREE.Vector3( 0.10, STEM_H*0.80, -0.08),
      new THREE.Vector3( 0.00, STEM_H,       0.00)
    ]);
    group.add(new THREE.Mesh(
      new THREE.TubeGeometry(curve, TIER === 'mobile' ? 26 : 44, 0.17,
                             TIER === 'mobile' ? 7 : 10, false),
      greenMat));

    const up = new THREE.Vector3(0, 1, 0);
    for(let i = 0; i < 7; i++){
      const t = clamp(0.14 + i*0.115, 0, 1), a = i*2.39996;
      const at = curve.getPointAt(t);
      const th = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.34, 6), greenMat);
      th.position.set(at.x + Math.sin(a)*0.13, at.y, at.z + Math.cos(a)*0.13);
      th.quaternion.setFromUnitVectors(up,
        new THREE.Vector3(Math.sin(a)*0.80, -0.56, Math.cos(a)*0.80).normalize());
      group.add(th);
    }

    const rec = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), greenMat);
    rec.scale.set(1, 0.82, 1);
    rec.position.y = STEM_H - 0.26;
    group.add(rec);
  })();

  /* a held breath of light in the heart of it, after dark */
  let glow = null;
  if(night > 0.15){
    glow = new THREE.PointLight(OD.sc(0xFF7C9A), 1.4*night, 12, 2);
    glow.position.y = 0.6;
    bloom.add(glow);
  }

  /* ── life ──────────────────────────────────────────────────── */
  function update(dt, T){
    group.rotation.z = leanZ + Math.sin(T*0.55)*0.034;
    group.rotation.x = leanX + Math.sin(T*0.41 + 1.2)*0.026;
    const br = 1 + Math.sin(T*0.85)*0.014;
    bloom.scale.set(br, br, br);
    bloom.rotation.y = Math.sin(T*0.28)*0.07;
    if(glow) glow.intensity = (1.1 + Math.sin(T*1.6)*0.32)*night;
  }

  return {
    group, bloom, update,
    pickable: [bloomBody, leafBody],
    phrases: { love: LOVE, sorry: SORRY },
    height: STEM_H + WHORLS[0].H*0.55,
    counts: {
      love:   loveMesh.userData.written,
      sorry:  sepalMesh.userData.written + leafMesh.userData.written,
      petals: petals.length, sepals: sepals.length, leaves: leaves.length
    },
    dispose(){
      [bloomBody.geometry, leafBody.geometry, quad].forEach(g => g.dispose());
      [bodyMat, greenMat, loveMat, sorryMat].forEach(m =>{
        if(m.map) m.map.dispose();
        m.dispose();
      });
    }
  };
};

})(window.OD);
