import * as THREE from 'three';
import { makeHuman } from './human.js';
import { glowSprite, sparks } from './props.js';
import { panel, textPlane, phone, trophy, ball, olympicRings, egg, globe, calendarTex, crate, glassCase, tumbleweed, T, fit } from './props2.js';
import { lerp, smooth, easeOut, easeIn, easeInOut, range, clamp, V, cam, place, shake, ikArm } from './anim.js';

export const DURATION = 36.0;

// [start, text, end]
export const CAPTIONS = [
  [0.1, 'Oito de maio', 0.9], [0.9, 'de 2016', 2.82], [2.82, 'O Vasco empata', 3.75], [3.75, 'com o Botafogo', 4.49],
  [4.49, 'no Maracanã', 5.42], [5.42, 'e conquista o', 6.11], [6.11, 'último título da', 6.97],
  [6.97, 'sua história', 8.37], [8.37, 'Mas o mundo', 9.24], [9.24, 'naquela época era outro', 11.53],
  [11.53, 'O Pokémon GO', 12.27], [12.27, 'ainda não existia', 14.19], [14.19, 'O TikTok', 15.75],
  [15.75, 'Nem pensar', 17.27], [17.27, 'O celular do', 17.96], [17.96, 'momento era o', 18.62],
  [18.62, 'iPhone 6S', 20.53], [20.53, 'O Brasil inteiro', 21.48], [21.48, 'só falava em', 22.16],
  [22.16, 'Olimpíada no Rio', 23.91], [23.91, 'E o Vasco', 24.51], [24.51, 'era campeão', 25.42],
  [25.42, 'jogando a Série B.', 26.33], [26.33, 'Dez anos depois', 27.52], [27.52, 'o mundo inteiro mudou', 29.39],
  [29.39, 'O troféu continua', 30.42], [30.42, 'sendo o último', 32.0], [32.0, 'E o Vasco', 32.86],
  [32.86, 'continua esperando o próximo', 34.72],
];
// [fadeInStart, fullStart, fullEnd, fadeOutEnd] to black
export const FADES = [[35.15, 35.85, 36.0, 36.05]];

const idle = (t, k = 1) => Math.sin(t * 1.6) * 0.012 * k;

const STAND = {
  lSh: [0.05, 0, 0.16], rSh: [0.05, 0, -0.16], lEl: [-0.25, 0, 0], rEl: [-0.25, 0, 0],
  lHip: [0, 0, 0.07], rHip: [0, 0, -0.07], lAn: [0, 0, -0.07], rAn: [0, 0, 0.07],
};
function standPose(h, t, extra = {}) {
  const p = { ...STAND, ...extra };
  p.chest = [idle(t) + (extra.chest?.[0] || 0), extra.chest?.[1] || 0, extra.chest?.[2] || 0];
  h.setPose(p);
}
function handOnHip(h, side) {
  const s = side === 'l' ? 1 : -1;
  h.root.updateMatrixWorld(true);
  const Tg = h.root.localToWorld(V(s * 0.21, 0.98, 0.03));
  const P = h.root.localToWorld(V(s * 0.75, 1.15, -0.25));
  const hint = h.root.localToWorld(V(-s, 0, 0)).sub(h.root.getWorldPosition(V(0, 0, 0)));
  ikArm(h, side, Tg, P, hint);
}
// segura o trofeu com as duas maos (posicao no espaco local do root)
function holdTrophy(h, tr, y, z = 0.05, spread = 0.07) {
  tr.position.set(0, y, z);
  h.root.updateMatrixWorld(true);
  for (const [s, k] of [[1, 'l'], [-1, 'r']]) {
    const Tg = h.root.localToWorld(V(s * spread, y + 0.22, z + 0.03));
    const P = h.root.localToWorld(V(s * 0.85, 1.45, -0.3));
    const hint = h.root.localToWorld(V(-s * 0.25, 2.2, 0.5)).sub(h.root.getWorldPosition(V(0, 0, 0)));
    ikArm(h, k, Tg, P, hint);
  }
}

function makeCalendar(day, year, month = 'MAIO', s = 0.88) {
  const cal = panel(0.94, 1.22, calendarTex(day, year, month), { px: 1024, frame: 0x181a1f });
  cal.position.y = -0.61 * s;
  cal.scale.setScalar(s);
  const pivot = new THREE.Group();
  pivot.add(cal);
  pivot.cal = cal;
  return pivot;
}

// ============ S1: calendario 08 MAIO 2016 ============
function shotCal({ makeStage }) {
  const scene = makeStage({ shadowSize: 2.5, sunDir: [-3, 6, 4] });
  const pivot = makeCalendar('08', '2016');
  pivot.position.set(0, 2.06, 0);
  scene.add(pivot);
  const conf = sparks(110, { speed: 0.55, spread: 0.9, gravity: -0.8, life: 2.4, size: 0.022, seed: 12, color: [1, 0.84, 0.35], dir: V(0, -1, 0) });
  conf.position.set(0, 2.2, 0.15); scene.add(conf);
  const c = cam(34);
  return {
    scene, camera: c,
    update(t) {
      const k = easeOut(range(t, 0, 0.6));
      pivot.rotation.x = lerp(-1.25, 0, k) + Math.sin(range(t, 0.6, 1.4) * Math.PI) * -0.07;
      pivot.rotation.z = Math.sin(t * 1.7) * 0.012;
      conf.update(t - 0.35);
      const kk = easeOut(range(t, 0, 2.6));
      const s = shake(t, 0.5);
      place(c, [0.04 + s[0], 1.56 + s[1], lerp(3.15, 2.85, kk)], [0, 1.52, 0]);
      return { dof: { focus: c.position.distanceTo(V(0, 1.5, 0)), aperture: 0.003, maxblur: 0.008 }, bloom: 0.45 };
    },
  };
}

// ============ S2: placar 1 x 1 ============
function shotScore({ makeStage }) {
  const scene = makeStage({ shadowSize: 2.2, sunDir: [-3, 6, 4] });
  const p = panel(1.0, 1.06, (g, w, h) => {
    g.fillStyle = '#12382a'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#d9b64a'; g.lineWidth = w * 0.012; g.strokeRect(w * 0.02, h * 0.02, w * 0.96, h * 0.96);
    T(g, 'MARACANÃ · 08/05/2016', w / 2, h * 0.1, h * 0.05, '#d9b64a');
    fit(g, 'VASCO', w * 0.2, h * 0.245, w * 0.3, h * 0.072, '#ffffff');
    fit(g, 'BOTAFOGO', w * 0.78, h * 0.245, w * 0.36, h * 0.06, '#ffffff');
    T(g, '1', w * 0.3, h * 0.47, h * 0.28, '#ffe066');
    T(g, 'x', w * 0.5, h * 0.47, h * 0.14, '#ffffff');
    T(g, '1', w * 0.7, h * 0.47, h * 0.28, '#ffe066');
    T(g, 'FIM DE JOGO', w / 2, h * 0.66, h * 0.048, '#ffffff');
    T(g, 'AGREGADO 2 x 1', w / 2, h * 0.78, h * 0.062, '#ffe066');
    T(g, 'CAMPEÃO CARIOCA', w / 2, h * 0.89, h * 0.05, '#ffffff');
  }, { px: 1024 });
  p.position.set(0, 1.78, 0); scene.add(p);
  const b = ball(0.13); scene.add(b);
  const c = cam(34);
  return {
    scene, camera: c,
    update(t) {
      p.rotation.y = Math.sin(t * 0.9) * 0.05;
      const k = range(t, 0, 2.7);
      b.position.set(lerp(-0.42, 0.42, k) + Math.sin(t * 1.3) * 0.05, 1.06 + Math.abs(Math.sin(t * 5.4)) * 0.12, 0.55);
      b.rotation.z = -k * 10; b.rotation.x = k * 3.5;
      const kk = easeOut(range(t, 0, 2.7));
      place(c, [0, 1.82, lerp(3.35, 2.95, kk)], [0, 1.74, 0]);
      return { dof: { focus: c.position.distanceTo(V(0, 1.7, 0)), aperture: 0.0025, maxblur: 0.006 }, bloom: 0.45 };
    },
  };
}

// ============ S3: comemoracao com trofeu no alto ============
function shotCheer({ makeStage }) {
  const scene = makeStage({ shadowSize: 2.5, sunDir: [-3, 6, 4] });
  const fan = makeHuman('fan'); fan.root.rotation.y = 0.12; scene.add(fan.root);
  const tr = trophy(0.88); fan.root.add(tr);
  const conf1 = sparks(150, { speed: 1.4, spread: 1.5, gravity: -1.5, life: 2.0, size: 0.02, seed: 5, color: [1, 0.85, 0.35], dir: V(0, 1, 0) });
  conf1.position.set(0, 1.7, 0.25); scene.add(conf1);
  const conf2 = sparks(110, { speed: 1.2, spread: 1.6, gravity: -1.4, life: 2.0, size: 0.018, seed: 9, color: [1, 1, 1], dir: V(0, 1, 0) });
  conf2.position.set(0, 1.7, 0.25); scene.add(conf2);
  const c = cam(34);
  return {
    scene, camera: c,
    update(t) {
      const hop = Math.abs(Math.sin(t * 5.2)) * 0.035;
      fan.root.position.y = hop;
      standPose(fan, t, { chest: [-0.05, 0.05, 0], neck: [-0.18, 0, 0], head: [-0.14, 0, 0], drop: -0.03 - hop * 0.5 });
      holdTrophy(fan, tr, 1.7, 0.02, 0.06);
      fan.setMouth(0.55 + 0.3 * Math.sin(t * 6));
      conf1.update(t - 0.15); conf2.update(t - 1.0);
      const k = easeInOut(range(t, 0, 2.85));
      const s = shake(t, 0.5);
      place(c, [lerp(0.12, -0.04, k) + s[0], lerp(1.52, 1.62, k) + s[1], lerp(3.2, 2.6, k)], [0, lerp(1.46, 1.62, k), 0]);
      return { dof: { focus: c.position.distanceTo(V(0, 1.5, 0)), aperture: 0.003, maxblur: 0.008 }, bloom: 0.55 };
    },
  };
}

// ============ S4: "o mundo era outro" - fan + globo ============
function shotWorld({ makeStage }) {
  const scene = makeStage({ shadowSize: 3, sunDir: [-3, 6, 4] });
  const fan = makeHuman('fan'); fan.root.position.set(-0.16, 0, 0); fan.root.rotation.y = 0.5; scene.add(fan.root);
  const gl = globe(0.27); gl.position.set(0.18, 1.38, 0.12); scene.add(gl);
  const year = textPlane('2016', 0.56, 0.21, { color: '#ffffff' }); year.position.set(0.18, 1.93, 0.1); scene.add(year);
  const c = cam(34);
  return {
    scene, camera: c,
    update(t) {
      standPose(fan, t, { neck: [0.04, 0.3, 0], head: [0.02, 0.26, 0] });
      fan.setMouth(0.02);
      gl.ball.userData.tex.offset.x = t * 0.05;
      gl.rotation.y = Math.sin(t * 0.7) * 0.18;
      gl.position.y = 1.38 + Math.sin(t * 1.5) * 0.018;
      year.position.y = 1.93 + Math.sin(t * 1.5 + 0.5) * 0.012;
      const k = easeInOut(range(t, 0, 3.15));
      const s = shake(t, 0.5);
      place(c, [lerp(0.3, 0.08, k) + s[0], 1.44 + s[1], lerp(3.45, 3.15, k)], [0.06, lerp(1.34, 1.42, k), 0]);
      return { dof: { focus: c.position.distanceTo(V(0, 1.4, 0)), aperture: 0.0025, maxblur: 0.007 }, bloom: 0.4 };
    },
  };
}

// ============ S5: Pokemon GO ============
function shotPokemon({ makeStage }) {
  const scene = makeStage({ shadowSize: 2.0, sunDir: [-3, 6, 4] });
  const ph = phone(0.62, 1.16, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#1b447a'); grd.addColorStop(1, '#0c1f38');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    fit(g, 'POKÉMON GO', w / 2, h * 0.13, w * 0.88, h * 0.105, '#ffd23f');
    const cx = w / 2, cy = h * 0.44, r = w * 0.26;
    g.fillStyle = '#e8443a'; g.beginPath(); g.arc(cx, cy, r, Math.PI, 0); g.closePath(); g.fill();
    g.fillStyle = '#f4f4f4'; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI); g.closePath(); g.fill();
    g.strokeStyle = '#15161a'; g.lineWidth = w * 0.026; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(cx - r, cy); g.lineTo(cx + r, cy); g.stroke();
    g.fillStyle = '#f4f4f4'; g.beginPath(); g.arc(cx, cy, r * 0.32, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = '#ff3535'; g.lineWidth = w * 0.06; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx - r * 0.95, cy - r * 0.95); g.lineTo(cx + r * 0.95, cy + r * 0.95);
    g.moveTo(cx + r * 0.95, cy - r * 0.95); g.lineTo(cx - r * 0.95, cy + r * 0.95); g.stroke();
    fit(g, 'AINDA NÃO EXISTIA', w / 2, h * 0.74, w * 0.88, h * 0.09, '#ffffff');
    fit(g, 'JULHO DE 2016', w / 2, h * 0.86, w * 0.7, h * 0.05, '#8fc7ff');
  }, { px: 640 });
  ph.position.set(0.14, 1.6, 0); scene.add(ph);
  const eg = egg(1); eg.position.set(-0.26, 1.32, 0.22); scene.add(eg);
  const q = textPlane('?', 0.22, 0.31, { color: '#ffd23f' }); q.position.set(-0.26, 1.72, 0.22); scene.add(q);
  const c = cam(34);
  return {
    scene, camera: c,
    update(t) {
      ph.rotation.y = lerp(-0.32, 0.12, easeInOut(range(t, 0, 2.65)));
      ph.rotation.z = Math.sin(t * 1.5) * 0.02;
      ph.position.y = 1.6 + Math.sin(t * 1.8) * 0.02;
      eg.position.y = 1.32 + Math.sin(t * 2.2) * 0.03;
      eg.rotation.y = t * 0.8;
      q.position.y = 1.72 + Math.sin(t * 2.2 + 0.4) * 0.03;
      q.rotation.z = Math.sin(t * 2.6) * 0.12;
      const k = easeOut(range(t, 0, 2.65));
      const s = shake(t, 0.4);
      place(c, [0.02 + s[0], 1.58 + s[1], lerp(2.95, 2.65, k)], [0, 1.58, 0]);
      return { dof: { focus: c.position.distanceTo(V(0.1, 1.58, 0)), aperture: 0.003, maxblur: 0.007 }, bloom: 0.45 };
    },
  };
}

// ============ S6: TikTok nao existia ============
function shotTikTok({ makeStage }) {
  const scene = makeStage({ shadowSize: 2.0, sunDir: [-3, 6, 4] });
  const ph = phone(0.66, 1.2, (g, w, h) => {
    g.fillStyle = '#0a0a0c'; g.fillRect(0, 0, w, h);
    const cy = h * 0.4;
    T(g, 'TikTok', w / 2 + w * 0.016, cy, h * 0.125, '#25f4ee');
    T(g, 'TikTok', w / 2 - w * 0.016, cy, h * 0.125, '#fe2c55');
    T(g, 'TikTok', w / 2, cy, h * 0.125, '#ffffff');
    g.strokeStyle = '#ff3030'; g.lineWidth = w * 0.06; g.lineCap = 'round';
    g.beginPath(); g.moveTo(w * 0.15, h * 0.23); g.lineTo(w * 0.85, h * 0.57);
    g.moveTo(w * 0.85, h * 0.23); g.lineTo(w * 0.15, h * 0.57); g.stroke();
    fit(g, 'NEM PENSAR', w / 2, h * 0.74, w * 0.84, h * 0.075, '#ffffff');
    T(g, '0 VÍDEOS', w / 2, h * 0.85, h * 0.05, '#8a8f98');
  }, { px: 640, color: 0x22242a });
  ph.position.set(0, 1.62, 0); scene.add(ph);
  const c = cam(34);
  return {
    scene, camera: c,
    update(t) {
      const base = lerp(0.42, -0.32, easeInOut(range(t, 0, 1.1)));
      ph.rotation.y = base + Math.sin(t * 24) * 0.14 * Math.exp(-t * 1.6);
      ph.rotation.z = Math.sin(t * 21) * 0.06 * Math.exp(-t * 1.5);
      ph.position.y = 1.62 + Math.sin(t * 1.8) * 0.02;
      const k = easeOut(range(t, 0, 3.0));
      place(c, [0, 1.6, lerp(2.9, 2.6, k)], [0, 1.6, 0]);
      return { dof: { focus: c.position.distanceTo(V(0, 1.6, 0)), aperture: 0.003, maxblur: 0.007 }, bloom: 0.45 };
    },
  };
}

// ============ S7: iPhone 6S ============
function shotIphone({ makeStage }) {
  const scene = makeStage({ shadowSize: 2.2, sunDir: [-3, 6, 4] });
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.32, 0.72, 48), new THREE.MeshStandardMaterial({ color: 0x1a1b20, roughness: 0.45, metalness: 0.4 }));
  ped.position.y = 0.36; ped.receiveShadow = true; scene.add(ped);
  const ph = phone(0.68, 1.34, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, w, h);
    grd.addColorStop(0, '#14161c'); grd.addColorStop(1, '#3a2a1a');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    fit(g, 'iPhone', w / 2, h * 0.36, w * 0.84, h * 0.17, '#ffffff');
    fit(g, '6S', w / 2, h * 0.53, w * 0.62, h * 0.24, '#e8c987');
    fit(g, 'O CELULAR DO MOMENTO', w / 2, h * 0.70, w * 0.84, h * 0.04, '#9aa1ab');
    T(g, '2016', w / 2, h * 0.81, h * 0.07, '#ffffff');
  }, { px: 640, color: 0xd8c49a });
  ph.position.set(0, 1.45, 0); scene.add(ph);
  const glow = glowSprite(0xfff2d0, 1.6); glow.position.set(0, 1.42, -0.4); glow.material.opacity = 0.28; scene.add(glow);
  const c = cam(34);
  return {
    scene, camera: c,
    update(t) {
      ph.rotation.y = lerp(-0.5, 0.32, easeInOut(range(t, 0, 3.3)));
      ph.position.y = 1.45 + Math.sin(t * 1.7) * 0.025;
      glow.material.opacity = 0.24 + 0.06 * Math.sin(t * 2.2);
      const k = easeOut(range(t, 0, 3.3));
      const s = shake(t, 0.4);
      place(c, [0.06 + s[0], 1.52 + s[1], lerp(3.1, 2.85, k)], [0, 1.42, 0]);
      return { dof: { focus: c.position.distanceTo(V(0, 1.35, 0)), aperture: 0.0025, maxblur: 0.006 }, bloom: 0.55 };
    },
  };
}

// ============ S8: Olimpiada no Rio ============
function shotRings({ makeStage }) {
  const scene = makeStage({ shadowSize: 2.5, sunDir: [-3, 6, 4] });
  const rg = olympicRings(0.72); rg.position.set(0, 1.52, 0); scene.add(rg);
  const label = textPlane('RIO 2016', 0.9, 0.24, { color: '#ffffff' }); label.position.set(0, 2.14, -0.25); scene.add(label);
  // tocha
  const torch = new THREE.Group();
  const hMat = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.5, metalness: 0.5 });
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.04, 0.14, 20), new THREE.MeshPhysicalMaterial({ color: 0xd9c07a, metalness: 0.9, roughness: 0.3 }));
  bowl.position.y = 0.32; torch.add(bowl);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.022, 0.32, 16), hMat); stem.position.y = 0.04; torch.add(stem);
  const flame = glowSprite(0xffb040, 0.34); flame.position.y = 0.47; torch.add(flame);
  const flame2 = glowSprite(0xfff0c0, 0.16); flame2.position.y = 0.44; torch.add(flame2);
  torch.position.set(-0.3, 1.28, 0.16); torch.rotation.z = 0.2; scene.add(torch);
  const c = cam(36);
  return {
    scene, camera: c,
    update(t) {
      rg.rotation.y = Math.sin(t * 0.8) * 0.22;
      rg.position.y = 1.52 + Math.sin(t * 1.5) * 0.02;
      torch.position.y = 1.28 + Math.sin(t * 1.9) * 0.02;
      flame.scale.setScalar(0.3 + 0.06 * Math.sin(t * 13) + 0.03 * Math.sin(t * 21));
      flame2.scale.setScalar(0.15 + 0.04 * Math.sin(t * 17));
      const k = easeInOut(range(t, 0, 3.3));
      const s = shake(t, 0.5);
      place(c, [lerp(0.28, -0.1, k) + s[0], lerp(1.52, 1.6, k) + s[1], lerp(3.05, 2.8, k)], [0, lerp(1.62, 1.58, k), 0]);
      return { dof: { focus: c.position.distanceTo(V(0, 1.55, 0)), aperture: 0.0025, maxblur: 0.006 }, bloom: 0.6 };
    },
  };
}

// ============ S9: campeao jogando a Serie B ============
function shotSerieB({ makeStage }) {
  const scene = makeStage({ shadowSize: 3, sunDir: [-3, 6, 4] });
  const cr = crate(0.8, 1.0, 0.6, (g, w, h) => {
    g.fillStyle = '#e9e4d6'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#15161a'; g.lineWidth = w * 0.03; g.strokeRect(w * 0.03, h * 0.06, w * 0.94, h * 0.88);
    fit(g, 'SÉRIE B', w / 2, h * 0.42, w * 0.84, h * 0.42, '#15161a');
    T(g, '2016', w / 2, h * 0.74, h * 0.13, '#c8102e');
  });
  cr.position.set(0, 0.5, 0); scene.add(cr);
  const fan = makeHuman('fan'); fan.root.position.set(0, 1.0, 0); fan.root.rotation.y = 0.08; scene.add(fan.root);
  const tr = trophy(0.78); fan.root.add(tr);
  const c = cam(38);
  return {
    scene, camera: c,
    update(t) {
      standPose(fan, t, { chest: [-0.06, 0.04, 0], neck: [-0.1, -0.05, 0], head: [-0.06, -0.05, 0] });
      fan.setMouth(0.55 + 0.25 * Math.sin(t * 6));
      // trofeu na mao direita levantada
      const hop = Math.abs(Math.sin(t * 4.6)) * 0.02;
      fan.root.position.y = 1.0 + hop;
      tr.position.set(0.32, 1.78, 0.03);
      fan.root.updateMatrixWorld(true);
      const Tg = fan.root.localToWorld(V(0.32, 1.87, 0.06));
      const P = fan.root.localToWorld(V(0.95, 1.6, -0.25));
      const hint = fan.root.localToWorld(V(0.3, 2.8, 0.8)).sub(fan.root.getWorldPosition(V(0, 0, 0)));
      ikArm(fan, 'r', Tg, P, hint);
      handOnHip(fan, 'l');
      const k = easeOut(range(t, 0, 2.75));
      const s = shake(t, 0.4);
      place(c, [lerp(0.32, 0.16, k) + s[0], lerp(1.5, 1.62, k) + s[1], lerp(5.5, 5.1, k)], [0, lerp(1.9, 1.86, k), 0]);
      return { dof: { focus: c.position.distanceTo(V(0, 1.9, 0)), aperture: 0.002, maxblur: 0.006 }, bloom: 0.5 };
    },
  };
}

// ============ S10: calendario vira 2026 ============
function shotFlip({ makeStage }) {
  const scene = makeStage({ shadowSize: 2.5, sunDir: [-3, 6, 4] });
  const pivot = new THREE.Group(); pivot.position.set(0, 2.06, 0); pivot.scale.setScalar(0.88); scene.add(pivot);
  const back = panel(0.94, 1.22, calendarTex('08', '2026', 'MAIO'), { px: 1024, frame: 0x181a1f });
  back.position.y = -0.61; pivot.add(back);
  const frontPivot = new THREE.Group(); pivot.add(frontPivot);
  const front = panel(0.94, 1.22, calendarTex('08', '2016', 'MAIO'), { px: 1024, frame: 0x181a1f });
  front.position.set(0, -0.61, 0.035); frontPivot.add(front);
  const conf = sparks(120, { speed: 0.8, spread: 1.0, gravity: -1.2, life: 1.8, size: 0.022, seed: 31, color: [1, 0.84, 0.35], dir: V(0, 1, 0) });
  conf.position.set(0, 1.25, 0.25); scene.add(conf);
  const c = cam(34);
  return {
    scene, camera: c,
    update(t) {
      const fall = easeIn(range(t, 0.3, 0.78));
      frontPivot.position.y = -1.45 * fall;
      frontPivot.rotation.z = 0.55 * fall;
      frontPivot.visible = t < 0.82;
      const pop = easeOut(range(t, 0.5, 0.95));
      const bounce = t > 0.85 ? 1 + 0.07 * Math.sin((t - 0.85) * 16) * Math.exp(-(t - 0.85) * 5) : 1;
      back.scale.setScalar(Math.max(0.001, pop) * bounce);
      pivot.rotation.z = Math.sin(t * 1.7) * 0.01;
      const k = easeOut(range(t, 0, 2.8));
      const s = shake(t, t > 0.8 && t < 1.2 ? 2.5 * Math.exp(-(t - 0.8) * 8) : 0.4);
      place(c, [0.04 + s[0], 1.56 + s[1], lerp(3.15, 2.85, k)], [0, 1.52, 0]);
      conf.update(t - 0.85);
      return { dof: { focus: c.position.distanceTo(V(0, 1.5, 0)), aperture: 0.003, maxblur: 0.008 }, bloom: 0.45 };
    },
  };
}

// ============ S11: trofeu na vitrine ============
function makeCase(x = 0, z = 0) {
  const g = new THREE.Group();
  const ped = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.95, 0.52), new THREE.MeshStandardMaterial({ color: 0x1b1c21, roughness: 0.55 }));
  ped.position.y = 0.475; g.add(ped);
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.05, 0.56), new THREE.MeshStandardMaterial({ color: 0x2a2c33, roughness: 0.4, metalness: 0.5 }));
  top.position.y = 0.95; g.add(top);
  const cs = glassCase(0.6, 0.78, 0.42); cs.position.y = 0.975; g.add(cs);
  const tr = trophy(0.95); tr.position.y = 1.0; g.add(tr);
  const plq = textPlane('08 · 05 · 2016', 0.5, 0.075, { color: '#ffd84a' }); plq.position.set(0, 0.84, 0.263); g.add(plq);
  g.position.set(x, 0, z);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
function shotCase({ makeStage }) {
  const scene = makeStage({ shadowSize: 2.2, sunDir: [-3, 7, 4] });
  scene.add(makeCase(0, 0));
  const c = cam(34);
  return {
    scene, camera: c,
    update(t) {
      const k = easeInOut(range(t, 0, 2.55));
      const s = shake(t, 0.4);
      place(c, [lerp(0.28, 0.02, k) + s[0], lerp(1.66, 1.56, k) + s[1], lerp(2.95, 2.3, k)], [0, lerp(1.46, 1.5, k), 0]);
      return { dof: { focus: c.position.distanceTo(V(0, 1.45, 0)), aperture: 0.003, maxblur: 0.008 }, bloom: 0.4 };
    },
  };
}

// ============ S12: o Vasco esperando o proximo ============
function shotWaiting({ makeStage }) {
  const scene = makeStage({ shadowSize: 3, sunDir: [-3, 6, 4] });
  const cs = makeCase(0.24, -0.25); scene.add(cs);
  const fan = makeHuman('fan'); fan.root.position.set(-0.2, 0, 0.02); fan.root.rotation.y = 0.32; scene.add(fan.root);
  const tw = tumbleweed(0.13); scene.add(tw);
  const c = cam(34);
  return {
    scene, camera: c,
    update(t) {
      standPose(fan, t, {
        chest: [0.08, 0.04, 0], neck: [0.28, 0.12, 0], head: [0.24, 0.1, 0],
        lSh: [0.12, 0, 0.1], rSh: [0.12, 0, -0.1], lEl: [-0.42, 0, 0], rEl: [-0.42, 0, 0],
      });
      fan.setMouth(0.22 + 0.18 * Math.sin(t * 1.3));
      // tufo de poeira rolando
      const k = range(t, 0.5, 3.6);
      const rolling = k > 0 && k < 1;
      tw.visible = rolling;
      if (rolling) {
        tw.position.set(lerp(-0.75, 0.85, k), 0.14, 0.62);
        tw.inner.rotation.z = -k * 14; tw.inner.rotation.x = k * 5;
      }
      const kk = easeInOut(range(t, 0, 4.1));
      const s = shake(t, 0.45);
      place(c, [lerp(0.0, 0.02, kk) + s[0], lerp(1.5, 1.44, kk) + s[1], lerp(2.7, 3.75, kk)], [0.03, lerp(1.34, 1.28, kk), -0.05]);
      return { dof: { focus: c.position.distanceTo(V(0, 1.3, 0)), aperture: 0.0025, maxblur: 0.007 }, bloom: 0.4 };
    },
  };
}

export const SHOTS = [
  { start: 0.0, end: 2.6, build: shotCal },
  { start: 2.6, end: 5.3, build: shotScore },
  { start: 5.3, end: 8.15, build: shotCheer },
  { start: 8.15, end: 11.3, build: shotWorld },
  { start: 11.3, end: 13.95, build: shotPokemon },
  { start: 13.95, end: 17.0, build: shotTikTok },
  { start: 17.0, end: 20.3, build: shotIphone },
  { start: 20.3, end: 23.65, build: shotRings },
  { start: 23.65, end: 26.4, build: shotSerieB },
  { start: 26.4, end: 29.2, build: shotFlip },
  { start: 29.2, end: 31.75, build: shotCase },
  { start: 31.75, end: DURATION + 1, build: shotWaiting },
];
