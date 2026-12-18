import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const shadow = o => { o.traverse(c => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } }); return o; };

export function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function T(g, text, x, y, size, color, o = {}) {
  g.font = `${o.weight || 800} ${size}px ${o.font || 'Cap'}`;
  g.textAlign = o.align || 'center';
  g.textBaseline = o.baseline || 'middle';
  g.fillStyle = color;
  if (o.stroke) { g.lineWidth = o.strokeW || size * 0.1; g.strokeStyle = o.stroke; g.lineJoin = 'round'; g.strokeText(text, x, y); }
  g.fillText(text, x, y);
}

export function fit(g, text, x, y, maxW, size, color, o = {}) {
  g.font = `${o.weight || 800} ${size}px ${o.font || 'Cap'}`;
  while (g.measureText(text).width > maxW && size > 8) { size *= 0.94; g.font = `${o.weight || 800} ${size}px ${o.font || 'Cap'}`; }
  T(g, text, x, y, size, color, o);
  return size;
}

// painel com moldura escura e face desenhada em canvas
export function panel(w, h, draw, o = {}) {
  const px = o.px || 1024;
  const tex = canvasTex(px, Math.round(px * h / w), draw);
  const grp = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, o.d ?? 0.05),
    new THREE.MeshStandardMaterial({ color: o.frame ?? 0x15171c, roughness: 0.65 }));
  grp.add(body);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w * (o.inset ?? 0.92), h * (o.inset ?? 0.92)),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72 }));
  face.position.z = (o.d ?? 0.05) / 2 + 0.002;
  grp.add(face);
  grp.face = face; grp.tex = tex;
  return shadow(grp);
}

export function textPlane(text, w, h, o = {}) {
  const px = o.px || 1024;
  const tex = canvasTex(px, Math.round(px * h / w), (g, cw, ch) => {
    g.clearRect(0, 0, cw, ch);
    fit(g, text, cw / 2, ch / 2, cw * 0.96, ch * 0.84, o.color || '#ffffff', { weight: o.weight || 900, stroke: o.stroke, strokeW: o.strokeW });
  });
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  return m;
}

export function phone(w, h, draw, o = {}) {
  const grp = new THREE.Group();
  const bodyMat = new THREE.MeshPhysicalMaterial({ color: o.color ?? 0xe8eaee, metalness: 0.8, roughness: 0.28, clearcoat: 0.6 });
  const body = new THREE.Mesh(new RoundedBoxGeometry(w, h, w * 0.1, 5, w * 0.13), bodyMat);
  grp.add(body);
  const tex = canvasTex(o.px || 640, Math.round((o.px || 640) * h / w), draw);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.9, h * 0.92), new THREE.MeshBasicMaterial({ map: tex }));
  screen.position.z = w * 0.05 + 0.003;
  grp.add(screen);
  const cam = new THREE.Mesh(new THREE.CircleGeometry(w * 0.03, 16), new THREE.MeshBasicMaterial({ color: 0x101014 }));
  cam.position.set(0, h * 0.455, w * 0.05 + 0.004);
  grp.add(cam);
  grp.tex = tex; grp.screen = screen;
  return shadow(grp);
}

export function trophy(s = 1) {
  const gold = new THREE.MeshPhysicalMaterial({ color: 0xffc247, metalness: 1, roughness: 0.22, clearcoat: 0.4, side: THREE.DoubleSide });
  const goldDark = new THREE.MeshPhysicalMaterial({ color: 0xc4902a, metalness: 1, roughness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.5 });
  const g = new THREE.Group();
  const pts = [[0, 0.07], [0.062, 0.07], [0.06, 0.09], [0.032, 0.10], [0.022, 0.13], [0.02, 0.23], [0.03, 0.26],
    [0.075, 0.30], [0.105, 0.38], [0.118, 0.48], [0.118, 0.56], [0.108, 0.60]];
  const lathe = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 64), gold);
  g.add(lathe);
  for (const sx of [-1, 1]) {
    const hd = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.011, 10, 28, Math.PI * 1.2), gold);
    hd.position.set(sx * 0.115, 0.46, 0);
    hd.rotation.z = sx > 0 ? -Math.PI * 0.62 : Math.PI * 1.1;
    g.add(hd);
  }
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.055, 40), dark);
  base.position.y = 0.028; g.add(base);
  const plq = new THREE.Mesh(new THREE.CylinderGeometry(0.077, 0.079, 0.022, 40), goldDark);
  plq.position.y = 0.036; g.add(plq);
  g.scale.setScalar(s);
  return shadow(g);
}

export function ball(r = 0.11) {
  const tex = canvasTex(1024, 512, (g, w, h) => {
    g.fillStyle = '#f4f2ec'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#15161a';
    const pent = (cx, cy, size) => {
      g.beginPath();
      for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / 5; const x = cx + Math.cos(a) * size, y = cy + Math.sin(a) * size; i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.closePath(); g.fill();
    };
    for (let row = 0; row < 3; row++) for (let col = 0; col < 6; col++) pent((col + (row % 2) * 0.5) * w / 6, (row + 0.5) * h / 3, w * 0.052);
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 40, 24), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 }));
  return shadow(m);
}

export function olympicRings(s = 1) {
  const g = new THREE.Group();
  const cols = [0x0081c8, 0xfcb131, 0x15161a, 0x00a651, 0xee334e];
  const pos = [[-0.44, 0.15], [0, 0.15], [0.44, 0.15], [-0.22, -0.1], [0.22, -0.1]];
  pos.forEach(([x, y], i) => {
    const t = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.032, 20, 64),
      new THREE.MeshPhysicalMaterial({ color: cols[i], metalness: 0.2, roughness: 0.3, clearcoat: 0.6 }));
    t.position.set(x, y, 0);
    g.add(t);
  });
  g.scale.setScalar(s);
  return shadow(g);
}

export function egg(s = 1) {
  const tex = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#f7f5ef'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#46a04e';
    const blobs = [[0.2, 0.25, 0.07], [0.6, 0.2, 0.05], [0.8, 0.45, 0.06], [0.35, 0.55, 0.08], [0.65, 0.75, 0.07], [0.15, 0.8, 0.05], [0.5, 0.45, 0.04]];
    for (const [x, y, r] of blobs) { g.beginPath(); g.ellipse(x * w, y * h, r * w, r * h * 0.8, 0.4, 0, Math.PI * 2); g.fill(); }
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.15, 40, 32), new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.3, clearcoat: 0.5 }));
  m.scale.set(0.86, 1.12, 0.86);
  m.scale.multiplyScalar(s);
  return shadow(m);
}

export function globe(r = 0.3) {
  const tex = canvasTex(1024, 512, (g, w, h) => {
    g.fillStyle = '#1f6fb5'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#3fa34d';
    const blobs = [[0.17, 0.32, 0.075, 0.12], [0.19, 0.62, 0.06, 0.16], [0.5, 0.3, 0.06, 0.1], [0.52, 0.58, 0.05, 0.12],
      [0.78, 0.32, 0.1, 0.16], [0.84, 0.68, 0.07, 0.09], [0.37, 0.25, 0.03, 0.05]];
    for (const [x, y, rx, ry] of blobs) { g.beginPath(); g.ellipse(x * w, y * h, rx * w, ry * h, 0.3, 0, Math.PI * 2); g.fill(); }
  });
  tex.wrapS = THREE.RepeatWrapping;
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 32), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 }));
  m.userData.tex = tex;
  // suporte
  const g = new THREE.Group();
  g.add(m);
  const arc = new THREE.Mesh(new THREE.TorusGeometry(r + 0.035, 0.012, 8, 48, Math.PI * 1.15), new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.4, metalness: 0.6 }));
  arc.rotation.z = Math.PI * 0.93; g.add(arc);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.05, 0.1, 16), new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.4, metalness: 0.6 }));
  stem.position.y = -(r + 0.08); g.add(stem);
  g.ball = m;
  return shadow(g);
}

// calendario: teto com argolas, folha com texto
export function calendarTex(day, year, month = 'MAIO', color = '#c8102e') {
  return (g, w, h) => {
    g.fillStyle = '#f4f1e8'; g.fillRect(0, 0, w, h);
    g.fillStyle = color; g.fillRect(0, 0, w, h * 0.17);
    T(g, month, w / 2, h * 0.09, h * 0.115, '#ffffff');
    fit(g, day, w / 2, h * 0.46, w * 0.86, h * 0.44, '#14161a');
    fit(g, year, w / 2, h * 0.80, w * 0.8, h * 0.15, '#14161a');
    g.fillStyle = '#b9b4a4';
    for (let i = 0; i < 8; i++) { g.beginPath(); g.arc(w * (0.1 + i * 0.114), h * 0.025, w * 0.018, 0, Math.PI * 2); g.fill(); }
  };
}

export function crate(w, h, d, drawFront, o = {}) {
  const M = { color: o.frame ?? 0x8a6a45 };
  const mat = new THREE.MeshStandardMaterial({ color: 0x9b7a52, roughness: 0.8 });
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat));
  const tex = canvasTex(o.px || 768, Math.round((o.px || 768) * (h * 0.8) / (w * 0.85)), drawFront);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.85, h * 0.8), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75 }));
  face.position.z = d / 2 + 0.003;
  grp.add(face);
  // tiras de madeira
  const strip = new THREE.MeshStandardMaterial({ color: 0x6f5334, roughness: 0.85 });
  for (const y of [h / 2 - 0.03, -h / 2 + 0.03]) { const s = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.055, 0.03), strip); s.position.set(0, y, d / 2 + 0.005); grp.add(s); }
  return shadow(grp);
}

// caixa de vidro (vitrine)
export function glassCase(w, h, d) {
  const grp = new THREE.Group();
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xcfe6f5, transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false });
  const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), glass);
  box.position.y = h / 2;
  box.renderOrder = 3;
  grp.add(box);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d)),
    new THREE.LineBasicMaterial({ color: 0xdff0ff, transparent: true, opacity: 0.75 }));
  edges.position.y = h / 2;
  grp.add(edges);
  return grp;
}

export function tumbleweed(r = 0.13) {
  const g = new THREE.Group();
  const wire = new THREE.MeshBasicMaterial({ color: 0x9c7a4b, wireframe: true });
  const s = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), wire);
  g.add(s);
  g.inner = s;
  return g;
}
