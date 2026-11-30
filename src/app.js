/* ============================================================
   拾光圣诞 · 把回忆藏进一棵星光
   粒子圣诞树 + 照片星尘 + 手势交互
   ============================================================ */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

const TAU = Math.PI * 2;
const TREE_H = 14.0;
const TREE_R = 4.5;
const TIERS = 7;            // 树冠分层
const BRANCHES = 18;        // 每层枝条数
const N_DUST = 68000;       // 针叶
const N_LIGHT = 11500;      // 枝梢灯珠
const N_GARLAND = 6400;     // 金色螺旋缎带
const N_GROUND = 1500;      // 树下雪地碎光
const N_SNOW = 2200;
const N_SPARK = 30;

// 圆锥半径（y 为世界高度）
function coneRadius(y) {
  const t = Math.max(0, Math.min(1, y / TREE_H));
  return TREE_R * Math.pow(1 - t, 0.95);
}
const surfRadius = t => TREE_R * Math.pow(1 - Math.max(0, Math.min(1, t)), 0.95);
const isFile = location.protocol === 'file:';

/* ------------------------------ 基础 ------------------------------ */
const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x000000, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 400);
camera.position.set(0, 6.2, 36.5);
camera.lookAt(0, 6.25, 0);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight), 0.28, 0.26, 0.82
);
composer.addPass(bloom);
if (location.search.includes('nobloom')) bloom.enabled = false;
composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
composer.setSize(window.innerWidth, window.innerHeight);

const world = new THREE.Group();          // 整体（视差/旋转）
world.position.y = 0;
// ZYX：绕 z 的倾斜放在最后一步、作用于世界空间。
// 否则倾斜轴会被自转（rotation.y）带着转，屏幕上看就像树在摇头而不是被推向一侧。
world.rotation.order = 'ZYX';
scene.add(world);

const state = {
  mode: 'tree',
  morph: 1,
  morphTarget: 1,
  spin: 1,
  glow: 1,
  dust: 1,
  size: 1,
  photoLimit: 18,
  garland: 1,
  showStar: true,
  showFrame: true,
  showSnow: true,
  photos: [],
  pointer: { x: 0, y: 0 },
  camZ: 36.5,           // 滚轮 / 复位控制的基础机位，双手拉开在这上面做乘法
  drag: { on: false, lastX: 0, rot: 0 },
  userRot: 0,
  time: 0
};

/* ---------------------------- 随机与贴图 ---------------------------- */
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function glowTexture() {
  const s = 128, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  rg.addColorStop(0, 'rgba(255,252,242,1)');
  rg.addColorStop(0.22, 'rgba(255,236,198,.62)');
  rg.addColorStop(0.55, 'rgba(255,214,150,.14)');
  rg.addColorStop(1, 'rgba(255,200,120,0)');
  g.fillStyle = rg; g.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* 四芒星：两条细长菱形的光刺 + 柔和核心，避免出现圆盘状光斑 */
function flareTexture() {
  const s = 256, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  g.translate(s / 2, s / 2);
  g.globalCompositeOperation = 'lighter';

  // 光刺（细长菱形），先横向再纵向
  for (let i = 0; i < 2; i++) {
    g.save();
    g.rotate(i * Math.PI / 2);
    const lg = g.createLinearGradient(-s * 0.5, 0, s * 0.5, 0);
    lg.addColorStop(0, 'rgba(255,236,198,0)');
    lg.addColorStop(0.5, 'rgba(255,248,228,.95)');
    lg.addColorStop(1, 'rgba(255,236,198,0)');
    g.fillStyle = lg;
    g.beginPath();
    g.moveTo(-s * 0.5, 0);
    g.quadraticCurveTo(0, -s * 0.012, s * 0.5, 0);
    g.quadraticCurveTo(0, s * 0.012, -s * 0.5, 0);
    g.closePath(); g.fill();
    g.restore();
  }

  // 核心
  const core = g.createRadialGradient(0, 0, 0, 0, 0, s * 0.055);
  core.addColorStop(0, 'rgba(255,255,252,1)');
  core.addColorStop(0.45, 'rgba(255,246,220,.72)');
  core.addColorStop(1, 'rgba(255,226,170,0)');
  g.fillStyle = core;
  g.beginPath(); g.arc(0, 0, s * 0.055, 0, TAU); g.fill();

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* 树顶五角星：细线勾勒的空心星 + 极淡光核 */
function starTexture(points = 5) {
  const s = 256, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  g.translate(s / 2, s / 2);

  const R = s * 0.235, r = R * 0.44;
  const star = () => {
    g.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const rad = i % 2 ? r : R;
      const a = -Math.PI / 2 + i * Math.PI / points;
      const x = Math.cos(a) * rad, y = Math.sin(a) * rad;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.closePath();
  };

  // 极淡的内核
  const core = g.createRadialGradient(0, 0, 0, 0, 0, R * 1.05);
  core.addColorStop(0, 'rgba(248,252,244,.26)');
  core.addColorStop(0.55, 'rgba(226,240,226,.07)');
  core.addColorStop(1, 'rgba(210,230,214,0)');
  g.fillStyle = core; g.beginPath(); g.arc(0, 0, R * 1.05, 0, TAU); g.fill();

  // 细线描边（主轮廓）
  star();
  g.lineWidth = s * 0.026;
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(255,252,240,.98)';
  g.shadowColor = 'rgba(255,238,200,.9)';
  g.shadowBlur = s * 0.07;
  g.stroke();
  g.shadowBlur = s * 0.03;
  g.stroke();
  g.shadowBlur = 0;

  // 内圈细描边，制造金属线感
  g.save();
  g.scale(0.9, 0.9);
  star();
  g.lineWidth = s * 0.011;
  g.strokeStyle = 'rgba(255,246,224,.5)';
  g.stroke();
  g.restore();

  // 顶点的小亮点
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < points; i++) {
    const a = -Math.PI / 2 + i * TAU / points;
    const x = Math.cos(a) * R * 0.98, y = Math.sin(a) * R * 0.98;
    const d = g.createRadialGradient(x, y, 0, x, y, s * 0.045);
    d.addColorStop(0, 'rgba(252,255,250,.95)');
    d.addColorStop(1, 'rgba(220,240,222,0)');
    g.fillStyle = d; g.beginPath(); g.arc(x, y, s * 0.045, 0, TAU); g.fill();
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function photoTexture(img) {
  const S = 512, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const cx = S / 2, cy = S / 2, R = S * 0.4;

  // 外发光
  const halo = g.createRadialGradient(cx, cy, R * 0.9, cx, cy, S * 0.5);
  halo.addColorStop(0, 'rgba(255,226,172,.52)');
  halo.addColorStop(0.55, 'rgba(255,208,140,.18)');
  halo.addColorStop(1, 'rgba(255,200,120,0)');
  g.fillStyle = halo; g.beginPath(); g.arc(cx, cy, S * 0.5, 0, TAU); g.fill();

  // 圆形照片
  g.save();
  g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.clip();
  if (img) {
    const scale = Math.max((R * 2) / img.width, (R * 2) / img.height);
    const w = img.width * scale, h = img.height * scale;
    g.drawImage(img, cx - w / 2, cy - h / 2, w, h);
    const vg = g.createRadialGradient(cx, cy, R * 0.55, cx, cy, R);
    vg.addColorStop(0, 'rgba(8,10,18,0)');
    vg.addColorStop(1, 'rgba(8,10,18,.55)');
    g.fillStyle = vg; g.fillRect(cx - R, cy - R, R * 2, R * 2);
  } else {
    // 空位：磨砂玻璃球，透出一点松枝的绿和暖灯的光
    const bg = g.createRadialGradient(cx - R * 0.34, cy - R * 0.44, 0, cx, cy, R * 1.05);
    bg.addColorStop(0, 'rgba(118,142,158,.62)');
    bg.addColorStop(0.24, 'rgba(64,94,112,.78)');
    bg.addColorStop(0.6, 'rgba(28,52,68,.87)');
    bg.addColorStop(1, 'rgba(8,20,30,.93)');
    g.fillStyle = bg; g.fillRect(cx - R, cy - R, R * 2, R * 2);
    const sp = g.createRadialGradient(cx + R * 0.1, cy + R * 0.15, 0, cx, cy, R * 0.9);
    sp.addColorStop(0, 'rgba(255,226,180,.5)');
    sp.addColorStop(0.45, 'rgba(214,224,200,.14)');
    sp.addColorStop(1, 'rgba(255,190,120,0)');
    g.fillStyle = sp; g.beginPath(); g.arc(cx, cy, R * 0.9, 0, TAU); g.fill();
    // 玻璃反光
    const gl = g.createRadialGradient(cx - R * 0.42, cy - R * 0.46, 0, cx - R * 0.42, cy - R * 0.46, R * 0.7);
    gl.addColorStop(0, 'rgba(255,255,250,.5)');
    gl.addColorStop(1, 'rgba(255,255,250,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(cx - R * 0.4, cy - R * 0.44, R * 0.7, 0, TAU); g.fill();
    for (let i = 0; i < 14; i++) {
      const a2 = Math.random() * TAU, rr = Math.random() * R * 0.75;
      const x2 = cx + Math.cos(a2) * rr, y2 = cy + Math.sin(a2) * rr;
      const d2 = g.createRadialGradient(x2, y2, 0, x2, y2, S * 0.02);
      d2.addColorStop(0, 'rgba(255,246,222,.85)');
      d2.addColorStop(1, 'rgba(255,220,160,0)');
      g.fillStyle = d2; g.beginPath(); g.arc(x2, y2, S * 0.02, 0, TAU); g.fill();
    }
  }
  g.restore();

  // 金色外环（粗、亮、带辉光）
  g.save();
  g.shadowColor = 'rgba(255,206,132,.85)';
  g.shadowBlur = S * 0.075;
  g.beginPath(); g.arc(cx, cy, R, 0, TAU);
  g.lineWidth = S * 0.032;
  const ring = g.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
  ring.addColorStop(0, 'rgba(255,246,214,1)');
  ring.addColorStop(0.32, 'rgba(228,186,122,.98)');
  ring.addColorStop(0.66, 'rgba(255,234,188,1)');
  ring.addColorStop(1, 'rgba(214,172,112,.95)');
  g.strokeStyle = ring; g.stroke();
  g.restore();

  // 环上高光（左上弧）
  g.save();
  g.beginPath(); g.arc(cx, cy, R, Math.PI * 1.05, Math.PI * 1.55);
  g.lineWidth = S * 0.012; g.strokeStyle = 'rgba(255,255,246,.85)'; g.stroke();
  g.restore();

  // 内圈细线
  g.beginPath(); g.arc(cx, cy, R * 0.945, 0, TAU);
  g.lineWidth = S * 0.0035; g.strokeStyle = 'rgba(255,236,198,.3)'; g.stroke();

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const TEX_GLOW = glowTexture();
const TEX_STAR = starTexture(5);
const TEX_SPARK = flareTexture();

/* ---------------------------- 粒子材质 ---------------------------- */
const VERT = `
attribute vec3 aFrom;
attribute vec3 aTo;
attribute vec3 aColor;
attribute float aSize;
attribute float aRnd;
uniform float uMorph, uTime, uPR, uSize, uFade, uGold, uFresh;
varying vec3 vColor;
varying float vA;
void main(){
  float m = uMorph;
  vec3 p = mix(aFrom, aTo, m);
  float s1 = sin(uTime * 0.85 + aRnd * 6.2831);
  p.x += s1 * 0.045;
  p.y += sin(uTime * 0.62 + aRnd * 9.7) * 0.035;
  p.z += cos(uTime * 0.74 + aRnd * 5.1) * 0.04;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uSize * uPR * (60.0 / max(-mv.z, 0.4));

  // 离开树形态时，绿针叶褪成金色星尘
  float lum = dot(aColor, vec3(0.299, 0.587, 0.114));
  // 亮度别再按原针叶颜色拉开：0.30+1.55*lum 会让深色针叶变成暗金，聚成一块块
  // 斑驳的暗团（而且星云一转，暗块就跑到另一边去），看着像「这块没有星光」
  vec3 goldCol = vec3(1.0, 0.86, 0.62) * (0.62 + lum * 0.62);
  // 花环形态：松针更鲜亮的草绿
  vec3 freshCol = vec3(0.4, 0.84, 0.24) * (0.82 + lum * 0.72);
  vColor = mix(mix(aColor, goldCol, uGold), freshCol, uFresh);
  vA = uFade * (0.62 + 0.38 * (0.5 + 0.5 * s1));
}`;

const FRAG = `
uniform float uAlpha;
uniform float uHard;
varying vec3 vColor;
varying float vA;
void main(){
  vec2 uv = gl_PointCoord - 0.5;
  float d = length(uv);
  if (d > 0.5) discard;
  float a = pow(1.0 - d * 2.0, mix(1.25, 2.9, uHard));
  gl_FragColor = vec4(vColor * a * vA * uAlpha, a * vA);
}`;

function dustMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMorph: { value: 1 },
      uTime: { value: 0 },
      uPR: { value: renderer.getPixelRatio() },
      uSize: { value: 1 },
      uFade: { value: 1 },
      uGold: { value: 0 },
      uFresh: { value: 0 },
      uHard: { value: 0 },
      uAlpha: { value: 0.3 }
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending
  });
}

/* ---------------------------- 形态目标 ---------------------------- */
function tierFlare(y) {
  const f = ((y / TREE_H) * TIERS) % 1;
  return 1 + 0.055 * Math.pow(1 - f, 3);
}
function treeTargets(n, seed, out) {
  // 分层枝叶：每层从枝根朝外垂下，层界处微微外扩形成「裙边」。
  const rnd = mulberry32(seed);
  for (let i = 0; i < n; i++) {
    const t = 1 - Math.pow(1 - rnd(), 0.58);
    const tier = Math.min(TIERS - 1, Math.floor(t * TIERS));
    const tierTop = ((tier + 1) / TIERS) * TREE_H;
    const tierBot = (tier / TIERS) * TREE_H;
    const span = tierTop - tierBot;
    const yTop = tierTop - rnd() * 0.18 * span;
    // 一半针叶直接铺满层内体积，让树体看起来是实心的
    if (rnd() < 0.56) {
      const uu = Math.pow(rnd(), 0.62);
      const a = rnd() * TAU;
      const yy = Math.max(0.05, yTop - span * (0.06 + 0.9 * uu));
      const rr = coneRadius(yy) * tierFlare(yy) * Math.sqrt(rnd()) * 1.0;
      out[i * 3] = Math.cos(a) * rr;
      out[i * 3 + 1] = yy + (rnd() - 0.5) * 0.18;
      out[i * 3 + 2] = Math.sin(a) * rr;
      continue;
    }
    const b = Math.floor(rnd() * BRANCHES);
    const u = Math.pow(rnd(), 0.4);
    const spread = 0.12 + 0.3 * u;
    const ang = (b / BRANCHES) * TAU + (tier % 2) * (TAU / BRANCHES * 0.5) + (rnd() - 0.5) * spread;
    const tipY = tierBot + span * (0.16 + rnd() * 0.14);
    const y = yTop + (tipY - yTop) * Math.pow(u, 1.2);
    const rad = Math.min(coneRadius(y) * 1.01,
      coneRadius(yTop) * tierFlare(yTop) * (0.12 + 0.9 * u));
    const jr = 0.1 + 0.3 * u;
    const jy = 0.2 + 0.3 * u;
    out[i * 3] = Math.cos(ang) * rad + (rnd() - 0.5) * jr * 2;
    out[i * 3 + 1] = Math.max(0.02, y + (rnd() - 0.5) * jy * 2);
    out[i * 3 + 2] = Math.sin(ang) * rad + (rnd() - 0.5) * jr * 2;
  }
}

// 枝梢灯珠：沿每层枝条的末端排成一串，形成放射状光纹
function lightTargets(n, seed, out) {
  const rnd = mulberry32(seed);
  for (let i = 0; i < n; i++) {
    const arc = rnd() < 0.72;                            // 72% 贴枝条，28% 满天星
    if (arc) {
      const t = 1 - Math.pow(1 - rnd(), 0.55);
      const tier = Math.min(TIERS - 1, Math.floor(t * TIERS));
      const tierTop = ((tier + 1) / TIERS) * TREE_H;
      const tierBot = (tier / TIERS) * TREE_H;
      const b = Math.floor(rnd() * BRANCHES);
      const ang = (b / BRANCHES) * TAU + (tier % 2) * (TAU / BRANCHES * 0.5) + (rnd() - 0.5) * 0.035;
      const u = 0.42 + 0.56 * Math.pow(rnd(), 0.55);
      const R = coneRadius(tierTop) * 0.99;
      const tipY = tierBot + (tierTop - tierBot) * 0.05;
      const rad = R * (0.14 + 0.86 * u) + (rnd() - 0.5) * 0.1;
      const y = tierTop + (tipY - tierTop) * Math.pow(u, 1.3) + (rnd() - 0.5) * 0.16;
      out[i * 3] = Math.cos(ang) * rad;
      out[i * 3 + 1] = y;
      out[i * 3 + 2] = Math.sin(ang) * rad;
    } else {
      const t = 1 - Math.pow(1 - rnd(), 0.62);
      const a = rnd() * TAU;
      const r = surfRadius(t) * (0.5 + 0.52 * Math.pow(rnd(), 0.7));
      out[i * 3] = Math.cos(a) * r;
      out[i * 3 + 1] = t * TREE_H;
      out[i * 3 + 2] = Math.sin(a) * r;
    }
  }
}

function scatterTargets(n, seed, out) {
  // 星尘撒在一个圆柱里（绕树轴），不用大方盒。
  // 方盒是 54×26×22 的扁平大块，竖屏里只截得到中间一条，粒子被摊到极稀，
  // 看上去就是「这一大片怎么没有星光」；圆柱的密度在视锥里均匀得多。
  const rnd = mulberry32(seed);
  for (let i = 0; i < n; i++) {
    const a = rnd() * TAU;
    const r = 1.6 + Math.pow(rnd(), 0.55) * 15.0;
    out[i * 3] = Math.cos(a) * r;
    out[i * 3 + 1] = -2.5 + rnd() * 23.5;
    out[i * 3 + 2] = Math.sin(a) * r * 0.62 - 1.2;
  }
}

function bloomTargets(n, seed, out) {
  // 星芒绽放：粒子散成星海，由几枚巨大四角星芒做主角
  const rnd = mulberry32(seed);
  for (let i = 0; i < n; i++) {
    const a = rnd() * TAU;
    const d = Math.pow(rnd(), 0.6) * 26;
    out[i * 3] = Math.cos(a) * d * 1.25;
    out[i * 3 + 1] = 8.4 + Math.sin(a) * d * 0.72;
    out[i * 3 + 2] = (rnd() - 0.5) * 16;
  }
}

/* 星光爱心：隐式心形 (x²+y²-1)³ = x²y³ 圈出区域。
   取点不是均匀撒满，而是照原片的三层结构来：
     ① 轮廓带（贴边最密）—— 心形的「线」靠它撑住
     ② 中轴光柱 —— 星光顺着心口往下淌的那道亮线
     ③ 内部散点 —— 稀一点，让心形中间透气得像夜空
   均匀填充看上去只是一团灰雾，分不出这是颗心。 */
const HEART_Y = 6.35;      // 心形中心高度（比树心略低：竖屏里顶上要留出文案的位置）
const HEART_H = 7.8;       // 心形总高（世界单位）。原片那颗心只占屏幕一半宽，
                           // 之前 9.2 在竖屏里直接被裁掉两侧
const HEART_K = HEART_H / 2.2;   // 隐式心形纵向跨度约 2.2（-0.98 … 1.22）
const HEART_CY = 0.12;     // 隐式坐标的纵向中心
const HEART_XK = 1.12;     // 横向拉宽系数：照原片心形宽高比 ≈1.2 再放宽一点（1.05 时偏瘦）

/* 加深心口的凹槽：隐式心形自带的那个凹太浅，照片沿着轮廓一摆，顶上就成了一条
   平直的横线，完全不像心。把靠近中轴的场整体下压一点，V 形凹口就出来了；
   边界半径是解方程算的，所以照片、粒子、星芒会自动跟着新形状走。 */
const heartG = (x, y) => {
  const yy = y + 0.32 * Math.exp(-(x * x) / 0.15);
  return Math.pow(x * x + yy * yy - 1, 3) - x * x * yy * yy * yy;
};

/* 从心形中心朝各方向量出边界半径。心形关于中心是星形区域，
   所以「角度 → 半径」这张表就足够描述轮廓，比解析解好使。 */
const HEART_RT = (() => {
  const N = 360, tab = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU, ca = Math.cos(a), sa = Math.sin(a);
    let lo = 0, hi = 2.2;
    for (let k = 0; k < 24; k++) {
      const mid = (lo + hi) * 0.5;
      if (heartG(ca * mid, sa * mid) <= 0) lo = mid; else hi = mid;
    }
    tab[i] = lo;
  }
  return tab;
})();

function heartRadius(a) {
  const N = HEART_RT.length;
  const f = (((a / TAU) % 1) + 1) % 1 * N;
  const i = Math.floor(f), t = f - i;
  return HEART_RT[i % N] * (1 - t) + HEART_RT[(i + 1) % N] * t;
}

/* 沿轮廓按「弧长」取点：照片要均匀躺在这条线上，按角度取会在心口凹处挤成一堆 */
const HEART_CONTOUR = (() => {
  const N = HEART_RT.length, pts = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU, r = HEART_RT[i];
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const cum = [0];
  for (let i = 1; i <= N; i++) {
    const p = pts[i % N], q = pts[i - 1];
    cum.push(cum[i - 1] + Math.hypot(p[0] - q[0], p[1] - q[1]));
  }
  return { pts, cum, total: cum[N] };
})();

function heartPointAt(u) {
  const { pts, cum, total } = HEART_CONTOUR;
  const d = ((((u % 1) + 1) % 1)) * total;
  let lo = 0, hi = cum.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid; else hi = mid;
  }
  const seg = cum[lo + 1] - cum[lo] || 1;
  const t = (d - cum[lo]) / seg;
  const a = pts[lo % pts.length], b = pts[(lo + 1) % pts.length];
  return [(a[0] + (b[0] - a[0]) * t) * HEART_XK, a[1] + (b[1] - a[1]) * t];
}

/* 沿轮廓的「星团」中心：粒子围着这些点成簇落下，
   才会看到一簇一簇的星，而不是一层均匀的灰雾。 */
const HEART_KNOTS = (() => {
  const N = 46, pts = [];
  for (let k = 0; k < N; k++) pts.push(heartPointAt(k / N));
  return pts;
})();

function heartTargets(n, seed, out) {
  const rnd = mulberry32(seed);
  const KN = HEART_KNOTS.length;
  const jit = () => rnd() + rnd() + rnd() - 1.5;   // 近似正态，±1.5
  let i = 0, guard = 0;
  while (i < n && guard < n * 80) {
    guard++;
    const pick = rnd();
    let x, y, puff;

    if (pick < 0.44) {
      // ① 轮廓星团：围着轮廓上的簇心散开，一团一团地亮
      const kp = HEART_KNOTS[(rnd() * KN) | 0];
      x = kp[0] + jit() * 0.09;
      y = kp[1] + jit() * 0.09;
      puff = 0.34;
    } else if (pick < 0.70) {
      // ② 中心光核：原片心口比边缘更亮，是一团柔光而不是一条硬光柱。
      //    早先是 0.1 宽的「光柱」，结果在中心劈出一条深色缝（左右两半被割开），
      //    中间那道缝就是用户看到的「这块没有星光」。改成高斯核心：越靠中轴越密，
      //    但宽度随高度变化，摊得开，不会形成边界。
      y = -1.04 + rnd() * 2.04;
      const sig = 0.30 + 0.20 * (1 - Math.min(1, Math.abs(y)));   // 心口宽、心尖收
      let g1 = 0;
      // Box-Muller，一维够用
      const u1 = Math.max(1e-6, rnd()), u2 = rnd();
      g1 = Math.sqrt(-2 * Math.log(u1)) * Math.cos(TAU * u2) * 0.5;
      x = g1 * sig;
      if (heartG(x, y) > -0.01) continue;
      puff = 0.45;
    } else {
      // ③ 内部：按面积均匀薄薄撒一层底噪。
      //    早先按「簇心成团」撒，结果一堆一团堆成灰雾块，看着像污渍；
      //    内部要的是均匀细点，颗粒感交给星芒层去撑。
      if (rnd() < 0.22) continue;
      const a = rnd() * TAU;
      const r = heartRadius(a) * Math.pow(rnd(), 0.62) * 0.97;   // 0.62 → 中心略密
      x = Math.cos(a) * r;
      y = Math.sin(a) * r;
      if (heartG(x, y) > -0.004) continue;
      puff = 0.42;                        // z 薄一点，叠不出厚雾
    }

    // 轮廓只留极小的溢出。之前放到 0.06 时，左下 / 右下的星团会明显
    // 鼓到心形外面，看着像两团污渍，心也就不规则了。
    if (pick < 0.44 && heartG(x, y) > 0.012) continue;

    const z = (rnd() < 0.5 ? -1 : 1) * Math.pow(rnd(), 0.72) * puff;
    out[i * 3] = x * HEART_XK * HEART_K + (rnd() - 0.5) * 0.10;
    out[i * 3 + 1] = HEART_Y + (y - HEART_CY) * HEART_K + (rnd() - 0.5) * 0.10;
    out[i * 3 + 2] = z + (rnd() - 0.5) * 0.10;
    i++;
  }
}

/* 圣诞花环：不是粒子堆，而是一张 1500px 的手绘松枝贴图。
   粒子只在形变过程中飞成一圈，随后淡出，由贴图接管——
   只有这样才有针叶、枝条、霜白和暖灯的质感。 */
const WREATH_R = 4.82;     // 环中心线半径（世界单位）
const WREATH_T = 1.61;     // 环带半宽（世界单位）
const WREATH_Y = 7.0;      // 环心高度
// 花环整体缩放：0.88 + 0.02（淡入）≈ 0.90。页面启动的版本提示里也会报这个值，
// 对不上就说明看到的是旧页面。
// 尺寸迭代记录：1.19（初版）→ 1.04 → 0.86 → 0.75（偏小）→ 0.80（仍偏小）→ 0.90
const WREATH_SCALE = 0.88;
const WREATH_BUNCH = 300;  // 形变过渡用的粒子束数

const WR_S = 1500;         // 贴图边长
const WR_RP = 455;         // 环中心线半径（贴图像素）
const WR_TP = 152;         // 环带半宽（贴图像素）
const WR_K = WREATH_R / WR_RP;     // 贴图像素 → 世界单位
const WR_PLANE = WR_S * WR_K;      // 贴图平面尺寸

function hash2(a, b) {
  let h = (a | 0) * 374761393 + (b | 0) * 668265263;
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

function wreathTargets(n, seed, out) {
  const rnd = mulberry32(seed);
  const per = n / WREATH_BUNCH;      // 每束粒子数
  const NEEDLES = 17;                // 每束针数
  const SEG = 5;                     // 每根针的粒子段数
  const needTotal = NEEDLES * SEG;

  for (let i = 0; i < n; i++) {
    const bi = Math.floor(i / per);
    const k = i - bi * per;
    const ang = (bi / WREATH_BUNCH) * TAU + (rnd() - 0.5) * (TAU / WREATH_BUNCH) * 0.55;

    if (k < needTotal) {
      // ---- 松针：一根针 = 若干粒子沿射线排布，形成细密的枝叶纤维 ----
      const ni = Math.floor(k / SEG);
      const st = (k - ni * SEG) / (SEG - 1);        // 0 针根 .. 1 针尖
      const h1 = hash2(bi, ni), h2 = hash2(bi + 7, ni * 3 + 1), h3 = hash2(bi * 5, ni + 11);

      const side = h1 < 0.76 ? 1 : -1;             // 多数朝外炸开
      const r0 = WREATH_R + (h2 - 0.5) * WREATH_T * 0.85;
      const len = WREATH_T * (0.3 + h3 * (side > 0 ? 0.92 : 0.3));
      const bend = (h2 - 0.5) * 0.055;              // 针尖的弯曲
      const rr = r0 + side * len * st;
      const aa = ang + (h1 - 0.5) * 0.035 + bend * st * st;
      const zz = (h3 - 0.5) * WREATH_T * 0.9;

      out[i * 3] = Math.cos(aa) * rr;
      out[i * 3 + 1] = WREATH_Y + Math.sin(aa) * rr;
      out[i * 3 + 2] = zz;
      continue;
    }

    // ---- 环体：扁截面填充，撑出厚实的绿色环带 ----
    const u = Math.sqrt(rnd());
    const phi = rnd() * TAU;
    const rr = WREATH_R + Math.cos(phi) * u * WREATH_T * 1.02;
    out[i * 3] = Math.cos(ang) * rr;
    out[i * 3 + 1] = WREATH_Y + Math.sin(ang) * rr;
    out[i * 3 + 2] = Math.sin(phi) * u * WREATH_T * 0.56;
  }
}

const MODE_FN = {
  tree: treeTargets,
  scatter: scatterTargets,
  bloom: bloomTargets,
  wreath: wreathTargets,
  heart: heartTargets
};

/* ---------------------------- 星尘主体 ---------------------------- */
const dustGeo = new THREE.BufferGeometry();
const dustFrom = new Float32Array(N_DUST * 3);
const dustTo = new Float32Array(N_DUST * 3);
const dustCol = new Float32Array(N_DUST * 3);
const dustSize = new Float32Array(N_DUST);
const dustRnd = new Float32Array(N_DUST);

{
  const rnd = mulberry32(20241224);
  const cDeep = new THREE.Color(0x082a17);   // 深松绿
  const cMid = new THREE.Color(0x1f7040);    // 枝叶绿
  const cLite = new THREE.Color(0x4e9c63);   // 受光亮绿
  const cFrost = new THREE.Color(0xa9d0b3);  // 霜白
  const tmp = new THREE.Color();
  for (let i = 0; i < N_DUST; i++) {
    const r = rnd();
    if (r < 0.62) tmp.copy(cDeep).lerp(cMid, 0.15 + rnd() * 0.6);
    else if (r < 0.92) tmp.copy(cMid).lerp(cLite, rnd() * 0.5);
    else if (r < 0.985) tmp.copy(cLite).lerp(cFrost, rnd() * 0.45);
    else tmp.copy(cFrost);
    dustCol[i * 3] = tmp.r; dustCol[i * 3 + 1] = tmp.g; dustCol[i * 3 + 2] = tmp.b;
    dustSize[i] = 1.3 + rnd() * 1.7;
    dustRnd[i] = rnd();
  }
  // 初始：散落后再聚拢
  scatterTargets(N_DUST, 77, dustFrom);
  treeTargets(N_DUST, 20241224, dustTo);
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustTo.slice(), 3));
  dustGeo.setAttribute('aFrom', new THREE.BufferAttribute(dustFrom, 3));
  dustGeo.setAttribute('aTo', new THREE.BufferAttribute(dustTo, 3));
  dustGeo.setAttribute('aColor', new THREE.BufferAttribute(dustCol, 3));
  dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dustSize, 1));
  dustGeo.setAttribute('aRnd', new THREE.BufferAttribute(dustRnd, 1));
  dustGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 6.5, 0), 40);
}
const dustMat = dustMaterial();
dustMat.uniforms.uAlpha.value = 0.32;
const dustPoints = new THREE.Points(dustGeo, dustMat);
dustPoints.renderOrder = 2;
world.add(dustPoints);

/* ---------------------------- 金色螺旋缎带 ---------------------------- */
const garGeo = new THREE.BufferGeometry();
{
  const gFrom = new Float32Array(N_GARLAND * 3);
  const gTo = new Float32Array(N_GARLAND * 3);
  const gCol = new Float32Array(N_GARLAND * 3);
  const gSize = new Float32Array(N_GARLAND);
  const gRnd = new Float32Array(N_GARLAND);
  const warm = new THREE.Color(0xfff8e2);
  const gold = new THREE.Color(0xffcf82);
  const tmp = new THREE.Color();
  const rnd = mulberry32(9911);
  const turns = 5.0;
  for (let i = 0; i < N_GARLAND; i++) {
    const strand = i % 2;                       // 两股并行，缠成一条缎带
    const t = i / (N_GARLAND - 1);
    const a = t * TAU * turns + strand * 0.55;
    const r = Math.max(0.16, surfRadius(t) * 1.035) + (rnd() - 0.5) * 0.05;
    const y = t * TREE_H * 0.92 + Math.sin(t * 46 + strand) * 0.02;
    gTo[i * 3] = Math.cos(a) * r;
    gTo[i * 3 + 1] = y;
    gTo[i * 3 + 2] = Math.sin(a) * r;
    gFrom[i * 3] = (rnd() - 0.5) * 26;
    gFrom[i * 3 + 1] = 2 + rnd() * 14;
    gFrom[i * 3 + 2] = (rnd() - 0.5) * 10;
    const tw = 0.5 + 0.5 * Math.sin(i * 0.09);
    tmp.copy(gold).lerp(warm, 0.12 + tw * 0.42);
    gCol[i * 3] = tmp.r; gCol[i * 3 + 1] = tmp.g; gCol[i * 3 + 2] = tmp.b;
    gSize[i] = 1.05 + tw * 0.9 + rnd() * 0.3;
    gRnd[i] = rnd();
  }
  garGeo.setAttribute('position', new THREE.BufferAttribute(gTo.slice(), 3));
  garGeo.setAttribute('aFrom', new THREE.BufferAttribute(gFrom, 3));
  garGeo.setAttribute('aTo', new THREE.BufferAttribute(gTo, 3));
  garGeo.setAttribute('aColor', new THREE.BufferAttribute(gCol, 3));
  garGeo.setAttribute('aSize', new THREE.BufferAttribute(gSize, 1));
  garGeo.setAttribute('aRnd', new THREE.BufferAttribute(gRnd, 1));
  garGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 7, 0), 20);
}
const garMat = dustMaterial();
garMat.uniforms.uAlpha.value = 0.36;
const garland = new THREE.Points(garGeo, garMat);
garland.renderOrder = 3;
world.add(garland);

/* ---------------------------- 枝梢灯珠 ---------------------------- */
const lightGeo = new THREE.BufferGeometry();
{
  const lTo = new Float32Array(N_LIGHT * 3);
  const lFrom = new Float32Array(N_LIGHT * 3);
  const lCol = new Float32Array(N_LIGHT * 3);
  const lSize = new Float32Array(N_LIGHT);
  const lRnd = new Float32Array(N_LIGHT);
  const rnd = mulberry32(5150);
  const cWarm = new THREE.Color(0xffe9b8);
  const cGold = new THREE.Color(0xffc46e);
  const cCool = new THREE.Color(0xe9f4ff);
  const tmp = new THREE.Color();
  lightTargets(N_LIGHT, 7727, lTo);
  for (let i = 0; i < N_LIGHT; i++) {
    const r = rnd();
    if (r < 0.62) tmp.copy(cWarm).lerp(cGold, rnd() * 0.5);
    else if (r < 0.9) tmp.copy(cGold);
    else tmp.copy(cCool);
    lCol[i * 3] = tmp.r; lCol[i * 3 + 1] = tmp.g; lCol[i * 3 + 2] = tmp.b;
    lSize[i] = 0.8 + Math.pow(rnd(), 1.8) * 1.15;
    lRnd[i] = rnd();
    lFrom[i * 3] = (rnd() - 0.5) * 24;
    lFrom[i * 3 + 1] = 2 + rnd() * 15;
    lFrom[i * 3 + 2] = (rnd() - 0.5) * 10;
  }
  lightGeo.setAttribute('position', new THREE.BufferAttribute(lTo.slice(), 3));
  lightGeo.setAttribute('aFrom', new THREE.BufferAttribute(lFrom, 3));
  lightGeo.setAttribute('aTo', new THREE.BufferAttribute(lTo, 3));
  lightGeo.setAttribute('aColor', new THREE.BufferAttribute(lCol, 3));
  lightGeo.setAttribute('aSize', new THREE.BufferAttribute(lSize, 1));
  lightGeo.setAttribute('aRnd', new THREE.BufferAttribute(lRnd, 1));
  lightGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 7, 0), 20);
}
const lightMat = dustMaterial();
lightMat.uniforms.uAlpha.value = 0.28;
const lightPoints = new THREE.Points(lightGeo, lightMat);
lightPoints.renderOrder = 4;
world.add(lightPoints);

/* ---------------------------- 树下雪地碎光 ---------------------------- */
const groundGeo = new THREE.BufferGeometry();
{
  const p = new Float32Array(N_GROUND * 3);
  const c = new Float32Array(N_GROUND * 3);
  const s = new Float32Array(N_GROUND);
  const r = new Float32Array(N_GROUND);
  const rnd = mulberry32(3033);
  const tmp = new THREE.Color();
  for (let i = 0; i < N_GROUND; i++) {
    const a = rnd() * TAU;
    const rad = 2.4 + Math.pow(rnd(), 0.55) * 3.6;
    p[i * 3] = Math.cos(a) * rad;
    p[i * 3 + 1] = -0.05 + Math.pow(rnd(), 1.6) * 0.5;
    p[i * 3 + 2] = Math.sin(a) * rad * 0.82;
    tmp.setHSL(0.11, 0.28, 0.55 + rnd() * 0.42);
    c[i * 3] = tmp.r; c[i * 3 + 1] = tmp.g; c[i * 3 + 2] = tmp.b;
    s[i] = 0.35 + Math.pow(rnd(), 2) * 1.5;
    r[i] = rnd();
  }
  groundGeo.setAttribute('position', new THREE.BufferAttribute(p, 3));
  groundGeo.setAttribute('aFrom', new THREE.BufferAttribute(p.slice(), 3));
  groundGeo.setAttribute('aTo', new THREE.BufferAttribute(p.slice(), 3));
  groundGeo.setAttribute('aColor', new THREE.BufferAttribute(c, 3));
  groundGeo.setAttribute('aSize', new THREE.BufferAttribute(s, 1));
  groundGeo.setAttribute('aRnd', new THREE.BufferAttribute(r, 1));
  groundGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 12);
}
const groundMat = dustMaterial();
groundMat.uniforms.uAlpha.value = 0.34;
const groundPoints = new THREE.Points(groundGeo, groundMat);
groundPoints.renderOrder = 3;
world.add(groundPoints);

/* ---------------------------- 挂饰：彩球 / 礼物盒 / 铃铛 / 蝴蝶结 ---------------------------- */
function cvTex(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function rgbOf(hex) { const c = new THREE.Color(hex); return [c.r * 255, c.g * 255, c.b * 255]; }
function rgba(hex, k, a = 1) {
  const v = rgbOf(hex).map(x => Math.min(255, Math.round(x * k)));
  return `rgba(${v[0]},${v[1]},${v[2]},${a})`;
}
function glowHalo(g, S, r0, color) {
  const h = g.createRadialGradient(S / 2, S / 2, r0, S / 2, S / 2, S * 0.5);
  h.addColorStop(0, color);
  h.addColorStop(1, 'rgba(255,190,110,0)');
  g.fillStyle = h; g.fillRect(0, 0, S, S);
}

function ballTexture(hex, S = 128, halo = 1) {
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), cx = S / 2, R = S * 0.30;
  if (halo > 0) glowHalo(g, S, R * 0.8, `rgba(255,214,150,${0.30 * halo})`);
  const sph = g.createRadialGradient(cx - R * 0.34, cx - R * 0.38, R * 0.05, cx, cx, R * 1.04);
  sph.addColorStop(0, rgba(hex, 3.0));
  sph.addColorStop(0.3, rgba(hex, 1.55));
  sph.addColorStop(0.62, rgba(hex, 0.95));
  sph.addColorStop(1, rgba(hex, 0.24));
  g.fillStyle = sph; g.beginPath(); g.arc(cx, cx, R, 0, TAU); g.fill();
  const hl = g.createRadialGradient(cx - R * 0.36, cx - R * 0.44, 0, cx - R * 0.36, cx - R * 0.44, R * 0.55);
  hl.addColorStop(0, 'rgba(255,255,252,.92)');
  hl.addColorStop(1, 'rgba(255,255,252,0)');
  g.fillStyle = hl; g.beginPath(); g.arc(cx - R * 0.34, cx - R * 0.42, R * 0.55, 0, TAU); g.fill();
  // 金色挂扣
  g.fillStyle = 'rgba(255,228,176,.95)';
  g.fillRect(cx - S * 0.018, cx - R - S * 0.045, S * 0.036, S * 0.05);
  g.strokeStyle = 'rgba(255,228,176,.85)'; g.lineWidth = S * 0.012;
  g.beginPath(); g.arc(cx, cx - R - S * 0.05, S * 0.028, Math.PI * 0.9, TAU * 0.6); g.stroke();
  return cvTex(c);
}

function giftTexture(boxHex, ribHex, S = 160, halo = 1) {
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const w = S * 0.56, h = S * 0.5, x = (S - w) / 2, y = S * 0.34;
  if (halo > 0) glowHalo(g, S, S * 0.2, `rgba(255,208,140,${0.22 * halo})`);
  // 盒身
  const bg = g.createLinearGradient(x, y, x + w, y + h);
  bg.addColorStop(0, rgba(boxHex, 0.62));
  bg.addColorStop(0.45, rgba(boxHex, 1.25));
  bg.addColorStop(1, rgba(boxHex, 0.5));
  g.fillStyle = bg; g.fillRect(x, y, w, h);
  // 盒盖
  const lid = g.createLinearGradient(x, y, x, y + h * 0.3);
  lid.addColorStop(0, rgba(boxHex, 1.5));
  lid.addColorStop(1, rgba(boxHex, 0.85));
  g.fillStyle = lid; g.fillRect(x - S * 0.02, y - S * 0.05, w + S * 0.04, S * 0.11);
  // 金色缎带
  g.fillStyle = rgba(ribHex, 1.35);
  g.fillRect(x + w / 2 - S * 0.022, y - S * 0.05, S * 0.044, h + S * 0.05);
  g.fillRect(x, y + h * 0.55, w, S * 0.028);
  g.strokeStyle = rgba(ribHex, 0.55); g.lineWidth = S * 0.004;
  g.strokeRect(x, y, w, h);
  // 蝴蝶结
  g.save();
  g.translate(x + w / 2, y - S * 0.05);
  g.fillStyle = rgba(ribHex, 1.5);
  g.beginPath(); g.ellipse(-S * 0.05, -S * 0.015, S * 0.048, S * 0.032, -0.4, 0, TAU); g.fill();
  g.beginPath(); g.ellipse(S * 0.05, -S * 0.015, S * 0.048, S * 0.032, 0.4, 0, TAU); g.fill();
  g.fillStyle = rgba(ribHex, 2.0);
  g.beginPath(); g.arc(0, -S * 0.012, S * 0.016, 0, TAU); g.fill();
  g.restore();
  return cvTex(c);
}

function bellTexture(S = 160, halo = 1) {
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), cx = S / 2, cy = S * 0.5;
  if (halo > 0) glowHalo(g, S, S * 0.16, `rgba(255,206,130,${0.28 * halo})`);
  const gold = 0xf2c471;
  const bd = g.createLinearGradient(cx - S * 0.2, 0, cx + S * 0.2, 0);
  bd.addColorStop(0, rgba(gold, 0.55));
  bd.addColorStop(0.35, rgba(gold, 1.5));
  bd.addColorStop(0.62, rgba(gold, 1.1));
  bd.addColorStop(1, rgba(gold, 0.42));
  // 钟体
  g.beginPath();
  g.moveTo(cx - S * 0.085, cy - S * 0.12);
  g.bezierCurveTo(cx - S * 0.075, cy + S * 0.02, cx - S * 0.165, cy + S * 0.06, cx - S * 0.175, cy + S * 0.1);
  g.lineTo(cx + S * 0.175, cy + S * 0.1);
  g.bezierCurveTo(cx + S * 0.165, cy + S * 0.06, cx + S * 0.075, cy + S * 0.02, cx + S * 0.085, cy - S * 0.12);
  g.closePath();
  g.fillStyle = bd; g.fill();
  g.strokeStyle = rgba(0xfff0cc, 0.9); g.lineWidth = S * 0.008; g.stroke();
  // 底部横档 + 铃舌
  g.fillStyle = rgba(gold, 1.7);
  g.fillRect(cx - S * 0.185, cy + S * 0.1, S * 0.37, S * 0.028);
  g.beginPath(); g.arc(cx, cy + S * 0.155, S * 0.036, 0, TAU); g.fill();
  // 顶部环
  g.strokeStyle = rgba(gold, 1.5); g.lineWidth = S * 0.022;
  g.beginPath(); g.arc(cx, cy - S * 0.155, S * 0.036, 0, TAU); g.stroke();
  return cvTex(c);
}

function bowTexture(S = 160, halo = 1) {
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), cx = S / 2, cy = S * 0.5;
  if (halo > 0) glowHalo(g, S, S * 0.18, `rgba(255,120,110,${0.18 * halo})`);
  const red = 0xd0342c;
  const loop = (sx, rot) => {
    g.save(); g.translate(cx, cy); g.rotate(rot);
    const gr = g.createLinearGradient(-S * 0.2, 0, S * 0.2, 0);
    gr.addColorStop(0, rgba(red, 0.7));
    gr.addColorStop(0.5, rgba(red, 1.6));
    gr.addColorStop(1, rgba(red, 0.6));
    g.fillStyle = gr;
    g.beginPath(); g.ellipse(sx, 0, S * 0.15, S * 0.095, 0, 0, TAU); g.fill();
    g.strokeStyle = rgba(0xffd9c0, 0.35); g.lineWidth = S * 0.006; g.stroke();
    g.restore();
  };
  loop(-S * 0.14, -0.18);
  loop(S * 0.14, 0.18);
  // 飘带
  g.fillStyle = rgba(red, 1.2);
  g.beginPath();
  g.moveTo(cx - S * 0.03, cy); g.quadraticCurveTo(cx - S * 0.12, cy + S * 0.16, cx - S * 0.16, cy + S * 0.19);
  g.lineTo(cx - S * 0.07, cy + S * 0.17); g.quadraticCurveTo(cx - S * 0.02, cy + S * 0.1, cx + S * 0.01, cy);
  g.fill();
  g.fillStyle = rgba(red, 1.35);
  g.beginPath();
  g.moveTo(cx + S * 0.03, cy); g.quadraticCurveTo(cx + S * 0.11, cy + S * 0.15, cx + S * 0.15, cy + S * 0.18);
  g.lineTo(cx + S * 0.06, cy + S * 0.16); g.quadraticCurveTo(cx + S * 0.02, cy + S * 0.09, cx - S * 0.01, cy);
  g.fill();
  // 结点
  const kn = g.createRadialGradient(cx - S * 0.01, cy - S * 0.01, 0, cx, cy, S * 0.05);
  kn.addColorStop(0, rgba(0xffe0d0, 1.2));
  kn.addColorStop(1, rgba(red, 1.1));
  g.fillStyle = kn; g.beginPath(); g.arc(cx, cy, S * 0.042, 0, TAU); g.fill();
  return cvTex(c);
}

const TEX_ORNAMENT = {
  ballRed: ballTexture(0xd8443a),
  ballGold: ballTexture(0xe8a54a),
  ballBlue: ballTexture(0x4a7fc4),
  ballGreen: ballTexture(0x2f8a55),
  ballSilver: ballTexture(0xcfd8dc),
  giftRed: giftTexture(0xc0281f, 0xf0c26a),
  giftGreen: giftTexture(0x1f6b40, 0xf0c26a),
  giftGold: giftTexture(0xb8862f, 0xffe3a8),
  bell: bellTexture(),
  bow: bowTexture()
};

// 花环专用：更高分辨率、去掉光晕，避免放大后糊成一团红雾
const TEX_WREATH = {
  bowBig: bowTexture(720, 0),
  bowSmall: bowTexture(440, 0),
  bell: bellTexture(440, 0),
  bellWarm: bellTexture(440, 0.25),
  giftRed: giftTexture(0xc0281f, 0xf5cd77, 440, 0),
  giftGreen: giftTexture(0x1f6b40, 0xf5cd77, 440, 0),
  giftGold: giftTexture(0xb8862f, 0xffe6b4, 440, 0),
  berry: ballTexture(0xdc4034, 200, 0)
};

/* 画框左上角的松枝蝴蝶结装饰 */
function cornerOrnamentTexture() {
  const S = 160, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.translate(-8, -8); g.scale(1.18, 1.18);
  const leaf = (x, y, ang, len, wd, c1, c2) => {
    g.save(); g.translate(x, y); g.rotate(ang);
    const gr = g.createLinearGradient(0, -wd, 0, wd);
    gr.addColorStop(0, c1); gr.addColorStop(1, c2);
    g.fillStyle = gr;
    g.beginPath(); g.ellipse(len * 0.5, 0, len * 0.5, wd, 0, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(190,230,180,.25)'; g.lineWidth = 1.2; g.stroke();
    g.restore();
  };
  // 松枝
  for (let i = 0; i < 7; i++) {
    const a = -0.55 + i * 0.29;
    leaf(46, 96 - i * 3, a, 52 - i * 1.5, 7.5, '#2f7a45', '#123c22');
  }
  // 红果
  [[52, 66], [70, 58], [88, 70]].forEach(([x, y]) => {
    const d = g.createRadialGradient(x - 3, y - 3, 0, x, y, 11);
    d.addColorStop(0, '#ff8a72'); d.addColorStop(0.5, '#d63a2c'); d.addColorStop(1, '#7a140d');
    g.fillStyle = d; g.beginPath(); g.arc(x, y, 9.5, 0, TAU); g.fill();
  });
  // 蝴蝶结
  const bow = (x, y) => {
    g.save(); g.translate(x, y);
    [[-1, -0.28], [1, 0.28]].forEach(([sx, rot]) => {
      g.save(); g.rotate(rot);
      const gr = g.createLinearGradient(sx * -6, 0, sx * 46, 0);
      gr.addColorStop(0, '#8e1810'); gr.addColorStop(0.45, '#e8453a'); gr.addColorStop(1, '#9d1c12');
      g.fillStyle = gr;
      g.beginPath(); g.ellipse(sx * 26, 0, 26, 15, 0, 0, TAU); g.fill();
      g.restore();
    });
    // 飘带
    g.fillStyle = '#c82a20';
    g.beginPath(); g.moveTo(-6, 6); g.quadraticCurveTo(-18, 34, -26, 44);
    g.lineTo(-10, 36); g.quadraticCurveTo(-2, 22, 0, 6); g.fill();
    g.beginPath(); g.moveTo(6, 6); g.quadraticCurveTo(18, 32, 26, 42);
    g.lineTo(10, 34); g.quadraticCurveTo(2, 20, 0, 6); g.fill();
    // 结
    const kn = g.createRadialGradient(-3, -3, 0, 0, 0, 12);
    kn.addColorStop(0, '#ff9c86'); kn.addColorStop(1, '#a51c12');
    g.fillStyle = kn; g.beginPath(); g.arc(0, 0, 10, 0, TAU); g.fill();
    g.restore();
  };
  bow(104, 52);
  // 小铃铛
  const bell = (x, y, s) => {
    g.save(); g.translate(x, y); g.scale(s, s);
    const gr = g.createLinearGradient(-12, 0, 12, 0);
    gr.addColorStop(0, '#a8762c'); gr.addColorStop(0.4, '#ffe6a8'); gr.addColorStop(1, '#b3802f');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(-6, -10);
    g.bezierCurveTo(-6, 0, -14, 4, -15, 9);
    g.lineTo(15, 9);
    g.bezierCurveTo(14, 4, 6, 0, 6, -10);
    g.closePath(); g.fill();
    g.fillStyle = '#ffe9b4'; g.fillRect(-13, 9, 26, 3);
    g.beginPath(); g.arc(0, 14, 4, 0, TAU); g.fill();
    g.restore();
  };
  bell(30, 46, 0.9);
  bell(122, 108, 0.7);
  return cvTex(c);
}

const ornamentGroup = new THREE.Group();
ornamentGroup.renderOrder = 5;
world.add(ornamentGroup);
const ornaments = [];
{
  const rnd = mulberry32(777123);
  const kinds = [
    ['ballRed', 0.8], ['ballGold', 0.74], ['ballBlue', 0.72], ['ballGreen', 0.72],
    ['ballSilver', 0.7], ['ballGold', 0.74], ['ballRed', 0.8], ['ballBlue', 0.72],
    ['bell', 0.82], ['bell', 0.82], ['bow', 0.88],
    ['giftRed', 1.0], ['giftGreen', 0.98], ['giftGold', 0.94]
  ];
  const N_ORN = 42;
  for (let i = 0; i < N_ORN; i++) {
    const t = 0.06 + Math.pow(rnd(), 1.35) * 0.78;
    const a = (i / N_ORN) * TAU + rnd() * 0.6;
    const r = surfRadius(t) * (1.02 + rnd() * 0.05);
    const [name, k] = kinds[Math.floor(rnd() * kinds.length)];
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX_ORNAMENT[name], transparent: true, depthWrite: false, depthTest: false,
      opacity: 0, rotation: (rnd() - 0.5) * 0.5
    }));
    sp.position.set(Math.cos(a) * r, t * TREE_H + 0.1, Math.sin(a) * r);
    const s = (0.3 + (1 - t) * 0.46) * k;
    sp.scale.setScalar(s);
    sp.userData = { base: s, op: 0.92, phase: rnd() * TAU };
    ornamentGroup.add(sp);
    ornaments.push(sp);
  }
}

/* ---------------------------- 花环 ---------------------------- */
/* 环体是画出来的：一层层松枝（主枝 + 两侧针叶），再叠霜白、受光、
   蝴蝶结、金铃、礼物、红果和暖灯。画完当贴图用，比粒子真实得多。 */

/* ===================== 真正 3D 建模的圣诞花环 =====================
   整只花环由几何体搭成：上千根立体松针沿圆环密布（正面蓬松、侧面有厚度），
   红果 / 金铃 / 礼物 / 顶部蝴蝶结都是 3D 物件，受真实灯光产生明暗。
   全部用 InstancedMesh / 合并几何，draw call 很少，不会卡。 */
const wreathGroup = new THREE.Group();
wreathGroup.position.set(0, WREATH_Y, 0);
wreathGroup.visible = false;
world.add(wreathGroup);

// 花环专用灯光：加到 world，随花环一起摆但不受相框等自发光材质影响
// （场景里其余全是 Basic/Sprite/Shader 自发光材质，不吃光照）。
const wreathAmb = new THREE.AmbientLight(0x9aab97, 0.70);
const wreathKey = new THREE.DirectionalLight(0xfff2dc, 3.9);
wreathKey.position.set(-9, 12, 15);
const wreathFill = new THREE.DirectionalLight(0x8fb0d4, 0.45);
wreathFill.position.set(8, -5, -10);
// 背面单独一盏：花环绕到背后时也要是一圈松枝，而不是一块发黑的饼
// 强度提到 2.9 —— 装饰已经两面各一套了，背面再暗就会显得「前面是白天、后面是深夜」
const wreathBack = new THREE.DirectionalLight(0xcfdcC6, 2.90);
wreathBack.position.set(-4, 8, -16);
wreathGroup.add(wreathAmb, wreathKey, wreathFill, wreathBack);

let wreathBuilt = false;
let wreathParts = [];   // 需要在淡入时统一设透明度的材质

/* 一只缎面蝴蝶结：两个花瓣形的环 + 两条垂下的飘带 + 中间的结 */
function drawRibbonBow(g, x, y, w, rot = 0) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.shadowColor = 'rgba(0,8,4,.75)';
  g.shadowBlur = w * 0.06;
  g.shadowOffsetY = w * 0.025;

  // ---- 飘带（先画，压在环下面）----
  const tail = (sx, k) => {
    g.beginPath();
    g.moveTo(sx * w * 0.035, w * 0.03);
    g.bezierCurveTo(sx * w * 0.13, w * (0.16 * k), sx * w * 0.24, w * (0.34 * k),
      sx * w * 0.30, w * (0.50 * k));
    g.lineTo(sx * w * 0.20, w * (0.46 * k));                 // 斜切口
    g.lineTo(sx * w * 0.24, w * (0.53 * k));
    g.lineTo(sx * w * 0.14, w * (0.47 * k));
    g.bezierCurveTo(sx * w * 0.10, w * (0.30 * k), sx * w * 0.02, w * (0.15 * k), -sx * w * 0.01, w * 0.04);
    g.closePath();
    const tg = g.createLinearGradient(0, 0, sx * w * 0.3, w * 0.5);
    tg.addColorStop(0, '#d9232c');
    tg.addColorStop(0.55, '#a4131b');
    tg.addColorStop(1, '#6d0a10');
    g.fillStyle = tg;
    g.fill();
    g.strokeStyle = 'rgba(255,140,132,.22)';
    g.lineWidth = w * 0.005;
    g.stroke();
  };
  tail(-1, 1.0);
  tail(1, 0.88);

  // ---- 两个花瓣形的环 ----
  const loop = (sx, lift) => {
    g.beginPath();
    g.moveTo(0, 0);
    // 上缘：从结出发拱到外尖
    g.bezierCurveTo(sx * w * 0.09, -w * lift, sx * w * 0.24, -w * (lift + 0.06),
      sx * w * 0.305, -w * (lift - 0.02));
    // 外尖收口
    g.bezierCurveTo(sx * w * 0.275, w * 0.02, sx * w * 0.28, w * 0.07, sx * w * 0.245, w * 0.095);
    // 下缘回到结
    g.bezierCurveTo(sx * w * 0.14, w * 0.10, sx * w * 0.04, w * 0.06, 0, w * 0.01);
    g.closePath();
    const lg2 = g.createLinearGradient(0, -w * lift, sx * w * 0.30, w * 0.08);
    lg2.addColorStop(0, '#8d0d14');
    lg2.addColorStop(0.30, '#c81d26');
    lg2.addColorStop(0.62, '#ef4a48');
    lg2.addColorStop(1, '#a01018');
    g.fillStyle = lg2;
    g.fill();

    // 环内褶皱：靠近结的地方压暗
    g.save();
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(sx * w * 0.09, -w * lift, sx * w * 0.20, -w * (lift + 0.04), sx * w * 0.22, -w * (lift - 0.02));
    g.bezierCurveTo(sx * w * 0.18, w * 0.05, sx * w * 0.06, w * 0.07, 0, w * 0.01);
    g.closePath();
    const dk = g.createRadialGradient(sx * w * 0.03, 0, 0, sx * w * 0.03, 0, w * 0.22);
    dk.addColorStop(0, 'rgba(58,3,7,.62)');
    dk.addColorStop(1, 'rgba(58,3,7,0)');
    g.fillStyle = dk; g.fill();
    g.restore();

    // 缎面高光：沿上缘的一道弧形反光（裁在环内，避免溢出到外面）
    g.save();
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(sx * w * 0.09, -w * lift, sx * w * 0.24, -w * (lift + 0.06),
      sx * w * 0.305, -w * (lift - 0.02));
    g.bezierCurveTo(sx * w * 0.275, w * 0.02, sx * w * 0.28, w * 0.07, sx * w * 0.245, w * 0.095);
    g.bezierCurveTo(sx * w * 0.14, w * 0.10, sx * w * 0.04, w * 0.06, 0, w * 0.01);
    g.closePath();
    g.clip();
    g.strokeStyle = 'rgba(255,214,206,.60)';
    g.lineWidth = w * 0.013;
    g.beginPath();
    g.moveTo(sx * w * 0.05, -w * (lift - 0.005));
    g.bezierCurveTo(sx * w * 0.12, -w * (lift + 0.035), sx * w * 0.21, -w * (lift + 0.035),
      sx * w * 0.268, -w * (lift - 0.02));
    g.stroke();
    g.strokeStyle = 'rgba(255,255,252,.30)';
    g.lineWidth = w * 0.005;
    g.stroke();
    g.restore();
  };
  loop(-1, 0.155);
  loop(1, 0.135);

  // ---- 中间的结 ----
  const kg = g.createLinearGradient(-w * 0.05, -w * 0.08, w * 0.05, w * 0.08);
  kg.addColorStop(0, '#ff7b74');
  kg.addColorStop(0.4, '#d21f28');
  kg.addColorStop(1, '#7d0a10');
  g.fillStyle = kg;
  g.beginPath();
  g.ellipse(0, 0, w * 0.058, w * 0.078, 0, 0, TAU);
  g.fill();
  g.strokeStyle = 'rgba(255,190,182,.4)';
  g.lineWidth = w * 0.005;
  g.beginPath();
  g.ellipse(0, 0, w * 0.05, w * 0.068, 0, Math.PI * 1.1, Math.PI * 1.6);
  g.stroke();
  g.restore();
}

function buildWreathCanvas() {
  const S = WR_S;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const cx = S / 2, cy = S / 2;
  const RP = WR_RP, TP = WR_TP;
  const rnd = mulberry32(20241225);
  g.lineCap = 'round';
  g.lineJoin = 'round';

  /* ---- 1. 暗底环带：针叶之间是深绿阴影，不是黑洞 ---- */
  {
    const grd = g.createRadialGradient(cx, cy, RP - TP * 0.98, cx, cy, RP + TP * 0.98);
    grd.addColorStop(0.00, 'rgba(9,28,14,0)');
    grd.addColorStop(0.07, 'rgba(14,40,19,0.97)');
    grd.addColorStop(0.42, 'rgba(19,52,24,1)');
    grd.addColorStop(0.80, 'rgba(15,43,20,0.98)');
    grd.addColorStop(1.00, 'rgba(6,18,9,0)');
    g.fillStyle = grd;
    g.beginPath(); g.arc(cx, cy, RP + TP * 0.98, 0, TAU); g.fill();
  }

  /* ---- 2. 松枝：短而密的针叶，层层叠出厚度 ---- */
  const needle = (x, y, ang, len, w, hue, sat, lit) => {
    g.strokeStyle = `hsl(${hue.toFixed(0)},${sat.toFixed(0)}%,${lit.toFixed(0)}%)`;
    g.lineWidth = w;
    const mx = x + Math.cos(ang - 0.18) * len * 0.54;
    const my = y + Math.sin(ang - 0.18) * len * 0.54;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(mx, my, x + Math.cos(ang + 0.14) * len, y + Math.sin(ang + 0.14) * len);
    g.stroke();
  };

  const sprig = (bx, by, dir, len, lit, wide) => {
    const ex = bx + Math.cos(dir) * len, ey = by + Math.sin(dir) * len;
    g.strokeStyle = `rgba(${50 + lit * 20 | 0},${38 + lit * 16 | 0},${22 + lit * 10 | 0},.5)`;
    g.lineWidth = 2.6 * wide;
    g.beginPath();
    g.moveTo(bx, by);
    g.quadraticCurveTo(bx + Math.cos(dir - 0.14) * len * 0.55, by + Math.sin(dir - 0.14) * len * 0.55, ex, ey);
    g.stroke();

    const n = 9 + Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) {
      const t = 0.1 + (i / (n - 1)) * 0.9;
      const px = bx + Math.cos(dir) * len * t;
      const py = by + Math.sin(dir) * len * t;
      for (const sgn of [-1, 1]) {
        const a = dir + sgn * (0.5 + rnd() * 0.45);
        const nl = len * (0.58 - 0.32 * t) * (0.68 + rnd() * 0.6);
        const hue = 88 + rnd() * 28;
        const sat = 40 + rnd() * 28;
        const li = 9 + rnd() * 9 + t * 6 + lit * (16 + rnd() * 18);
        needle(px, py, a, nl, (1.7 + rnd() * 1.7) * wide, hue, sat, Math.min(62, li));
        if (rnd() < 0.45) {
          needle(px, py, a + sgn * (0.1 + rnd() * 0.2), nl * (0.55 + rnd() * 0.35),
            (1.2 + rnd() * 1.2) * wide, hue, sat * 1.02, Math.min(66, li + 8 + rnd() * 10));
        }
      }
    }
  };

  const put = (count, rBase, rJit, lenMin, lenMax, mode, wide = 1) => {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + (rnd() - 0.5) * (TAU / count) * 1.7;
      const rr = rBase + (rnd() - 0.5) * rJit;
      const bx = cx + Math.cos(a) * rr, by = cy + Math.sin(a) * rr;
      let dir;
      if (mode === 'out') dir = a + (rnd() - 0.5) * 0.8;
      else if (mode === 'in') dir = a + Math.PI + (rnd() - 0.5) * 0.8;
      else dir = a + (rnd() < 0.5 ? 1 : -1) * (Math.PI * 0.5 + (rnd() - 0.5) * 0.9);
      const len = TP * (lenMin + (lenMax - lenMin) * rnd());
      const lit = Math.pow(0.5 + 0.5 * Math.cos(a + Math.PI * 0.78), 1.4);
      sprig(bx, by, dir, len, lit, wide);
    }
  };

  // 外缘 / 内缘 / 中段 / 受光层
  put(230, RP + TP * 0.62, TP * 0.42, 0.26, 0.50, 'out');
  put(210, RP - TP * 0.62, TP * 0.42, 0.22, 0.44, 'in');
  put(300, RP, TP * 1.1, 0.34, 0.62, 'tan');
  put(230, RP + TP * 0.28, TP * 0.85, 0.28, 0.55, 'out');
  put(190, RP - TP * 0.28, TP * 0.85, 0.26, 0.52, 'in');
  put(120, RP + TP * 0.12, TP * 0.9, 0.34, 0.60, 'out', 1.25);

  /* ---- 3. 局部暗部，制造体积 ---- */
  g.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 72; i++) {
    const a = rnd() * TAU, rr = RP + (rnd() - 0.5) * TP * 1.7;
    const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
    const rad = TP * (0.35 + rnd() * 0.55);
    const dg = g.createRadialGradient(x, y, 0, x, y, rad);
    dg.addColorStop(0, 'rgba(2,14,6,.38)');
    dg.addColorStop(1, 'rgba(2,12,6,0)');
    g.fillStyle = dg;
    g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill();
  }
  g.globalCompositeOperation = 'source-over';

  /* ---- 4. 霜白与细碎反光 ---- */
  for (let i = 0; i < 3200; i++) {
    const a = rnd() * TAU;
    const rr = RP + (rnd() - 0.5) * TP * 1.9;
    const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
    const lit = Math.pow(0.5 + 0.5 * Math.cos(a + Math.PI * 0.78), 1.6);
    g.fillStyle = `hsla(${(88 + rnd() * 36).toFixed(0)},${(24 + rnd() * 30).toFixed(0)}%,${(34 + lit * 30 + rnd() * 10).toFixed(0)}%,${(0.08 + rnd() * 0.22).toFixed(2)})`;
    const sz = 0.7 + rnd() * 1.4;
    g.fillRect(x, y, sz, sz);
  }

  /* ---- 5. 整体打光：左上提亮、右下压暗 ---- */
  g.globalCompositeOperation = 'source-atop';
  {
    const lg = g.createRadialGradient(cx - RP * 0.72, cy - RP * 0.72, 0, cx, cy, RP * 1.7);
    lg.addColorStop(0, 'rgba(255,246,214,.22)');
    lg.addColorStop(0.45, 'rgba(255,246,214,.03)');
    lg.addColorStop(1, 'rgba(255,246,214,0)');
    g.fillStyle = lg; g.fillRect(0, 0, S, S);

    const dk = g.createRadialGradient(cx + RP * 0.78, cy + RP * 0.82, 0, cx + RP * 0.42, cy + RP * 0.42, RP * 1.85);
    dk.addColorStop(0, 'rgba(0,10,4,.34)');
    dk.addColorStop(1, 'rgba(0,10,4,0)');
    g.fillStyle = dk; g.fillRect(0, 0, S, S);
  }
  g.globalCompositeOperation = 'source-over';

  /* ---- 6. 挂饰 ---- */
  const D = d => (d * Math.PI) / 180;
  const at = (deg, rad) => [cx + Math.cos(D(deg)) * rad, cy - Math.sin(D(deg)) * rad];

  const stamp = (tex, deg, rad, size, rot = 0) => {
    const [x, y] = at(deg, rad);
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.shadowColor = 'rgba(0,8,4,.72)';
    g.shadowBlur = size * 0.06;
    g.shadowOffsetY = size * 0.03;
    g.drawImage(tex.image, -size / 2, -size / 2, size, size);
    g.restore();
  };

  const berries = (deg, rad, size) => {
    const [x, y] = at(deg, rad);
    for (let i = 0; i < 4; i++) {
      const a = rnd() * TAU, r = size * 0.26 * rnd();
      g.save();
      g.shadowColor = 'rgba(0,8,4,.7)';
      g.shadowBlur = size * 0.1;
      g.drawImage(TEX_WREATH.berry.image,
        x + Math.cos(a) * r - size * 0.4, y + Math.sin(a) * r - size * 0.4, size * 0.8, size * 0.8);
      g.restore();
    }
  };

  // 顶部大蝴蝶结（带两条垂下的飘带）
  {
    const [x, y] = at(93, RP + TP * 0.2);
    drawRibbonBow(g, x, y, 560, D(-2));
  }
  // 小蝶结
  [[122, 190], [-42, 182], [-110, 172], [178, 168], [-74, 158], [-150, 150], [92, 148], [-194, 152], [6, 146]].forEach(([a, sz], i) => {
    const [x, y] = at(a, RP - TP * 0.02);
    drawRibbonBow(g, x, y, sz, D((i % 2 ? 1 : -1) * 10));
  });

  // 金铃铛
  [[152, 300], [48, 286], [-128, 292], [-96, 272], [-164, 262], [200, 268], [108, 250], [-8, 246], [-176, 240], [76, 236]].forEach(([a, sz], i) =>
    stamp(i % 3 === 0 ? TEX_WREATH.bellWarm : TEX_WREATH.bell, a, RP - TP * 0.04, sz, D(rnd() * 10 - 5)));

  // 礼物盒
  [[58, 240, 'giftRed'], [-24, 236, 'giftGreen'], [-158, 232, 'giftRed'],
   [172, 228, 'giftGold'], [-64, 224, 'giftGreen'], [126, 216, 'giftRed'],
   [-104, 220, 'giftGreen'], [18, 212, 'giftRed'], [146, 206, 'giftGold'],
   [-186, 208, 'giftGold'], [-40, 200, 'giftRed'], [96, 196, 'giftGreen']].forEach(([a, sz, k]) =>
    stamp(TEX_WREATH[k], a, RP - TP * 0.08, sz, D(rnd() * 12 - 6)));

  // 红果串
  [140, 128, 122, 106, 74, 56, 42, 26, 12, -20, -32, -56, -78, -96, -120, -146, -172, 186, 208, -196].forEach(a =>
    berries(a, RP - TP * 0.02, 92));

  /* ---- 7. 暖灯：亮点会吃到泛光 ---- */
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * TAU + (rnd() - 0.5) * 0.18;
    const rr = RP + (rnd() - 0.5) * TP * 1.3;
    const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
    const rad = 24 + rnd() * 14;
    const lg2 = g.createRadialGradient(x, y, 0, x, y, rad);
    lg2.addColorStop(0, 'rgba(255,255,250,1)');
    lg2.addColorStop(0.1, 'rgba(255,246,214,.96)');
    lg2.addColorStop(0.34, 'rgba(255,206,124,.34)');
    lg2.addColorStop(1, 'rgba(255,190,90,0)');
    g.fillStyle = lg2;
    g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill();
  }

  return c;
}

/* 从枝叶贴图的明暗生成法线图。
   卡片式枝叶最大的软肋是「平」：所有面片法线都朝 +Z，受光完全一致，
   渲染出来就是一块塑料板。有了法线图，每根针叶自己就有凹凸高光。 */
function makeNormalMapFromCanvas(srcCanvas) {
  const S = 512;
  const small = document.createElement('canvas');
  small.width = small.height = S;
  const sg = small.getContext('2d');
  sg.drawImage(srcCanvas, 0, 0, S, S);
  const sd = sg.getImageData(0, 0, S, S).data;

  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const out = g.createImageData(S, S);
  const h = (x, y) => {
    x = x < 0 ? 0 : (x > S - 1 ? S - 1 : x);
    y = y < 0 ? 0 : (y > S - 1 ? S - 1 : y);
    const i = (y * S + x) * 4;
    const l = (sd[i] * 0.299 + sd[i + 1] * 0.587 + sd[i + 2] * 0.114) / 255;
    return l * (sd[i + 3] / 255);
  };
  const STR = 1.5;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (h(x + 2, y) - h(x - 2, y)) * STR;
      const dy = (h(x, y + 2) - h(x, y - 2)) * STR;
      const len = Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y * S + x) * 4;
      out.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      out.data[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      out.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      out.data[i + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}



/* 一小张金色反射用的环境图（暖白在上、暗棕在下 + 一处高光）。
   暗场里没有 scene.environment，纯金属材质会发乌发灰，
   给金饰单独挂一张，才有「亮金 + 高光」的金属感。 */
function goldEnvTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  const lg = g.createLinearGradient(0, 0, 0, 64);
  lg.addColorStop(0, '#fff8e2');
  lg.addColorStop(0.34, '#e8c072');
  lg.addColorStop(0.58, '#6b5222');
  lg.addColorStop(1, '#0d0905');
  g.fillStyle = lg;
  g.fillRect(0, 0, 128, 64);
  const rg = g.createRadialGradient(36, 16, 0, 36, 16, 26);
  rg.addColorStop(0, 'rgba(255,255,246,1)');
  rg.addColorStop(0.4, 'rgba(255,238,190,0.55)');
  rg.addColorStop(1, 'rgba(255,238,190,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 128, 64);
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* 画一只缎带蝴蝶结（贴图）。
   几何体挤出做不出「缎带绕成的环」那种褶皱和高光，越做越像红气球；
   直接用 Canvas 画：两片带中孔的环 + 带折痕的飘带 + 中间收紧的结。
   有孔才是「缎带绕了一圈」，没孔就是两个红椭圆。 */
function makeBowTexture() {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.clearRect(0, 0, S, S);
  const cx = S * 0.5, cy = S * 0.30;

  const RED = {
    hi: 'rgba(255,150,138,0.85)',
    mid: '#d92a33',
    dark: '#8d1119',
    deep: '#5c070d'
  };

  // 缎带底色：从受光面到背光面
  const ribbonGrad = (x0, y0, x1, y1, lite) => {
    const lg = g.createLinearGradient(x0, y0, x1, y1);
    if (lite) {
      lg.addColorStop(0, '#ff9184');
      lg.addColorStop(0.34, '#e8444a');
      lg.addColorStop(0.78, '#b31d26');
      lg.addColorStop(1, '#7d0f16');
    } else {
      lg.addColorStop(0, '#d63a41');
      lg.addColorStop(0.45, '#a71c24');
      lg.addColorStop(1, '#5f080e');
    }
    return lg;
  };

  // ---- 飘带（先画，压在最下面）----
  // 每条都是等宽的带子，向外弯出去，末端剪成 V 形。
  // 之前两条飘带挤在中间糊成一条宽带，看着像一根红柱子。
  const tail = (sx, len, lite) => {
    const W = 44;                 // 半宽
    const bend = sx * 66;         // 向外弯的量
    g.save();
    g.translate(cx + sx * 46, cy + 46);

    g.beginPath();
    g.moveTo(-W, 0);
    g.bezierCurveTo(-W + bend * 0.35, len * 0.40, bend * 0.35 - W, len * 0.74, bend - W * 1.15, len);
    g.lineTo(bend - W * 0.10, len - 44);        // V 形的内凹
    g.lineTo(bend + W * 0.85, len + 8);
    g.bezierCurveTo(bend * 0.35 + W * 1.05, len * 0.74, W + bend * 0.35, len * 0.40, W, 0);
    g.closePath();
    g.fillStyle = ribbonGrad(-W, 0, W, 0, lite);
    g.fill();

    // 宽度方向的明暗：左暗 → 中间一条亮 → 右暗，缎带才有圆弧
    g.globalCompositeOperation = 'source-atop';
    const fg = g.createLinearGradient(-W, 0, W, 0);
    fg.addColorStop(0, 'rgba(22,0,3,0.60)');
    fg.addColorStop(0.30, 'rgba(255,152,142,0.12)');
    fg.addColorStop(0.52, 'rgba(255,200,190,0.22)');
    fg.addColorStop(0.78, 'rgba(22,0,3,0.34)');
    fg.addColorStop(1, 'rgba(22,0,3,0.62)');
    g.fillStyle = fg;
    g.fillRect(-W - 20, -20, W * 2 + 40, len + 90);
    // 末端压暗：缎带往下一折就没那么亮
    const eg2 = g.createLinearGradient(0, len * 0.55, 0, len + 20);
    eg2.addColorStop(0, 'rgba(18,0,3,0)');
    eg2.addColorStop(1, 'rgba(18,0,3,0.42)');
    g.fillStyle = eg2;
    g.fillRect(-W - 20, len * 0.55, W * 2 + 40, len * 0.50);
    g.globalCompositeOperation = 'source-over';
    g.restore();
  };
  tail(-1, 560, false);
  tail(1, 520, true);

  // ---- 两片翼：外轮廓 + 中间掏空（缎带绕成的环）----
  const wing = (sx, lite) => {
    g.save();
    g.translate(cx, cy);
    g.scale(sx, 1);

    g.beginPath();
    g.moveTo(14, -26);
    g.bezierCurveTo(70, -140, 214, -180, 304, -128);
    g.bezierCurveTo(372, -88, 360, 30, 294, 68);
    g.bezierCurveTo(206, 116, 92, 78, 16, 34);
    g.closePath();
    // 翼是实心的缎带环。之前用 evenodd 掏了个透明洞，洞底是黑夜，
    // 渲染出来就是两只「猫眼」。实心 + 内侧暗面才有布料折叠的厚度。
    g.fillStyle = ribbonGrad(30, -180, 300, 120, lite);
    g.fill();

    // 上下再压一道，翼才有圆弧：上缘受光，下缘进暗
    g.globalCompositeOperation = 'source-atop';
    const vg = g.createLinearGradient(0, -170, 0, 105);
    vg.addColorStop(0, 'rgba(255,205,192,0.28)');
    vg.addColorStop(0.30, 'rgba(255,255,255,0)');
    vg.addColorStop(0.66, 'rgba(24,0,3,0.26)');
    vg.addColorStop(1, 'rgba(24,0,3,0.62)');
    g.fillStyle = vg;
    g.fillRect(-20, -190, 420, 320);
    g.globalCompositeOperation = 'source-over';

    g.globalCompositeOperation = 'source-atop';

    // 翼根：缎带从结里翻出来，这一侧是暗面
    const rg = g.createRadialGradient(18, 0, 6, 90, -6, 300);
    rg.addColorStop(0, 'rgba(48,2,6,0.92)');
    rg.addColorStop(0.42, 'rgba(48,2,6,0.34)');
    rg.addColorStop(1, 'rgba(48,2,6,0)');
    g.fillStyle = rg;
    g.fillRect(-30, -220, 440, 440);

    // 上缘翻卷的一道亮边
    const eg = g.createLinearGradient(60, -150, 310, -46);
    eg.addColorStop(0, 'rgba(255,214,200,0.62)');
    eg.addColorStop(1, 'rgba(255,214,200,0)');
    g.strokeStyle = eg;
    g.lineWidth = 11;
    g.beginPath();
    g.moveTo(34, -50);
    g.bezierCurveTo(92, -132, 218, -160, 296, -116);
    g.stroke();

    // 内侧折叠：深红暗面 + 上沿一道亮边，环心才凹进去
    g.beginPath();
    g.moveTo(170, -12);
    g.bezierCurveTo(180, -40, 250, -48, 290, -28);
    g.bezierCurveTo(314, -14, 304, 12, 266, 14);
    g.bezierCurveTo(220, 16, 170, 10, 170, -12);
    g.closePath();
    const hg = g.createLinearGradient(180, -40, 280, 10);
    hg.addColorStop(0, 'rgba(70,4,9,0.72)');
    hg.addColorStop(1, 'rgba(150,20,26,0.55)');
    g.fillStyle = hg;
    g.fill();
    g.strokeStyle = 'rgba(255,205,192,0.26)';
    g.lineWidth = 8;
    g.beginPath();
    g.moveTo(170, -12);
    g.bezierCurveTo(180, -40, 250, -48, 290, -28);
    g.stroke();

    g.globalCompositeOperation = 'source-over';
    g.restore();
  };
  wing(-1, false);
  wing(1, true);

  // ---- 中间的结：竖向收紧的一小段缎带 ----
  g.save();
  g.translate(cx, cy);
  g.beginPath();
  g.moveTo(-58, -66);
  g.bezierCurveTo(-16, -76, 16, -76, 58, -66);
  g.bezierCurveTo(64, -16, 64, 16, 58, 66);
  g.bezierCurveTo(16, 78, -16, 78, -58, 66);
  g.bezierCurveTo(-66, 18, -66, -18, -58, -66);
  g.closePath();
  const kg = g.createLinearGradient(-56, -60, 58, 66);
  kg.addColorStop(0, '#ff9b90');
  kg.addColorStop(0.38, '#e2404a');
  kg.addColorStop(1, '#7c0d14');
  g.fillStyle = kg;
  g.fill();

  // 竖向褶皱
  g.globalCompositeOperation = 'source-atop';
  for (let i = -3; i <= 3; i++) {
    g.beginPath();
    g.moveTo(i * 17, -70);
    g.bezierCurveTo(i * 19 + 3, -20, i * 19 - 3, 22, i * 17, 72);
    g.strokeStyle = i % 2 ? 'rgba(255,190,180,0.16)' : 'rgba(50,2,6,0.30)';
    g.lineWidth = 8;
    g.stroke();
  }
  g.globalCompositeOperation = 'source-over';
  g.restore();

  // 透明区 RGB 填成缎带红，否则缩小后边缘的透明黑会变成红色噪点
  const px = g.getImageData(0, 0, S, S);
  const pd = px.data;
  for (let i = 0; i < pd.length; i += 4) {
    if (pd[i + 3] < 20) { pd[i] = 176; pd[i + 1] = 34; pd[i + 2] = 42; }
  }
  g.putImageData(px, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/* 程序化生成「一枝冷杉」贴图 —— 花环的全部观感都来自这张图。
   前几版失败的教训，全写在这：
   1. 针必须「短而密」（针长只占枝长 10~22%）。之前针长占到 70%，
      贴到环上就变成跨半个花环的蜘蛛丝。
   2. 针必须有肉（贴图里 10~14px 宽），缩到屏幕上还剩 2~3px；
      太细会直接消失成绒毛。
   3. 颜色压到深墨绿（亮度 9~34%），不要饱和荧光绿 —— 那是最廉价的地方。
   4. 枝根钉在贴图底边中点、梢在顶边，方便把「根」插进环里。 */
function makeBoughTexture() {
  const S = 1024;                      // 2 倍超采样，贴到环上缩小后针叶才不糊
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  g.scale(S / 512, S / 512);           // 以下全部按 512 坐标绘制
  const rnd = mulberry32(20261225);
  g.clearRect(0, 0, 512, 512);

  // 一根针：根宽尖细，向梢部微微下垂
  const blade = (x, y, ang, len, w, ox, oy, color) => {
    const cx = Math.cos(ang), cy = Math.sin(ang);
    const sx = x + ox, sy = y + oy;
    const tx = x + cx * len + ox, ty = y + cy * len + oy;
    const nx = -cy * w * 0.5, ny = cx * w * 0.5;
    const mx = x + cx * len * 0.55 + ox, my = y + cy * len * 0.55 + oy;
    const droop = len * 0.14;
    g.beginPath();
    g.moveTo(sx + nx, sy + ny);
    g.quadraticCurveTo(mx + nx * 0.5, my + droop + ny * 0.5, tx, ty);
    g.quadraticCurveTo(mx - nx * 0.5, my + droop - ny * 0.5, sx - nx, sy - ny);
    g.closePath();
    g.fillStyle = color;
    g.fill();
  };

  const needle = (x, y, ang, len, w, color) => {
    blade(x, y, ang, len, w, 0, 0, color);
  };

  // 针色：深墨绿为底，随机掺受光针与少量霜尖
  const leafColor = (t) => {
    const r = rnd();
    if (r < 0.14) return `hsl(${92 + rnd() * 12}, 40%, ${28 + rnd() * 8}%)`;  // 受光针
    const hue = 114 + rnd() * 22;
    const sat = 42 + rnd() * 18;
    const lig = 9 + t * 7 + Math.pow(rnd(), 1.55) * 15;
    return `hsl(${hue.toFixed(0)}, ${sat.toFixed(0)}%, ${lig.toFixed(0)}%)`;
  };

  // 一整枝：从 (x0,y0) 长到 (x1,y1)，两侧密排短针
  const bough = (x0, y0, x1, y1, lenScale, widthScale, stemW) => {
    const dx = x1 - x0, dy = y1 - y0;
    const L = Math.hypot(dx, dy);
    const ang0 = Math.atan2(dy, dx);

    // 主茎（大部分会被针盖住，只透出一点棕）
    g.strokeStyle = '#33291c';
    g.lineWidth = stemW;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo(x0 + dx * 0.45 + 5, y0 + dy * 0.5, x1, y1);
    g.stroke();

    const N = Math.max(9, Math.round(L / 7.4));
    for (let k = 0; k <= N; k++) {
      const t = k / N;
      const px = x0 + dx * t;
      const py = y0 + dy * t;
      // 根部长、梢部短
      const nl = L * (0.235 - t * 0.140) * lenScale;
      for (const side of [-1, 1]) {
        if (rnd() < 0.04) continue;
        const len = nl * (0.86 + rnd() * 0.30);
        // 与枝夹角 62~76°，针尖略朝梢
        const ang = ang0 + side * (1.06 + rnd() * 0.24) - 0.10;
        const w = (17.0 + rnd() * 6.0) * widthScale;
        needle(px, py, ang, len, w, leafColor(t));
      }
    }
    // 梢头一根顶针，收口不秃
    needle(x1, y1, ang0, L * 0.16 * lenScale, 7 * widthScale, leafColor(1));
  };

  // 主枝 + 三根侧枝，让整枝呈扇形而不是一根光杆
  bough(256, 508, 254, 22, 1.00, 1.00, 11);
  bough(256, 372, 118, 138, 0.72, 0.88, 7);
  bough(258, 300, 402, 96, 0.70, 0.86, 7);
  bough(256, 440, 388, 300, 0.62, 0.84, 6);

  // 整枝受光：左下压暗、右上提亮，让每一片枝叶都带方向性明暗
  g.globalCompositeOperation = 'source-atop';
  const lit = g.createLinearGradient(70, S, S * 0.88, 0);
  lit.addColorStop(0, 'rgba(0,0,0,0.50)');
  lit.addColorStop(0.52, 'rgba(0,0,0,0.04)');
  lit.addColorStop(1, 'rgba(158,198,124,0.14)');
  g.fillStyle = lit;
  g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'source-over';

  // 法线图必须在「透明区填色」之前生成，否则边缘会出现假高光
  const boughNormal = makeNormalMapFromCanvas(c);

  // 透明区的 RGB 也填成深绿。否则缩小 / 生成 mipmap 时，
  // 透明黑会把针叶边缘整体拉灰 —— 这就是前几版「一团脏绿雾」的元凶。
  const px = g.getImageData(0, 0, S, S);
  const pd = px.data;
  for (let i = 0; i < pd.length; i += 4) {
    if (pd[i + 3] < 24) { pd[i] = 26; pd[i + 1] = 46; pd[i + 2] = 24; }
  }
  g.putImageData(px, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.userData.normal = boughNormal;
  return tex;
}

/* ===================== 构建 3D 花环几何体 =====================
   只在首次进入花环形态时构建一次，之后复用。所有网格收进 wreathGroup。 */
function buildWreath3D() {
  if (wreathBuilt) return;
  wreathBuilt = true;
  const rnd = mulberry32(12252024);
  const dummy = new THREE.Object3D();

  // ---- 1. 枝条骨架：几条互相缠绕的松枝，这是环的「结构」----
  const branchMat = new THREE.MeshStandardMaterial({
    color: 0x41583f, roughness: 0.92, metalness: 0.0,
    emissive: 0x0f1d14, emissiveIntensity: 0.5,
    transparent: true, opacity: 0, depthWrite: true
  });
  wreathParts.push(branchMat);

  // （这里原来盘着 4 条 TubeGeometry 当「枝条骨架」，结果露在枝叶外面
  //  像四根深绿色的塑料电线，去掉。环的体量交给环芯和枝叶层。）

  const boughTex = makeBoughTexture();

  // ---- 2. 环芯：一个真正的圆管，给整个花环撑出体积 ----
  // 之前为了让芯体别挡住针叶，把它在 z 上压到 0.28 —— 正面是没事了，
  // 但侧过来就是一片薄饼，这正是「侧面像纸带」的根源。
  // 现在枝片改成铺在管子的表面上（下一段），芯体可以老老实实是圆的。
  // 芯体本身也贴一张压暗的枝叶纹理：正面看过去是「里面还有一层层枝叶」，
  // 而不是一块均匀的绿色橡皮泥。
  const TUBE_R = WREATH_T * 0.86;      // 环管的半径：枝叶就铺在这个管的表面

  const coreTex = boughTex.clone();
  coreTex.needsUpdate = true;
  coreTex.wrapS = coreTex.wrapT = THREE.RepeatWrapping;
  coreTex.repeat.set(26, 3);
  const coreMat = new THREE.MeshStandardMaterial({
    map: coreTex, color: 0x33512a, roughness: 0.99, metalness: 0.0,
    emissive: 0x0a1408, emissiveIntensity: 0.45,
    transparent: true, opacity: 0, depthWrite: true
  });
  // 管半径统一用 TUBE_R：枝片就长在这个管的表面上
  const coreGeo = new THREE.TorusGeometry(WREATH_R, TUBE_R * 0.99, 18, 220);
  const core = new THREE.Mesh(coreGeo, coreMat);
  core.renderOrder = 5;
  wreathGroup.add(core);
  wreathParts.push(coreMat);

  // ---- 3. 枝叶：铺在「环管」的表面上，法线沿管面向外 ----
  // 前几版所有枝片都平行于环面（法线只朝 ±Z）：正面看很密，可整个转 90°
  // 就变成一条绿色纸带 —— 因为环根本没有「管」的体量，只有一层贴纸。
  // 这一版用 (环角 a, 管角 b) 两个参数把枝片钉在管子表面，
  // 每片枝的法线 = 管子在该点的外法线。于是正面、侧面、背面看到的都是
  // 一圈毛茸茸的松枝，而不是一片扁平的东西。
  // 用 MeshPhysicalMaterial 而不是 Standard：针叶需要几乎不反光。
  // Standard 的菲涅耳在掠射角会把卡片边缘打成灰白高光 —— 侧面和背面
  // 那些「灰绿色的扁平拖影」就是它。specularIntensity 压下去才是哑光松针。
  const boughMat = new THREE.MeshPhysicalMaterial({
    map: boughTex,
    normalMap: boughTex.userData.normal,
    normalScale: new THREE.Vector2(0.8, 0.8),
    alphaTest: 0.24,
    side: THREE.DoubleSide,
    roughness: 0.97,
    metalness: 0.0,
    specularIntensity: 0.06,
    emissive: 0x0c1a0a,
    emissiveIntensity: 0.5,
    transparent: true,
    opacity: 0,
    depthWrite: true
  });

  const boughGeo = new THREE.PlaneGeometry(1, 1);
  boughGeo.translate(0, 0.5, 0);       // 枝根落在原点，方便「钉」在管面上

  // b 是管角：π/2 = 正前 → 0 = 外缘 → -π/2(3π/2) = 背面 → π = 内缘。
  // n 是数量，dA/dB 是该层的明暗范围（背面和深处压暗）。
  // 正面组和背面组必须同数量、同枝长、同张角 —— 上一版 700 对 460，
  // 装饰就算一样，转过去还是「一面茂密一面稀疏」。两面都是 660 片后，
  // 正反看上去才是同一圈松枝。
  const BOUGH_GROUPS = [
    { n: 660, b0: Math.PI / 2 - 1.02, b1: Math.PI / 2 + 1.02, sA: 1.40, sB: 2.00, dA: 0.72, dB: 1.04, sweep: 0.92 },
    { n: 660, b0: Math.PI * 1.5 - 1.02, b1: Math.PI * 1.5 + 1.02, sA: 1.40, sB: 2.00, dA: 0.78, dB: 1.10, sweep: 0.92 },
    { n: 540, b0: -0.62, b1: 0.62, sA: 1.10, sB: 1.62, dA: 0.70, dB: 1.04, sweep: 0.95 },
    { n: 400, b0: Math.PI - 0.62, b1: Math.PI + 0.62, sA: 1.05, sB: 1.55, dA: 0.46, dB: 0.76, sweep: 0.95 },
    { n: 270, b0: 0, b1: TAU, sA: 1.20, sB: 1.80, dA: 0.48, dB: 0.84, sweep: 0.85 },
  ];
  const BOUGH_TOTAL = BOUGH_GROUPS.reduce((s, o) => s + o.n, 0);
  const boughs = new THREE.InstancedMesh(boughGeo, boughMat, BOUGH_TOTAL);
  boughs.instanceMatrix.setUsage(THREE.StaticDrawUsage);

  const nrm = new THREE.Vector3();
  const upv = new THREE.Vector3();
  const axX = new THREE.Vector3();
  const mtx = new THREE.Matrix4();
  const scv = new THREE.Vector3();
  const ccol = new THREE.Color();
  let bIdx = 0;

  for (const gp of BOUGH_GROUPS) {
    for (let i = 0; i < gp.n; i++) {
      const a = rnd() * TAU;
      const b = gp.b0 + rnd() * (gp.b1 - gp.b0);
      const ca = Math.cos(a), sa = Math.sin(a);
      const cb = Math.cos(b), sb = Math.sin(b);

      // 管面上的点 + 该点的外法线
      nrm.set(ca * cb, sa * cb, sb);
      const ringR = WREATH_R + TUBE_R * cb;
      const off = 0.10 + rnd() * 0.30;          // 一层层往外错开，才有前后层次
      const px = ca * ringR + nrm.x * off;
      const py = sa * ringR + nrm.y * off;
      const pz = TUBE_R * sb + nrm.z * off;

      // 枝的长向：在切平面里，主要沿「径向」，再沿环向抖一抖。
      // 不用 z 方向，是为了让正面的枝老老实实贴着管面铺开，而不是炸出来。
      const sgn = rnd() < 0.5 ? -1 : 1;
      const sw = (rnd() - 0.5) * gp.sweep * 2;
      upv.set(ca * sgn - sa * sw, sa * sgn + ca * sw, 0);
      upv.addScaledVector(nrm, -upv.dot(nrm));   // 投影到切平面
      if (upv.lengthSq() < 1e-4) upv.set(-sa, ca, 0);
      upv.normalize();

      // 右手正交基：局部 +Y = 枝梢方向，局部 +Z = 管面法线
      axX.crossVectors(upv, nrm).normalize();
      mtx.makeBasis(axX, upv, nrm);

      const sc = gp.sA + rnd() * (gp.sB - gp.sA);
      scv.set(sc * (0.80 + rnd() * 0.28), sc * (0.88 + rnd() * 0.22), 1);
      mtx.scale(scv);
      mtx.setPosition(px, py, pz);
      boughs.setMatrixAt(bIdx, mtx);

      // 低频起伏：沿环几处受光亮块 + 几处凹陷（纯随机会混成均匀噪点）。
      // 再按管角压暗侧面和背面，一圈看过去才有明暗转折。
      const w1 = Math.sin(a * 2.7 + 0.8) * 0.5 + 0.5;
      const w2 = Math.sin(a * 6.3 + 2.4) * 0.5 + 0.5;
      const wave = w1 * 0.65 + w2 * 0.35;
      // 正前 1.0 → 边缘 0.92 → 背面 0.84：两面亮度基本一致，
      // 只是留一点点转折，否则整圈像贴了同一张平面图
      const frontF = 0.84 + 0.16 * (0.5 + 0.5 * sb);
      const shade = (gp.dA + (gp.dB - gp.dA) * (0.18 + 0.82 * wave) + (rnd() - 0.5) * 0.12) * frontF;
      ccol.setRGB(
        shade * (0.96 + rnd() * 0.10),
        shade * (1.00 + rnd() * 0.05),
        shade * (0.86 + rnd() * 0.10)
      );
      boughs.setColorAt(bIdx, ccol);
      bIdx++;
    }
  }

  boughs.instanceMatrix.needsUpdate = true;
  if (boughs.instanceColor) boughs.instanceColor.needsUpdate = true;
  boughs.frustumCulled = false;
  boughs.renderOrder = 7;
  wreathGroup.add(boughs);
  wreathParts.push(boughMat);

  // ---- 3. 立体挂饰 ----
  // 全部按「环管表面坐标」摆放：给定环角 deg 和管角 b，直接算出管面点与法线，
  // 再把挂饰的 +Z 对齐法线、+Y 对齐世界上方。
  // 这样正面 / 外缘 / 背面看到的装饰都长在松枝上，而不是浮在一个平面上，
  // 前后各挂一半，花环转到哪一面都不会空。
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xffd05a, roughness: 0.30, metalness: 0.18,
    envMap: goldEnvTexture(), envMapIntensity: 0.75,
    emissive: 0x59380a, emissiveIntensity: 0.55,
    transparent: true, opacity: 0, depthWrite: true
  });
  const giftMat = new THREE.MeshStandardMaterial({
    color: 0xe21f28, roughness: 0.58, metalness: 0.05,
    emissive: 0x5e0a0e, emissiveIntensity: 0.85,
    transparent: true, opacity: 0, depthWrite: true
  });
  const berryMat = new THREE.MeshStandardMaterial({
    color: 0xf23a22, roughness: 0.16, metalness: 0.04,
    emissive: 0x9c1a08, emissiveIntensity: 1.05,
    // 之前 depthTest 关掉是为了不被松枝吃掉，结果背面的果子会穿透环体
    // 透到正面来，两边看起来才不一样。前后各挂一簇之后就不需要这个作弊了。
    transparent: true, opacity: 0, depthWrite: true, depthTest: true
  });
  wreathParts.push(goldMat, giftMat, berryMat);

  const _dN = new THREE.Vector3();
  const _dX = new THREE.Vector3();
  const _dY = new THREE.Vector3();
  const _dM = new THREE.Matrix4();
  const placeOnTube = (obj, deg, b, lift, spin = 0, tiltX = 0) => {
    const a = (deg * Math.PI) / 180;
    const ca = Math.cos(a), sa = Math.sin(a);
    const cb = Math.cos(b), sb = Math.sin(b);
    _dN.set(ca * cb, sa * cb, sb);
    const ringR = WREATH_R + TUBE_R * cb;
    obj.position.set(
      ca * ringR + _dN.x * lift,
      sa * ringR + _dN.y * lift,
      TUBE_R * sb + _dN.z * lift
    );
    _dY.set(0, 1, 0);
    if (Math.abs(_dN.y) > 0.95) _dY.set(1, 0, 0);       // 法线朝上下时换个参考轴
    _dY.addScaledVector(_dN, -_dY.dot(_dN)).normalize();
    _dX.crossVectors(_dY, _dN).normalize();
    _dM.makeBasis(_dX, _dY, _dN);
    obj.quaternion.setFromRotationMatrix(_dM);
    if (spin) obj.rotateZ(spin);
    if (tiltX) obj.rotateX(tiltX);
  };

  // 礼物盒：红盒 + 十字金缎带 + 盒顶小结（参考图里最显眼的装饰）
  const mkGift = (w, h, d) => {
    const g = new THREE.Group();
    const rw = Math.min(w, h) * 0.145;
    g.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), giftMat));
    // 竖向缎带绕盒一圈、横向再绕一圈，正反面都看得到十字
    g.add(new THREE.Mesh(new THREE.BoxGeometry(rw, h * 1.015, d * 1.015), goldMat));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(w * 1.015, rw, d * 1.015), goldMat));
    // 盒顶小结：两个倾斜的小圆环 + 一颗结心，缩到屏幕上才像一个「结」
    const loopGeo = new THREE.TorusGeometry(rw * 0.62, rw * 0.20, 6, 12);
    for (const sx of [-1, 1]) {
      const lp = new THREE.Mesh(loopGeo, goldMat);
      lp.position.set(sx * rw * 0.62, h * 0.5 + rw * 0.30, 0);
      lp.rotation.set(Math.PI / 2, 0, sx * 0.55);
      g.add(lp);
    }
    const knot = new THREE.Mesh(new THREE.SphereGeometry(rw * 0.42, 8, 6), goldMat);
    knot.position.set(0, h * 0.5 + rw * 0.26, 0);
    g.add(knot);
    return g;
  };

  // 金铃：车削出铃身（顶部收口、铃口外张并内折），加挂环和铃舌
  const bellProfile = [
    new THREE.Vector2(0.000, 0.300),
    new THREE.Vector2(0.058, 0.296),
    new THREE.Vector2(0.088, 0.280),
    new THREE.Vector2(0.101, 0.252),
    new THREE.Vector2(0.106, 0.215),
    new THREE.Vector2(0.108, 0.170),
    new THREE.Vector2(0.112, 0.120),
    new THREE.Vector2(0.124, 0.060),
    new THREE.Vector2(0.148, 0.000),
    new THREE.Vector2(0.182, -0.070),
    new THREE.Vector2(0.222, -0.150),
    new THREE.Vector2(0.258, -0.222),
    new THREE.Vector2(0.272, -0.248)
  ];
  const bellGeo = new THREE.LatheGeometry(bellProfile, 30);
  const bellLipGeo = new THREE.TorusGeometry(0.274, 0.022, 8, 26);
  const bellMouthGeo = new THREE.CircleGeometry(0.258, 24);
  const bellLoopGeo = new THREE.TorusGeometry(0.056, 0.018, 8, 14);
  const bellCrownGeo = new THREE.TorusGeometry(0.104, 0.016, 8, 20);
  const clapperGeo = new THREE.SphereGeometry(0.050, 10, 8);
  // 铃身单独一份开了平面着色的金材质：小物件的圆弧太平，靠棱面才有体积
  const bellGoldMat = goldMat.clone();
  bellGoldMat.flatShading = true;
  bellGoldMat.roughness = 0.22;
  bellGoldMat.metalness = 0.44;
  bellGoldMat.envMapIntensity = 1.7;
  bellGoldMat.emissive = new THREE.Color(0x8a5f14);
  bellGoldMat.emissiveIntensity = 0.85;
  wreathParts.push(bellGoldMat);
  const bellInnerMat = new THREE.MeshStandardMaterial({
    color: 0x6d4a10, roughness: 0.55, metalness: 0.30,
    emissive: 0x241604, emissiveIntensity: 0.5,
    transparent: true, opacity: 0, depthWrite: true, side: THREE.DoubleSide
  });
  wreathParts.push(bellInnerMat);
  const mkBell = () => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(bellGeo, bellGoldMat));
    // 口沿卷边：没有它，铃口就是一张薄纸的截边
    const lip = new THREE.Mesh(bellLipGeo, goldMat);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = -0.246;
    // 铃口内壁：一块压暗的圆片，铃身才有「里面是空的」
    const mouth = new THREE.Mesh(bellMouthGeo, bellInnerMat);
    mouth.rotation.x = Math.PI / 2;
    mouth.position.y = -0.238;
    // 颈部的一道箍 + 顶部挂环
    const crown = new THREE.Mesh(bellCrownGeo, goldMat);
    crown.rotation.x = Math.PI / 2;
    crown.position.y = 0.206;
    const lp = new THREE.Mesh(bellLoopGeo, goldMat);
    lp.position.y = 0.318;
    const cl = new THREE.Mesh(clapperGeo, goldMat);
    cl.position.y = -0.262;
    g.add(lip, mouth, crown, lp, cl);
    return g;
  };

  // 浆果：用小球的 InstancedMesh，三颗一簇、带随机偏移
  const berryGeo = new THREE.SphereGeometry(0.17, 10, 8);
  const BER_PER = 3;
  const berries = new THREE.InstancedMesh(berryGeo, berryMat, 18 * BER_PER);
  berries.instanceMatrix.setUsage(THREE.StaticDrawUsage);

  // 挂一圈：位置取「照片球之间的空档」（照片球每 330/17 度一个）。
  // 关键：每个槽位都正反各挂一套，且两面共用同一组随机参数 ——
  // 上一版装饰只建在 side=+1、浆果只建在 side=-1，转过去看见的是「透过松枝
  // 漏出来的另一半」，所以背面全是碎片。现在从哪一面看都是同样满的一圈。
  const SLOT = 330 / 17;
  const BIG_KIND = [0, 1, 0, 0, 1, 0, 0, 1, 0];   // 0 礼物盒，1 金铃（9 个）
  let berCount = 0;
  for (let i = 0; i < 18; i++) {
    const deg = 90 - (15 + (i + 0.5) * SLOT);
    const kind = i % 2 === 0 ? BIG_KIND[i / 2] : -1;      // -1 = 这一档挂浆果
    // 先摇参数，正反两面共用：两面才长得一模一样
    const sc = kind === 0 ? 0.96 + rnd() * 0.24 : kind === 1 ? 1.16 + rnd() * 0.22 : 1;
    const spin = (rnd() - 0.5) * (kind === 1 ? 0.5 : 0.42);
    const tilt = kind === 0 ? (rnd() - 0.5) * 0.18 : 0.26 + rnd() * 0.12;
    const bJit = (rnd() - 0.5) * 0.24;
    for (const side of [1, -1]) {
      const b = (side * Math.PI) / 2 + bJit;
      if (kind === 0) {
        const gift = mkGift(1.06 * sc, 0.88 * sc, 0.66 * sc);
        // lift 收到 0.84：盒子后半截埋进松针里，侧看才不会像两排悬空的礼盒
        placeOnTube(gift, deg, b, 0.84 * sc, spin, tilt);
        wreathGroup.add(gift);
      } else if (kind === 1) {
        const bell = mkBell();
        bell.scale.setScalar(sc);
        placeOnTube(bell, deg, b, 0.98 * sc, spin, tilt);
        wreathGroup.add(bell);
      } else {
        for (let j = 0; j < BER_PER; j++) {
          placeOnTube(dummy, deg + (rnd() - 0.5) * 1.3, b + (rnd() - 0.5) * 0.10,
            0.80 + rnd() * 0.16, (rnd() - 0.5) * 0.8, 0);
          dummy.scale.setScalar(0.95 + rnd() * 0.45);
          dummy.updateMatrix();
          berries.setMatrixAt(berCount++, dummy.matrix);
        }
      }
    }
  }
  berries.count = berCount;
  berries.instanceMatrix.needsUpdate = true;
  berries.frustumCulled = false;
  berries.renderOrder = 8;
  wreathGroup.add(berries);

  // 顶部大蝴蝶结：一张画好的缎带贴图（正面看最像，几何体做不出褶皱）
  {
    const bowTex = makeBowTexture();
    const bowMat = new THREE.MeshStandardMaterial({
      map: bowTex,
      alphaTest: 0.26,
      side: THREE.DoubleSide,
      roughness: 0.42,
      metalness: 0.05,
      emissive: 0xffffff,
      emissiveMap: bowTex,
      emissiveIntensity: 0.62,
      transparent: true,
      opacity: 0,
      depthWrite: true
    });
    wreathParts.push(bowMat);
    const bowGeo = new THREE.PlaneGeometry(3.5, 3.5, 24, 2);
    {
      // 顺着环面弯一点：纯平面在侧面一转就露馅
      const bp = bowGeo.attributes.position;
      for (let i = 0; i < bp.count; i++) {
        const x = bp.getX(i);
        bp.setZ(i, -0.07 * x * x);
      }
      bp.needsUpdate = true;
      bowGeo.computeVertexNormals();
    }
    // 顶上前后各一个：转过去背面也要有个像样的结，不能只剩一圈松枝
    for (const zs of [1, -1]) {
      const bow = new THREE.Mesh(bowGeo, bowMat);
      bow.position.set(0, WREATH_R + 0.44, 2.30 * zs);
      if (zs < 0) bow.rotation.y = Math.PI;   // 贴图朝外，弯度也跟着翻过去
      wreathGroup.add(bow);
    }
  }

  // 暖灯：贴环的点光球，会吃到 bloom
  {
    const lightMat = new THREE.MeshBasicMaterial({
      color: 0xfff0c0, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    wreathParts.push(lightMat);
    const bulbGeo = new THREE.SphereGeometry(0.075, 8, 6);
    const BL = 40;
    const bulbs = new THREE.InstancedMesh(bulbGeo, lightMat, BL);
    const bulbObj = new THREE.Object3D();
    for (let i = 0; i < BL; i++) {
      const deg = 90 - (15 + (i + 0.5) * 330 / BL) + (rnd() - 0.5) * 6;
      const side = i % 2 === 0 ? 1 : -1;
      const b = side * Math.PI / 2 + (rnd() - 0.5) * 0.46;
      placeOnTube(bulbObj, deg, b, 0.34 + rnd() * 0.12, 0, 0);
      bulbObj.scale.setScalar(0.7 + rnd() * 0.9);
      bulbObj.updateMatrix();
      bulbs.setMatrixAt(i, bulbObj.matrix);
    }
    bulbs.instanceMatrix.needsUpdate = true;
    wreathGroup.add(bulbs);
  }
}

function ensureWreathTexture() {
  buildWreath3D();
}

/* ---------------------------- 漂浮星尘 ---------------------------- */
const snowGeo = new THREE.BufferGeometry();
const snowState = [];
{
  const p = new Float32Array(N_SNOW * 3);
  const c = new Float32Array(N_SNOW * 3);
  const s = new Float32Array(N_SNOW);
  const r = new Float32Array(N_SNOW);
  const rnd = mulberry32(4242);
  const tint = new THREE.Color();
  for (let i = 0; i < N_SNOW; i++) {
    // 近景撒在圆柱里（视野内密度够），另留 14% 做远景，才有纵深；
    // 全是同一层的话，画面就是一张均匀的噪点墙
    let x, y, z;
    if (rnd() < 0.14) {
      const a = rnd() * TAU, r = 34 + rnd() * 34;
      x = Math.cos(a) * r * 0.9;
      y = rnd() * 22;
      z = Math.sin(a) * r - 8;
    } else {
      const a = rnd() * TAU, r = 2.0 + Math.pow(rnd(), 0.55) * 15.5;
      x = Math.cos(a) * r;
      y = -3 + rnd() * 26;
      z = Math.sin(a) * r * 0.7 - 1.0;
    }
    p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = z;
    snowState.push({ y, speed: 0.15 + rnd() * 0.4, sway: rnd() * TAU });
    tint.setHSL(0.6, 0.09, 0.86 + rnd() * 0.14);
    c[i * 3] = tint.r; c[i * 3 + 1] = tint.g; c[i * 3 + 2] = tint.b;
    s[i] = 0.3 + rnd() * 0.62;
    r[i] = rnd();
  }
  snowGeo.setAttribute('position', new THREE.BufferAttribute(p, 3));
  snowGeo.setAttribute('aFrom', new THREE.BufferAttribute(p.slice(), 3));
  snowGeo.setAttribute('aTo', new THREE.BufferAttribute(p.slice(), 3));
  snowGeo.setAttribute('aColor', new THREE.BufferAttribute(c, 3));
  snowGeo.setAttribute('aSize', new THREE.BufferAttribute(s, 1));
  snowGeo.setAttribute('aRnd', new THREE.BufferAttribute(r, 1));
  snowGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 8, 0), 60);
}
const snowMat = dustMaterial();
snowMat.uniforms.uAlpha.value = 0.26;
const snowPoints = new THREE.Points(snowGeo, snowMat);
snowPoints.renderOrder = 1;
world.add(snowPoints);

/* ---------------------------- 四芒星光 ---------------------------- */
const sparkGroup = new THREE.Group();
world.add(sparkGroup);
const sparks = [];
{
  const rnd = mulberry32(1357);
  for (let i = 0; i < N_SPARK; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX_SPARK, color: 0xfff0cc, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
      opacity: 0.13 + rnd() * 0.26
    }));
    const a = rnd() * TAU;
    const rad = 9 + rnd() * 15;
    sp.position.set(Math.cos(a) * rad, 2 + rnd() * 16, -4 + rnd() * 8);
    const s = 0.2 + rnd() * 0.55;
    sp.scale.set(s, s, 1);
    sp.userData = { base: s, phase: rnd() * TAU, baseY: sp.position.y, ox: sp.position.x, oz: sp.position.z };
    sparkGroup.add(sp);
    sparks.push(sp);
  }
}

/* ---------------------------- 散落 / 绽放：柔光金星 + 彩色十字星 ----------------------------
   照原片 5s / 9s / 19s 帧重做。这两态的主角不是铺满屏幕的细密雪花点，
   而是带柔光的大颗金星（有大小层次）和散落的粉 / 青 / 白小十字星；
   细星点只当稀疏背景。绽放态只是把这两层放大增亮，不是一枚孤零零的巨星。
   全部 depthTest:true 且 renderOrder 低于照片球，光斑不会压在照片上。 */
function skyBokehLayer(count, size, seed) {
  const rnd = mulberry32(seed);
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const a = rnd() * TAU, r = 2.5 + Math.pow(rnd(), 0.7) * 21;
    pos[i * 3] = Math.cos(a) * r * 1.15;
    pos[i * 3 + 1] = 0.5 + rnd() * 20;
    pos[i * 3 + 2] = Math.sin(a) * r * 0.6 - 2;
    const t = rnd();
    c.setHex(t < 0.62 ? 0xfff3d8 : t < 0.86 ? 0xffe1a8 : 0xdce9ff);
    const b = 0.35 + Math.pow(rnd(), 1.6) * 0.85;
    col[i * 3] = c.r * b; col[i * 3 + 1] = c.g * b; col[i * 3 + 2] = c.b * b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    map: TEX_GLOW, size, sizeAttenuation: true, vertexColors: true,
    transparent: true, opacity: 0, depthWrite: false, depthTest: true,
    blending: THREE.AdditiveBlending
  });
  const pts = new THREE.Points(geo, mat);
  pts.visible = false;
  pts.frustumCulled = false;
  world.add(pts);
  return pts;
}
const skyBokehSmall = skyBokehLayer(400, 0.7, 4101);
const skyBokehMid   = skyBokehLayer(180, 1.4, 4103);
const skyBokehBig   = skyBokehLayer(45, 2.4, 4107);

/* 粉 / 青 / 白的小十字星：原片这两态里到处散着，不是统一的金色 */
const skyCross = (() => {
  const n = 220, rnd = mulberry32(9137);
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const c = new THREE.Color();
  const palette = [0xffffff, 0xffe6b4, 0xffa8d8, 0x88e4f5];
  for (let i = 0; i < n; i++) {
    const a = rnd() * TAU, r = 3 + Math.pow(rnd(), 0.65) * 20;
    pos[i * 3] = Math.cos(a) * r * 1.15;
    pos[i * 3 + 1] = 0.5 + rnd() * 20;
    pos[i * 3 + 2] = Math.sin(a) * r * 0.6 - 2;
    c.setHex(palette[(rnd() * palette.length) | 0]);
    const b = 0.35 + Math.pow(rnd(), 1.8) * 0.9;
    col[i * 3] = c.r * b; col[i * 3 + 1] = c.g * b; col[i * 3 + 2] = c.b * b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    map: TEX_SPARK, size: 1.9, sizeAttenuation: true, vertexColors: true,
    transparent: true, opacity: 0, depthWrite: false, depthTest: true,
    blending: THREE.AdditiveBlending
  });
  const pts = new THREE.Points(geo, mat);
  pts.visible = false;
  pts.frustumCulled = false;
  world.add(pts);
  return pts;
})();

/* 心形背后的一层暖光晕：粒子本身是加色的，缺一层底光就会显得干、
   像一堆沙子，垫上这层才「亮」起来。 */
const heartGlow = new THREE.Sprite(new THREE.SpriteMaterial({
  map: TEX_GLOW, color: 0xffc98a, transparent: true,
  blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, opacity: 0
}));
heartGlow.scale.set(9.6, 9.6, 1);
heartGlow.position.set(0, HEART_Y - 0.3, -3.5);
heartGlow.renderOrder = 1;
world.add(heartGlow);

/* ---------------------------- 爱心形态：星芒层 + 心尖星流 + 地面光环 ----------------------------
   原片的心形不是一团雾，是密密麻麻的四角星：小星铺满整个心形，几颗大星
   压在心口和轮廓上。圆点粒子（dust）只当底噪，撑不起「星光汇聚」的质感，
   所以单独铺一层用 TEX_SPARK 的点精灵。 */

/* 在心形里取一点：edge=1 时贴着轮廓，edge=0 时按面积均匀撒内部。
   第三项是深度系数（中心 1、边缘 0），用来把星层温和鼓成立体心体。 */
function heartAreaPoint(rnd, edge) {
  const a = rnd() * TAU;
  const r = heartRadius(a);
  const k = edge ? 1 - Math.pow(rnd(), 2.6) * 0.34 : Math.sqrt(rnd());
  const bulge = Math.sqrt(Math.max(0, 1 - k * k));
  return [Math.cos(a) * r * k * HEART_XK, Math.sin(a) * r * k, bulge];
}

/* 一层星芒点精灵 ------------------------------------------------------------------
   每个粒子带一点自己的亮度/色温，否则一整片同尺寸同亮度的四角星会排成一张
   「格纹壁纸」——这是之前那颗心最假的地方。 */
function heartStarLayer(count, size, seed, edgeRatio, tint, zSpread) {
  const rnd = mulberry32(seed);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const base = new THREE.Color(tint);
  for (let i = 0; i < count; i++) {
    const p = heartAreaPoint(rnd, rnd() < edgeRatio);
    pos[i * 3] = p[0] * HEART_K;
    pos[i * 3 + 1] = HEART_Y + (p[1] - HEART_CY) * HEART_K;
    // 立体心体：星点铺满一个有厚度的 3D 心形实体（中心厚、边缘薄）。
    // z 用球冠剖面 sqrt(1-k²) 撑开，侧看是一枚饱满的心而不是一条星光柱。
    // 正面轮廓由边缘薄层勾出，亮度分布不变，所以正面观感和原版一致。
    const depth = (rnd() * 2 - 1) * p[2];
    pos[i * 3 + 2] = depth * zSpread * 1.7;
    // 亮度做成长尾分布：多数是暗星，少数几颗很亮（保持原版数值，不整体提亮）
    const b = 0.30 + Math.pow(rnd(), 2.2) * 1.05;
    col[i * 3] = base.r * b;
    col[i * 3 + 1] = base.g * b;
    col[i * 3 + 2] = base.b * b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    map: TEX_SPARK, size, sizeAttenuation: true, vertexColors: true,
    transparent: true, opacity: 0, depthWrite: false,
    depthTest: true,                      // 要测深度：星芒不能盖在照片球上面
    blending: THREE.AdditiveBlending
  });
  const pts = new THREE.Points(geo, mat);
  pts.visible = false;
  pts.frustumCulled = false;
  world.add(pts);
  return pts;
}

/* 三档尺寸，粒子的远近/大小才有层次 */
const heartStarsFine = heartStarLayer(900, 1.15, 20241, 0.40, 0xfff4e0, 2.2);
const heartStarsMid  = heartStarLayer(330, 2.35, 20243, 0.42, 0xfff6e6, 3.0);
const heartStarsBig  = heartStarLayer(52, 4.4, 20242, 0.30, 0xfff0d2, 3.4);

/* 心口 → 心尖的中轴星流 ----------------------------------------------------------
   原片最显眼的一道：星光从心口凹处聚成一束，顺着中轴往下淌、越收越窄，到心尖
   并成一点，再接上 heartFall 垂到地面。
   这层是「叠加」的独立星芒，不是在主粒子层里挖一条光柱——挖出来的会有硬边，
   用户会把那条边当成「这块没有星光」。叠加只会让中间更亮，不会把心形劈开。
   每个点带一个固定的横向偏移 g，通道宽度 sig 随高度收窄，于是点沿着一条
   上宽下窄的漏斗往下走，看起来就是星光在汇拢。 */
const heartStream = (() => {
  const n = 460, rnd = mulberry32(91827);
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const gs = new Float32Array(n), spd = new Float32Array(n);
  const base = new THREE.Color(0xfff6e8);
  const TOP = 0.92, BOT = -1.06, SPAN = TOP - BOT;

  const place = (i, y, t) => {
    let x = gs[i] * (0.235 * Math.pow(1 - t, 0.7) + 0.015) + 0.03 * Math.sin(y * 6);
    if (heartG(x, y) > 0.01) x *= 0.45;             // 别淌出心形外
    pos[i * 3] = x * HEART_XK * HEART_K;
    pos[i * 3 + 1] = HEART_Y + (y - HEART_CY) * HEART_K;
  };
  for (let i = 0; i < n; i++) {
    const u1 = Math.max(1e-6, rnd());
    gs[i] = Math.sqrt(-2 * Math.log(u1)) * Math.cos(TAU * rnd()) * 0.5;
    spd[i] = 0.10 + rnd() * 0.10;
    const t = rnd(), y = TOP - t * SPAN;
    place(i, y, t);
    pos[i * 3 + 2] = 0.35 + (rnd() - 0.5) * 1.1;   // 略靠前，压在底噪上面
    const b = 0.72 + Math.pow(rnd(), 1.6) * 1.10;   // 比底噪亮一档，才成「流」
    col[i * 3] = base.r * b; col[i * 3 + 1] = base.g * b; col[i * 3 + 2] = base.b * b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    map: TEX_SPARK, size: 1.6, sizeAttenuation: true, vertexColors: true,
    transparent: true, opacity: 0, depthWrite: false, depthTest: true,
    blending: THREE.AdditiveBlending
  });
  const pts = new THREE.Points(geo, mat);
  pts.visible = false;
  pts.frustumCulled = false;
  world.add(pts);
  return {
    pts, gs, spd, n, TOP, BOT, SPAN,
    step(dt) {
      const a = geo.attributes.position.array;
      for (let i = 0; i < n; i++) {
        let y = (a[i * 3 + 1] - HEART_Y) / HEART_K + HEART_CY;
        y -= dt * spd[i];
        if (y < BOT) y += SPAN;
        place(i, y, (TOP - y) / SPAN);
      }
      geo.attributes.position.needsUpdate = true;
    }
  };
})();

/* 心尖往下淌的星流：原片从心尖垂下来，越往下越淡，最后化进地面的柔光里 */
const heartFall = (() => {
  const n = 320, rnd = mulberry32(7777);
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    seed[i] = rnd();
    const t = rnd();                                     // 0 心尖 … 1 地面
    const spread = 0.10 + t * 0.42;                       // 收窄：之前散到 ±1.25，在左下/右下堆出溢出
    pos[i * 3] = (rnd() - 0.5) * 2 * spread;
    pos[i * 3 + 1] = 3.0 - t * 2.55;
    pos[i * 3 + 2] = (rnd() - 0.5) * 1.2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.PointsMaterial({
    map: TEX_SPARK, color: 0xffeccd, size: 0.7, sizeAttenuation: true,
    transparent: true, opacity: 0, depthWrite: false, depthTest: true,
    blending: THREE.AdditiveBlending
  });
  const pts = new THREE.Points(geo, mat);
  pts.visible = false;
  pts.frustumCulled = false;
  world.add(pts);
  return pts;
})();

/* 心尖下面的地面光环：原片是一圈化开的淡椭圆弧，不是实心光斑。
   填充渐变像一坨土、9 道描边又像塑料呼啦圈；现在中心留空、只留一道细环。 */
const groundRing = (() => {
  const W = 512, H = 256, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  // 椭圆形径向渐变：中心亮、边缘化开
  g.save();
  g.translate(W / 2, H / 2);
  g.scale(1, H / W);
  // 原片是「一圈化开的椭圆光环」，不是一坨填充光斑：中心留空，环带上才亮
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, W / 2);
  grad.addColorStop(0, 'rgba(255,214,160,0)');
  grad.addColorStop(0.42, 'rgba(255,214,160,0)');
  grad.addColorStop(0.76, 'rgba(255,228,190,0.36)');
  grad.addColorStop(0.88, 'rgba(255,214,170,0.12)');
  grad.addColorStop(1, 'rgba(255,180,110,0)');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(0, 0, W / 2, 0, TAU);
  g.fill();
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: t, color: 0xffeed4, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false
  }));
  sp.scale.set(7.0, 2.1, 1);
  sp.position.set(0, 0.18, 0.4);
  sp.renderOrder = 0;
  sp.visible = false;
  world.add(sp);
  return sp;
})();

/* 原先这里铺了 165 个金色虚焦光斑（bokeh）做「景深」，问题是：
   满屏大光球喧宾夺主，把细密星光压成了黄气泡；而且它们 depthTest:false，
   会直接盖在照片球上面。原片散落形态是干净的夜空 + 细星点，所以整层去掉。 */

/* ---------------------------- 绽放用大星芒 ---------------------------- */
const burstGroup = new THREE.Group();
burstGroup.visible = false;
world.add(burstGroup);
const bursts = [];
{
  const rnd = mulberry32(2468);
  // 原片 19s 的绽放是十来枚中等大小的十字星散在星空里，还带粉 / 青色。
  // 之前这里有一枚 scale=20 的孤星，横跨半个屏幕，跟原片完全不是一个东西。
  const conf = [
    [-8.5, 13.5, 1, 5.2, 0xfff0d8, 0.72],
    [ 7.8, 11.2, 2, 4.6, 0xff9ed0, 0.62],
    [-5.5,  5.5, 3, 4.0, 0xffe9c0, 0.58],
    [ 9.2,  4.8, 1, 3.6, 0x7fe8fa, 0.55],
    [ 2.5, 16.0, 0, 3.4, 0xffffff, 0.52],
    [-10.5, 9.0, 2, 3.2, 0xffd8e8, 0.48],
    [ 5.0,  8.0, 2, 3.0, 0xffe9c0, 0.50],
    [-2.0,  2.5, 3, 2.8, 0xc8e8f2, 0.46],
    [11.0, 14.0, 1, 2.6, 0xffffff, 0.44],
    [-8.0, 17.0, 0, 2.4, 0xffe9c0, 0.42],
    [ 0.5, 12.0, 3, 2.2, 0xffd8e8, 0.40],
    [-12.0, 3.5, 2, 2.0, 0xc8e8f2, 0.38]
  ];
  conf.forEach(([x, y, z, sc, col, op]) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX_SPARK, color: col, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true,
      rotation: rnd() * 0.4 - 0.2
    }));
    sp.position.set(x, y, z);
    sp.scale.setScalar(sc);
    sp.userData = { base: sc, op, phase: rnd() * TAU };
    burstGroup.add(sp);
    bursts.push(sp);
  });
}

/* ---------------------------- 深蓝星云背景 ---------------------------- */
{
  const s2 = 512, c = document.createElement('canvas');
  c.width = c.height = s2;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(s2 * 0.5, s2 * 0.52, 0, s2 * 0.5, s2 * 0.52, s2 * 0.5);
  rg.addColorStop(0, 'rgba(52,74,116,.78)');
  rg.addColorStop(0.42, 'rgba(26,40,68,.5)');
  rg.addColorStop(1, 'rgba(6,10,18,0)');
  g.fillStyle = rg; g.fillRect(0, 0, s2, s2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const neb = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false, depthTest: false, opacity: 0
  }));
  neb.position.set(0, 9, -34);
  neb.scale.set(120, 78, 1);
  neb.renderOrder = -1;
  world.add(neb);
  window.__neb = neb;
}

/* ---------------------------- 树顶星光 ---------------------------- */
const starMat = new THREE.SpriteMaterial({
  map: TEX_STAR, color: 0xf4f7ee, transparent: true,
  blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false
});
const topStar = new THREE.Sprite(starMat);
topStar.position.set(0, TREE_H + 0.38, 0);
topStar.scale.set(3.7, 3.7, 1);
topStar.renderOrder = 6;
world.add(topStar);

// 星星背后的十字星芒
const starFlare = new THREE.Sprite(new THREE.SpriteMaterial({
  map: TEX_SPARK, color: 0xfff0d2, transparent: true, opacity: 0.0,
  blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false
}));
starFlare.position.copy(topStar.position);
starFlare.scale.set(10, 10, 1);
starFlare.renderOrder = 5;
world.add(starFlare);

const starGlow = new THREE.Sprite(new THREE.SpriteMaterial({
  map: TEX_GLOW, color: 0xfff2d8, transparent: true, opacity: 0.12,
  blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false
}));
starGlow.position.copy(topStar.position);
starGlow.scale.set(5.4, 5.4, 1);
starGlow.renderOrder = 5;
world.add(starGlow);

/* 树底柔和光雾 */
const baseGlow = new THREE.Sprite(new THREE.SpriteMaterial({
  map: TEX_GLOW, color: 0xffc07a, transparent: true, opacity: 0.04,
  blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false
}));
baseGlow.position.set(0, 0.5, -1.5);
baseGlow.scale.set(17, 7.4, 1);
baseGlow.renderOrder = 0;
world.add(baseGlow);

const midGlow = new THREE.Sprite(baseGlow.material.clone());
midGlow.material.opacity = 0.03;
midGlow.position.set(0, 7, -4);
midGlow.scale.set(14, 15, 1);
world.add(midGlow);

/* ---------------------------- 照片 --------------------------------- */
const photoSlots = [];
{
  const rnd = mulberry32(888);
  const N = 18;                       // 花环上正好一圈
  const HALF = N / 2;
  // 环上第 i 个球和第 N-1-i 个球，正好是「绕 Y 翻 180°」互换的一对。
  // 让这一对的 z 相反、球径相同，翻到背面时同一位置的球才不会突然变大变小
  // —— 否则装饰两面一样了，照片球那一圈看着还是两张不同的图。
  const pair = [];
  for (let k = 0; k < HALF; k++) {
    pair.push({
      z: Math.cos(k * 2.39996323) * 1.12,
      jr: (rnd() - 0.5) * 0.16,
      scale: 0.82 + rnd() * 0.3,
      scaleW: 1.22 + rnd() * 0.14,
      phase: rnd() * TAU
    });
  }
  for (let i = 0; i < N; i++) {
    // 树上：沿高度螺旋挂一圈
    const t = 0.2 + (i / N) * 0.45 + (i % 3) * 0.012;
    const a = i * 2.4 + 0.3;
    const r = surfRadius(t) * 1.03;
    // 花环：从 12 点开始顺时针均匀嵌在环带上
    const wa = Math.PI * 0.5 - (15 + i * 330 / (N - 1)) * Math.PI / 180;
    const p = pair[Math.min(i, N - 1 - i)];
    const wr = WREATH_R + WREATH_T * (0.26 + p.jr);
    // 球沿环体截面「前后」交替分布：不再是全挤在正面一层，侧看才有一圈立体感
    const wz = (i < HALF ? 1 : -1) * p.z;
    photoSlots.push({
      tree: new THREE.Vector3(Math.cos(a) * r, t * TREE_H, Math.sin(a) * r),
      scatter: new THREE.Vector3((rnd() - 0.5) * 40, 0.5 + rnd() * 18, 2 + rnd() * 9),
      wreath: new THREE.Vector3(Math.cos(wa) * wr, WREATH_Y + Math.sin(wa) * wr, wz),
      scale: p.scale,
      scaleW: p.scaleW,                // 花环上的球径 ≈ 环带宽度的三分之一
      phase: p.phase
    });
  }
}

function addPhotoTexture(tex, isDefault = false, slotIndex = null, srcImg = null) {
  const si = slotIndex === null ? state.photos.length : slotIndex;
  const slot = photoSlots[si % photoSlots.length];
  const mat = new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false, depthTest: false,
    color: 0xffffff
  });
  const sp = new THREE.Sprite(mat);
  sp.position.copy(slot.tree);
  sp.scale.setScalar(slot.scale);
  sp.renderOrder = 8;
  sp.userData = { slot, base: slot.scale, isDefault, src: srcImg };
  world.add(sp);
  state.photos.push(sp);
  applyPhotoLimit();
  updateMeta();
  return sp;
}

function applyPhotoLimit() {
  // 数量少时也要沿花环均匀分布，不能挤在一边；
  // 树形态挂太多会糊成一圈，最多 8 个。
  const n = state.photos.length;
  const cap = state.mode === 'tree' ? Math.min(state.photoLimit, 8) : state.photoLimit;
  const lim = Math.max(0, Math.min(cap, n));
  const keep = new Set();
  for (let k = 0; k < lim; k++) keep.add(Math.round(k * n / lim) % n);
  state.photos.forEach((sp, i) => {
    sp.visible = keep.has(i);
    sp.material.opacity = state.showFrame ? 1 : 0.92;
  });
}

function updateMeta() {
  const el = document.getElementById('meta');
  const n = state.photos.filter(p => !p.userData.isDefault).length;
  if (!n) {
    el.textContent = '还没有照片 · 可一次选择多张';
  } else {
    el.textContent = `已经放进 ${n} 张回忆 · 可继续添加`;
  }
  const thumbs = document.getElementById('thumbs');
  if (thumbs.childElementCount !== Math.min(n, 7)) {
    thumbs.innerHTML = '';
    state.photos.filter(p => !p.userData.isDefault).slice(0, 7).forEach(p => {
      const i = document.createElement('i');
      i.style.backgroundImage = `url(${p.material.map.image.toDataURL('image/jpeg', 0.5)})`;
      i.style.cursor = 'pointer';
      i.title = '点击看大图';
      i.addEventListener('click', () => openViewer(p));
      thumbs.appendChild(i);
    });
  }
}

// 默认放几张空相框
{
  const empty = photoTexture(null);
  for (let i = 0; i < photoSlots.length; i++) addPhotoTexture(empty, true, i);
}

/* ---------------------------- 照片大图查看 ---------------------------- */
const vf = {
  el: document.getElementById('viewer'),
  img: document.getElementById('vfImg'),
  ghost: document.getElementById('vfGhost'),
  stage: document.getElementById('vfStage'),
  wrap: document.querySelector('.vf-wrap'),
  idxEl: document.getElementById('vfIdx'),
  idx: 0,
  open: false,
  token: 0,
  raw: null
};
function visiblePhotos() {
  return state.photos.filter(sp => sp.visible);
}
function viewerPhotos() {
  return state.photos.filter(sp => sp.visible && !sp.userData.isDefault);
}
function realPhotoCount() {
  return state.photos.filter(p => !p.userData.isDefault).length;
}

/* 取一张照片的 src 与原始像素尺寸，供相框排版与预载用 */
function viewerPhotoData(sp) {
  if (!sp) return null;
  try {
    if (sp.userData.src && sp.userData.src.src) {
      const im = sp.userData.src;
      return { src: im.src, w: im.naturalWidth || im.width || 4, h: im.naturalHeight || im.height || 3 };
    }
    const cv = sp.material.map.image;
    return { src: cv.toDataURL('image/png'), w: cv.width || 4, h: cv.height || 3 };
  } catch (e) { return null; }
}

/* 相片舞台按图片比例铺满可用空间（58vw × 64vh 之内），翻页时宽高平滑过渡 */
function fitStage(w, h) {
  vf.raw = { w, h };
  const maxW = Math.min(window.innerWidth * 0.58, 520);
  const maxH = window.innerHeight * 0.64;
  const r = Math.min(maxW / Math.max(1, w), maxH / Math.max(1, h));
  vf.stage.style.width = Math.max(160, Math.round(w * r)) + 'px';
  vf.stage.style.height = Math.max(120, Math.round(h * r)) + 'px';
}

/* 换照片的动画：旧图留在 ghost 层往一侧滑出淡出，新图从另一侧带一点放大滑入，
   相框同时轻弹一下、一道暖光扫过。
   dir > 0 下一张（新图从右边进）；dir < 0 上一张（从左边进）；0 直接显示。 */
function showViewerPhoto(data, dir) {
  const id = ++vf.token;
  let done = false;
  const commit = () => {
    if (done) return;
    done = true;
    if (id !== vf.token) return;

    if (dir === 0) vf.stage.style.transition = 'none';    // 打开时不要从 0 尺寸长出来
    fitStage(data.w, data.h);
    if (dir === 0) requestAnimationFrame(() => { vf.stage.style.transition = ''; });

    const old = vf.img.getAttribute('src');
    if (dir !== 0 && old) {
      vf.ghost.src = old;
      vf.ghost.style.display = 'block';
      vf.ghost.className = '';
      void vf.ghost.offsetWidth;                          // 强制重排，动画才会重新播
      vf.ghost.classList.add(dir > 0 ? 'vf-out-l' : 'vf-out-r');
    } else {
      vf.ghost.style.display = 'none';
    }

    vf.img.className = '';
    vf.img.setAttribute('src', data.src);
    void vf.img.offsetWidth;

    if (dir !== 0) {
      vf.img.classList.add(dir > 0 ? 'vf-in-r' : 'vf-in-l');
      vf.stage.classList.remove('sweep');
      void vf.stage.offsetWidth;
      vf.stage.classList.add('sweep');
      vf.wrap.classList.remove('bump');
      void vf.wrap.offsetWidth;
      vf.wrap.classList.add('bump');
    }

    setTimeout(() => {
      if (id !== vf.token) return;
      vf.ghost.style.display = 'none';
      vf.ghost.removeAttribute('src');
      vf.stage.classList.remove('sweep');
    }, 580);
  };
  // 先预载，拿到真实尺寸再动，避免旧图已经滑走了新图还没解码
  const pre = new Image();
  pre.onload = commit;
  pre.onerror = commit;
  pre.src = data.src;
  if (pre.complete && pre.naturalWidth) commit();
}

function renderViewer(dir = 0) {
  const list = viewerPhotos();
  if (!list.length) return;
  vf.idx = ((vf.idx % list.length) + list.length) % list.length;
  vf.idxEl.textContent = `${vf.idx + 1} / ${list.length}`;
  const data = viewerPhotoData(list[vf.idx]);
  if (data) showViewerPhoto(data, dir);
}
function openViewer(target = 0, silent = false) {
  // 先切到「散落」形态：树形态下照片被限制成 8 个，列表会不全
  if (state.mode !== 'scatter') setMode('scatter', silent);
  const list = viewerPhotos();
  if (!list.length) {
    if (silent) toast('还没有照片 · 点右侧「放进照片」上传几张', 2400);
    else dom.file.click();
    return;
  }
  const i = typeof target === 'number' ? target : list.indexOf(target);
  vf.idx = i < 0 ? 0 : i;
  vf.open = true;
  renderViewer();
  vf.el.classList.add('on');
  document.body.classList.add('viewing');
  // 刚打开时手还比着 👌，别让它立刻又被当成「下一张」翻页
  lastFire = performance.now();
  gArmed = false;
  gFired = 'ok';
}
function closeViewer() {
  vf.open = false;
  vf.el.classList.remove('on');
  document.body.classList.remove('viewing');
  if (state.mode !== 'tree') setMode('tree');
  // 关掉后手要是还比着 👌，别让它立刻又把相框打开：解除武装 + 冷却
  lastFire = performance.now();
  gArmed = false;
  gFired = 'ok';
}
function stepViewer(d) {
  if (!vf.open) return;
  vf.idx += d;
  renderViewer(d > 0 ? 1 : -1);
}
document.getElementById('vfClose').addEventListener('click', closeViewer);
document.getElementById('vfPrev').addEventListener('click', () => stepViewer(-1));
document.getElementById('vfNext').addEventListener('click', () => stepViewer(1));
vf.el.addEventListener('click', e => { if (e.target === vf.el) closeViewer(); });
window.addEventListener('resize', () => { if (vf.open && vf.raw) fitStage(vf.raw.w, vf.raw.h); });
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && vf.open) closeViewer();
  if (!vf.open) return;
  if (e.key === 'ArrowLeft') stepViewer(-1);
  if (e.key === 'ArrowRight') stepViewer(1);
});
// 画框角落装饰
{
  const url = cornerOrnamentTexture().image.toDataURL();
  document.querySelectorAll('.vf-orn').forEach(el => { el.style.backgroundImage = `url(${url})`; });
}

/* ---------------------------- 模式切换 ---------------------------- */
const tmpVec = new THREE.Vector3();
function snapshotCurrent() {
  const from = dustGeo.getAttribute('aFrom');
  const to = dustGeo.getAttribute('aTo');
  const m = state.morph;
  for (let i = 0; i < N_DUST * 3; i++) {
    from.array[i] = from.array[i] + (to.array[i] - from.array[i]) * m;
  }
  from.needsUpdate = true;

  const gf = garGeo.getAttribute('aFrom');
  const gt = garGeo.getAttribute('aTo');
  const gm = state.morph;
  for (let i = 0; i < N_GARLAND * 3; i++) {
    gf.array[i] = gf.array[i] + (gt.array[i] - gf.array[i]) * gm;
  }
  gf.needsUpdate = true;
}

let morphT = 1;
function setMode(mode, silent = false) {
  if (!MODE_FN[mode]) return;
  if (state.mode === mode && state.morphTarget === 1) return;

  snapshotCurrent();
  const target = new Float32Array(N_DUST * 3);
  MODE_FN[mode](N_DUST, mode === 'tree' ? 20241224 : mode.length * 977, target);
  dustGeo.getAttribute('aTo').array.set(target);
  dustGeo.getAttribute('aTo').needsUpdate = true;

  state.morph = 0;
  state.morphTarget = 1;
  morphT = 0;
  state.mode = mode;

  applyPhotoLimit();

  document.querySelectorAll('.mode').forEach(b => {
    b.classList.toggle('active', b.dataset.mode === mode);
  });
  if (!silent) toast({
    tree: '星光聚拢，圣诞树回来了', scatter: '回忆散开，慢慢飘', bloom: '星芒绽放',
    wreath: '为你编一只圣诞花环', heart: '星光排成一颗心'
  }[mode]);
}

/* ---------------------------- UI ---------------------------- */
const dom = {
  hero: document.getElementById('hero'),
  panel: document.getElementById('panel'),
  camBox: document.getElementById('camBox'),
  camState: document.getElementById('camState'),
  webcam: document.getElementById('webcam'),
  debug: document.getElementById('debug'),
  file: document.getElementById('fileInput'),
  meta: document.getElementById('meta'),
  toast: document.getElementById('toast'),
  hudFps: document.getElementById('hudFps'),
  hudGpu: document.getElementById('hudGpu'),
  hudLat: document.getElementById('hudLat')
};

let toastTimer = 0;
function toast(msg, ms = 2200) {
  dom.toast.textContent = msg;
  dom.toast.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => dom.toast.classList.remove('on'), ms);
}

document.getElementById('addPhoto').addEventListener('click', () => dom.file.click());
dom.file.addEventListener('change', e => handleFiles(e.target.files));

function handleFiles(files) {
  const list = Array.from(files || []).filter(f => f.type.startsWith('image/'));
  if (!list.length) return;
  let loaded = 0;
  list.slice(0, 12).forEach(file => {
    const reader = new FileReader();
    reader.onload = ev => {
      const img = new Image();
      img.onload = () => {
        // 替换掉一个默认空相框
        const emptyIdx = state.photos.findIndex(p => p.userData.isDefault);
        if (emptyIdx >= 0) {
          const sp = state.photos[emptyIdx];
          sp.material.map.dispose();
          sp.material.map = photoTexture(img);
          sp.material.needsUpdate = true;
          sp.userData.isDefault = false;
          sp.userData.src = img;
        } else {
          addPhotoTexture(photoTexture(img), false, null, img);
        }
        loaded++;
        applyPhotoLimit();
        updateMeta();
        if (loaded === list.length) toast(`已放入 ${loaded} 张回忆`);
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });
}

// 拖拽上传
['dragover', 'drop'].forEach(t => window.addEventListener(t, e => {
  e.preventDefault();
  if (t === 'drop') handleFiles(e.dataTransfer.files);
}));

// 模式按钮
document.querySelectorAll('.mode').forEach(btn => {
  btn.addEventListener('click', () => setMode(btn.dataset.mode));
});

// 滑杆
function bindSlider(id, out, fn, fmt) {
  const el = document.getElementById(id);
  const label = document.getElementById(out);
  const apply = () => {
    const v = +el.value;
    label.textContent = fmt ? fmt(v) : v;
    fn(v);
  };
  el.addEventListener('input', apply);
  apply();
}
bindSlider('sGlow', 'vGlow', v => { state.glow = v / 100; }, v => v + '%');
bindSlider('sPhotos', 'vPhotos', v => { state.photoLimit = v; applyPhotoLimit(); });
bindSlider('sGarland', 'vGarland', v => {
  state.garland = v / 100;
  garland.visible = v > 0;
  garGeo.setDrawRange(0, Math.floor(N_GARLAND * (v / 100)));
}, v => v + '%');
bindSlider('sDust', 'vDust', v => {
  const n = Math.floor(N_DUST * (v / 100));
  dustGeo.setDrawRange(0, n);
}, v => v + '%');
bindSlider('sSize', 'vSize', v => { state.size = v / 100; }, v => v + '%');
bindSlider('sSpin', 'vSpin', v => { state.spin = v / 100; }, v => v + '%');

function bindSwitch(id, fn) {
  const el = document.getElementById(id);
  el.addEventListener('click', () => {
    el.classList.toggle('on');
    fn(el.classList.contains('on'));
  });
}
bindSwitch('swStar', on => { state.showStar = on; topStar.visible = on; starGlow.visible = on; });
bindSwitch('swFrame', on => {
  state.showFrame = on;
  state.photos.forEach(p => { p.material.opacity = on ? 1 : 0.96; });
});
bindSwitch('swSnow', on => { state.showSnow = on; snowPoints.visible = on; });
bindSwitch('swUi', on => document.body.classList.toggle('ui-hidden', on));

/* 顶栏按钮 */
const helpBox = document.getElementById('gestureHelp');
/* 指引面板和「光影」面板同位置：打开指引时把光影面板一并收掉（body.help-open） */
function setHelp(on) {
  helpBox.classList.toggle('on', on);
  document.body.classList.toggle('help-open', on);
}
document.getElementById('btnHelp').addEventListener('click', e => {
  e.stopPropagation();
  setHelp(!helpBox.classList.contains('on'));
});
document.addEventListener('click', e => {
  if (helpBox.classList.contains('on') && !helpBox.contains(e.target)) setHelp(false);
});
document.getElementById('btnCamera').addEventListener('click', () => {
  setHelp(false);
  if (camOn) { toast('手势已开启，举起手试试'); return; }
  toast('正在连接摄像头…');
  startCamera();
});
document.getElementById('btnFull').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
});
document.getElementById('btnPhone').addEventListener('click', () => {
  toast('手机模式：用手机浏览器打开同一地址');
});
document.getElementById('btnReset').addEventListener('click', () => {
  setMode('tree');
  state.userRot = 0;
  state.camZ = 40;
  camera.position.z = 40;
  toast('已复位');
});

/* HUD 粒子数 */
{
  const el = document.getElementById('hudDust');
  if (el) el.textContent = (N_DUST + N_LIGHT + N_GARLAND).toLocaleString('en-US');
}

// 鼠标 / 触摸
window.addEventListener('pointermove', e => {
  state.pointer.x = (e.clientX / window.innerWidth - 0.5) * 2;
  state.pointer.y = (e.clientY / window.innerHeight - 0.5) * 2;
});

// 点照片球放大
const projVec = new THREE.Vector3();
function pickPhoto(clientX, clientY) {
  const list = visiblePhotos();
  const w = window.innerWidth, h = window.innerHeight;
  let best = null, bestD = 40;
  list.forEach(sp => {
    projVec.copy(sp.position).project(camera);
    if (projVec.z > 1) return;
    const sx = (projVec.x * 0.5 + 0.5) * w;
    const sy = (-projVec.y * 0.5 + 0.5) * h;
    const d = Math.hypot(sx - clientX, sy - clientY);
    if (d < bestD) { bestD = d; best = sp; }
  });
  return best;
}

let downAt = null;
canvas.addEventListener('pointerdown', e => {
  state.drag.on = true; state.drag.lastX = e.clientX;
  downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointerup', e => {
  state.drag.on = false;
  if (!downAt) return;
  const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
  const quick = performance.now() - downAt.t < 600;
  downAt = null;
  if (moved < 6 && quick && !vf.open) {
    const hit = pickPhoto(e.clientX, e.clientY);
    if (hit) openViewer(hit);
  }
});
canvas.addEventListener('pointermove', e => {
  if (!state.drag.on) return;
  state.userRot += (e.clientX - state.drag.lastX) * 0.006;
  state.drag.lastX = e.clientX;
});
window.addEventListener('wheel', e => {
  state.camZ = THREE.MathUtils.clamp(state.camZ + e.deltaY * 0.014, 22, 58);
}, { passive: true });

window.addEventListener('keydown', e => {
  const map = { '1': 'tree', '2': 'scatter', '3': 'bloom', '4': 'wreath', '5': 'heart' };
  if (map[e.key]) setMode(map[e.key]);
  if (e.key.toLowerCase() === 'h') document.body.classList.toggle('ui-hidden');
});

/* ---------------------------- 手势 ---------------------------- */
let landmarker = null, camOn = false, camStarting = false;
let lastDetect = 0, lastVideoTime = -1;
let lastFire = 0;
let gestureRot = null;
// 按 B 键在「正面 / 背面」之间翻：鼠标拖动 0.006 弧度每像素，
// 转到 180° 要拖 1100 多像素，实际上很难拖准，想看清背面只能靠这个键。
let wreathBackView = false;
window.addEventListener('keydown', (e) => {
  if (e.key !== 'b' && e.key !== 'B') return;
  if (state.mode !== 'wreath') return;
  wreathBackView = !wreathBackView;
  state.userRot = 0;
  gestureRot = null;
});
// 手横向位置 → 星光摆动的目标值与当前值（-1 左 … +1 右）
let swayTX = 0, swayX = 0;
// 双手拉开 → 镜头推近的量（0 原始机位 … 1 推到最近）
let zoomKT = 0, zoomK = 0;
// 双手检测经常掉帧（一只手被另一只挡住、手滑到画面边缘、转身时短暂丢失），
// 掉一两帧就归零的话镜头会像撞墙一样弹回去 —— 这里给一个「保持窗口」：
// 窗口内的丢帧不改放大量，真的松手了才退回。
let zoomHoldUntil = 0;
let zoomTwoFrames = 0;

// 调试开关（必须在 animate 启动前定义）
//   ?hide=star,photo,spark,glow,ring  逐层关掉，排查画面异常
//   ?zoom=1                          锁在推满的机位，方便截图对比
const HIDE = new Set(((location.search.match(/[?&]hide=([a-z,]+)/) || [])[1] || '').split(',').filter(Boolean));
const ZDBG = parseFloat((location.search.match(/[?&]zoom=([\d.]+)/) || [])[1] || '');
if (ZDBG > 0) { zoomKT = zoomK = Math.min(1, ZDBG); }
// 调试用：?rot=1.4 强制把场景绕 Y 轴转到指定角度，方便检查侧面（正常打开不会触发）
const _rotDbg = (location.search.match(/[?&]rot=(-?[\d.]+)/) || [])[1];
const ROT_FIXED = _rotDbg !== undefined ? parseFloat(_rotDbg) : null;

/* 两掌距离 → 放大量。0.20 是刚拉开，0.62 就推满 */
function spanToZoom(span) {
  return Math.max(0, Math.min(1, (span - 0.20) / 0.42));
}
/* 没认到双手：保持窗口内不动，过期才放开 */
function zoomRelease(now) {
  if (now >= zoomHoldUntil) zoomKT = 0;
}

/* 手横向位置 → 星光摆动。最忌「每帧都追着手心跑」：
   手举着不动时，检测坐标那点抖动会被放大成整棵树一直在摇。
   所以中间留一段死区（手心大致居中就当没动），回到 0 就真的定住；
   再对目标值本身做一次低通，手快速划过时也不会突然甩过去。 */
function swayTarget(v) {
  v = Math.max(-1, Math.min(1, v));
  const dz = Math.abs(v) < 0.16 ? 0 : (Math.sign(v) * (Math.abs(v) - 0.16)) / 0.84;
  swayTX += (dz - swayTX) * 0.16;
}
const gHist = [];
let gMajor = 'none', gMajorSince = 0, gArmed = true, gFired = '';
let gPaused = false, gSeenSince = 0, gPausedPainted = false;let detectLatency = 0;

const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [0, 9], [9, 10], [10, 11], [11, 12],
  [0, 13], [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
  [5, 9], [9, 13], [13, 17]
];

/* 手的尺度归一化：以「手腕 → 中指掌指关节」为 1 个单位，
   这样手离镜头远近、手掌大小都不影响判定。 */
function handInfo(lm) {
  const d = (a, b) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y);
  const s = Math.max(0.02, d(0, 9));
  // 手指伸直判据：指尖要比「近端指间关节」离手腕更远。
  // 比「指尖到腕的固定阈值」稳得多：手指一弯，指尖必然缩回掌心方向。
  const F = [[8, 6], [12, 10], [16, 14], [20, 18]];   // 指尖、PIP 关节
  const ext = F.map(([tip, pip]) => (d(tip, 0) > d(pip, 0) * 1.05 ? 1 : 0));
  return {
    s,
    ext,
    n: ext.reduce((a, b) => a + b, 0),
    pinch: d(4, 8) / s,        // 拇指尖 ↔ 食指尖
    spread: d(8, 12) / s,      // 食指 ↔ 中指距离
    thumbOut: d(4, 0) / s,     // 拇指尖 ↔ 腕：握拳时收在掌心，伸开时明显拉开
    thumbLen: d(4, 2) / s,     // 拇指自身伸直的幅度（折叠时接近 0）
    thumbUp: lm[4].y < lm[3].y + 0.06,   // 拇指尖不低过指间关节（画面坐标 y 向下）
  };
}

/* 手势两两互斥。顺序很重要：组合手势先判，全曲/全伸这种兜底放后面。 */
function classify(lm) {
  const d = (a, b) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y);
  const { s, ext, n, pinch, thumbOut, thumbLen, thumbUp } = handInfo(lm);
  const [idx, mid, ring, pinky] = ext;

  // 手离镜头太远（画面里太小）就不判定，免得背景里一晃就触发
  if (s < 0.055) return 'none';

  // 👌 拇指食指成环：指尖贴合、食指是弯的、中指确实伸着。
  //    中指单独要求 1.25（其余指 1.05）：👌 现在会弹出相框，代价大，
  //    握拳时中指那点「勉强过线」的抖动不能算数。
  const midStrong = d(12, 0) > d(10, 0) * 1.25;
  if (pinch < 0.38 && !idx && mid && midStrong) return 'ok';
  // 🖖 比3：食指 + 中指 + 无名指，小指收着
  if (idx && mid && ring && !pinky) return 'three';

  // 👍 四指收拢、拇指竖起（只在相框里生效：关掉相框）。
  //    拇指尖离腕 > 1.12 且拇指自身伸直 —— 握拳时这两个值都在 0.9 左右，够不到。
  if (n === 0 && thumbOut > 1.12 && thumbLen > 0.52 && thumbUp) return 'thumb';
  // ✊ 四指全曲
  if (n === 0) return 'fist';
  // 🖐 四指全伸：拇指收进掌心 =「比4」；拇指张开 = 张开手掌。
  //    两者指头数一样，只能靠拇指位置分：收起来时指尖落在掌骨头那一排中间，
  //    张开时指尖明显甩到手掌外面。这两个量都比单看 thumbOut 稳。
  if (n === 4) {
    const mx = (lm[5].x + lm[9].x + lm[13].x + lm[17].x) / 4;
    const my = (lm[5].y + lm[9].y + lm[13].y + lm[17].y) / 4;
    const thumbIn = Math.hypot(lm[4].x - mx, lm[4].y - my) / s;
    return (thumbIn < 0.70 && thumbOut < 1.08) ? 'four' : 'open';
  }
  // ✌️ 食指 + 中指
  if (idx && mid && !ring && !pinky) return 'victory';
  // ☝️ 只伸食指
  if (idx && !mid && !ring && !pinky) return 'point';
  return 'none';
}

// 一个手势一件事。
// 👌 是唯一「和照片有关」的手势：相框外打开相框，相框里翻下一张。
const GESTURE_ACTION = {
  fist: () => setMode('tree'),
  open: () => setMode('scatter'),
  four: () => setMode('heart'),      // ✋ 比4 → 星光排成爱心
  victory: () => setMode('bloom'),
  three: () => setMode('wreath'),   // 🖖 比3 → 编花环
  ok: () => {                       // 👌 捏合
    if (vf.open) { stepViewer(1); return; }
    if (!realPhotoCount()) { toast('还没有照片 · 点右侧「放进照片」上传几张', 2600); return; }
    openViewer(0, true);
  },
  point: null,                      // ☝️ 不触发动作，只连续控制转向
  thumb: () => { if (vf.open) closeViewer(); }   // 👍 只在相框里：关闭
};
const GESTURE_LABEL = {
  fist: '✊ 聚成圣诞树', open: '🖐 星光散落', four: '💗 星光变成爱心',
  victory: '✌️ 星芒绽放',
  three: '🖖 编花环', ok: '👌 打开照片', point: '☝️ 转动中',
  thumb: '👍 关闭相框', none: '未识别'
};
// 同一个手势在相框里的说法（只影响小窗提示文字）
const GESTURE_LABEL_IN = { ok: '👌 下一张', thumb: '👍 关闭相框' };
// 这个手势在当前场景允不允许用（功能本身不变，只是开关）
function gestureReady(g) {
  if (g === 'thumb') return vf.open;   // 👍：只在相框里关闭
  if (g === 'ok') return true;         // 👌：相框外打开、相框里翻页
  return !vf.open;                     // 其余只在自己那一侧生效
}

function drawLandmarks(ctx, lm) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  // 视频是 object-fit:cover，骨架要按同样的裁切方式对位，否则会偏
  const vw = dom.webcam.videoWidth || 640;
  const vh = dom.webcam.videoHeight || 480;
  const k = Math.max(w / vw, h / vh);
  const ox = (w - vw * k) / 2;
  const oy = (h - vh * k) / 2;
  const px = p => [p.x * vw * k + ox, p.y * vh * k + oy];

  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(217,189,134,.9)';
  ctx.shadowColor = 'rgba(255,220,160,.9)';
  ctx.shadowBlur = 8;
  CONNECTIONS.forEach(([a, b]) => {
    const [ax, ay] = px(lm[a]);
    const [bx, by] = px(lm[b]);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  });
  ctx.fillStyle = 'rgba(255,246,225,.95)';
  lm.forEach(p => {
    const [x, y] = px(p);
    ctx.beginPath();
    ctx.arc(x, y, 3.2, 0, TAU);
    ctx.fill();
  });
  ctx.shadowBlur = 0;
}

async function startCamera() {
  if (camOn || camStarting) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    dom.camState.textContent = '浏览器不支持摄像头';
    return;
  }
  camStarting = true;
  dom.camState.textContent = '正在连接摄像头…';

  const timer = setTimeout(() => {
    if (!dom.webcam.srcObject) dom.camState.textContent = '等待授权（点地址栏允许）';
  }, 7000);

  // 先连摄像头，用户能立刻看到画面；模型随后加载
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 } }, audio: false
    });
    clearTimeout(timer);
    dom.webcam.srcObject = stream;
    await dom.webcam.play().catch(() => {});
    dom.camBox.classList.remove('off');
    dom.camBox.classList.add('on');
    dom.camState.textContent = '模型加载中…';
  } catch (err) {
    clearTimeout(timer);
    console.warn('摄像头失败', err);
    dom.camState.textContent = isFile ? '摄像头被拦 · 用 start.bat 打开' : '摄像头未授权';
    camStarting = false;
    return;
  }

  try {
    if (!landmarker) {
      const fileset = await FilesetResolver.forVisionTasks('./libs/mediapipe/wasm');
      const opts = delegate => ({
        baseOptions: { modelAssetPath: './libs/mediapipe/hand_landmarker.model.wasm', delegate },
        runningMode: 'VIDEO', numHands: 2,
        minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5
      });
      try {
        landmarker = await HandLandmarker.createFromOptions(fileset, opts('GPU'));
      } catch (e) {
        landmarker = await HandLandmarker.createFromOptions(fileset, opts('CPU'));
      }
    }
    dom.camState.textContent = '识别中 ✓ 举起手试试';
    camOn = true;
    detect();
    if (!startCamera.helped) {
      startCamera.helped = true;
      setTimeout(() => setHelp(true), 400);
      setTimeout(() => setHelp(false), 7600);
    }
    toast('手势已就绪 · 一个手势一件事，稳住半秒生效', 3600);
  } catch (e) {
    console.warn('手势模型失败', e);
    dom.camState.textContent = isFile ? '手势模型被拦 · 用 start.bat 打开' : '手势模型加载失败';
    camStarting = false;
    camOn = false;
    if (isFile) {
      const n = document.getElementById('notice');
      if (n) n.classList.add('on');
    }
  }
}

function detect() {
  if (!camOn || !landmarker) return;
  requestAnimationFrame(detect);

  // 点右下小窗可以随时暂停手势，避免误触发
  if (gPaused) {
    if (!gPausedPainted) {
      const c = dom.debug.getContext('2d');
      c.clearRect(0, 0, c.canvas.width, c.canvas.height);
      dom.camState.textContent = '手势已暂停 · 点小窗恢复';
      gPausedPainted = true;
    }
    gHist.length = 0;
    gestureRot = null;
    swayTX = 0;
    zoomKT = 0; zoomHoldUntil = 0; zoomTwoFrames = 0;
    return;
  }
  gPausedPainted = false;

  const now = performance.now();
  if (now - lastDetect < 66) return;
  lastDetect = now;
  if (dom.webcam.readyState < 2) return;
  if (dom.webcam.currentTime === lastVideoTime) return;
  lastVideoTime = dom.webcam.currentTime;

  const t0 = performance.now();
  let result;
  try {
    result = landmarker.detectForVideo(dom.webcam, now);
  } catch (e) {
    return;
  }
  detectLatency = detectLatency * 0.85 + (performance.now() - t0) * 0.15;

  const ctx = dom.debug.getContext('2d');
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  // 只认「有点分量」的手：MediaPipe 偶尔会在背景里虚检出第二只手，
  // 尺寸太小的直接丢掉，免得平白掉进双手模式。
  const raw = (result.landmarks || []).filter(h => h && h.length >= 21);
  // 判手势要严（背景虚检不能触发动作）；算「双手距离」可以放宽一点，
  // 否则手稍微侧过去、离得远一点就被丢掉，两只手永远凑不齐。
  const hands = raw.filter(h => handInfo(h).s > 0.055);
  const pair = raw.filter(h => handInfo(h).s > 0.042);
  const lm = hands[0];

  if (!lm) {
    gHist.length = 0;
    gMajor = 'none'; gArmed = true; gFired = '';
    gSeenSince = 0;
    gestureRot = null;
    swayTX = 0;                        // 手离开画面，星光慢慢归位
    zoomTwoFrames = 0;                 // 手走了：保持窗口过期后镜头退回
    zoomRelease(now);
    dom.camState.textContent = '没看到手 · 手离镜头 40~80cm';
    return;
  }
  if (!gSeenSince) gSeenSince = now;

  /* ---------- 双手：拉开 = 放大星光，合拢 = 还原 ----------
     这是连续量，不做「触发/冷却」那套：两手距离直接映射成镜头推近量，
     松手或合拢就平滑退回。两只手同时出现时完全不判定单手手势，
     免得手掌互相当背景，把 ✊/🖐 判得一塌糊涂。 */
  if (pair.length >= 2) {
    const A = pair[0], B = pair[1];
    zoomTwoFrames++;
    // landmark 的 x 按帧宽归一化、y 按帧高归一化，两者不是同一尺度：
    // 横向差必须乘上宽高比才能和纵向差放进同一个 hypot。
    // 之前乘的是 0.75（越乘越小），左右拉开几乎不放大，只有上下拉开才有点反应。
    const vw = dom.webcam.videoWidth || 4, vh = dom.webcam.videoHeight || 3;
    const asp = Math.max(1, vw / vh);
    const dx = (A[9].x - B[9].x) * asp;
    const span = Math.hypot(dx, A[9].y - B[9].y);
    // 连续认到两帧才算真·双手：单帧虚检不该让镜头猛地一窜
    if (zoomTwoFrames >= 2) {
      // 检测帧率只有 ~15fps，不滤一下手一抖镜头就跟着跳
      zoomKT += (spanToZoom(span) - zoomKT) * 0.5;
      zoomHoldUntil = now + 900;             // 之后即使短暂丢手，也稳住 0.9 秒
    }

    gHist.length = 0;
    gMajor = 'none'; gArmed = true; gFired = '';
    gestureRot = null;
    swayTarget((0.5 - (A[9].x + B[9].x) / 2) * 2.4);
    drawLandmarks(ctx, A);
    drawLandmarks(ctx, B);
    dom.camState.textContent = zoomKT > 0.03
      ? `🙌 双手拉开 · 星光放大 ${Math.round(zoomKT * 100)}%`
      : '🙌 双手再拉开一点 · 星光放大';
    return;
  }
  zoomTwoFrames = 0;
  zoomRelease(now);

  // 手在画面里左右移动 → 整片星光跟着摆。这是连续量，不触发任何动作，
  // 所以和「☝️ 转树」叠加时是「一边转一边被手带得晃」，不冲突。
  // 用掌心（9 号点）的 x：屏幕右移为正（镜像后与手感一致）。
  swayTarget((0.5 - lm[9].x) * 2.4);

  drawLandmarks(ctx, lm);
  const info = handInfo(lm);
  const g = classify(lm);

  // 最近 8 帧多数投票，且当前这一帧也得是同一个手势，才认账
  gHist.push(g);
  if (gHist.length > 8) gHist.shift();
  const tally = {};
  gHist.forEach(x => { tally[x] = (tally[x] || 0) + 1; });
  let major = 'none', best = 0;
  for (const k in tally) if (tally[k] > best) { best = tally[k]; major = k; }
  if (major !== gMajor) { gMajor = major; gMajorSince = now; }

  if (major === 'none' || best < 4) { gArmed = true; gFired = ''; }
  else if (major !== gFired) gArmed = true;

  // 手势要「稳稳保持」才生效：切形态 0.40s，相框里翻页 0.26s。
  // 👌 会弹出相框，误触代价比切形态大，所以要求多稳 0.1s。
  // 触发后 1.3s 内不再接受新动作，避免手一落下就连跳好几个形态。
  const inViewer = vf.open;
  const needHold = inViewer ? (major === 'thumb' ? 380 : 260) : (major === 'ok' ? 500 : 400);
  const cooldown = inViewer ? 700 : 1300;
  const warmed = now - gSeenSince > 420;

  if (gArmed && GESTURE_ACTION[major] && gestureReady(major) &&
      best >= 6 && g === major &&
      now - gMajorSince > needHold && now - lastFire > cooldown && warmed) {
    gArmed = false;
    gFired = major;
    lastFire = now;
    toast((inViewer && GESTURE_LABEL_IN[major]) || GESTURE_LABEL[major] || '', 1100);
    GESTURE_ACTION[major]();          // 放在 toast 之后，内部提示（如「还没有照片」）才不会被盖掉
  }

  // 食指转树：中间留 12% 死区，不然手一抖画面就跟着乱晃（相框里不转）
  if (g === 'point' && !inViewer) {
    const rx = 0.5 - lm[9].x;
    gestureRot = Math.abs(rx) < 0.06 ? 0 : Math.sign(rx) * (Math.abs(rx) - 0.06) * 1.5;
  } else {
    gestureRot = null;
  }

  const label = (inViewer && GESTURE_LABEL_IN[major]) || GESTURE_LABEL[major] || major;
  if (major === 'none' || best < 4) {
    dom.camState.textContent = '手有点模糊 · 再靠近一点';
  } else if (!gestureReady(major)) {
    dom.camState.textContent = inViewer
      ? '相框里：👌 下一张 / 👍 关闭 · ← → 也可翻页'
      : `${label} · 相框里才用`;
  } else if (best < 6) {
    dom.camState.textContent = `${label}  ·  稳住`;
  } else {
    dom.camState.textContent = `${label}  ·  ${info.n} 指`;
  }
}

// 点右下小窗 = 暂停 / 恢复手势（切换背景音乐同理，放在 camBox 上单独处理）
dom.camBox.addEventListener('click', () => {
  gPaused = !gPaused;
  dom.camBox.classList.toggle('paused', gPaused);
  gHist.length = 0;
  gArmed = false;
  gFired = '';
  gPausedPainted = false;
  if (!gPaused) {
    gSeenSince = 0;
    dom.camState.textContent = '手势已恢复 · 举起手试试';
    toast('手势已恢复', 1200);
  }
});

/* ---------------------------- 渲染循环 ---------------------------- */
const clock = new THREE.Clock();
let fpsAcc = 0, fpsCount = 0, fpsTimer = 0;
let elapsed = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;
  state.time = elapsed;

  // 形态过渡
  if (morphT < 1) {
    morphT = Math.min(1, morphT + dt / 1.25);
    state.morph = morphT < 0.5
      ? 4 * morphT * morphT * morphT
      : 1 - Math.pow(-2 * morphT + 2, 3) / 2;
  } else {
    state.morph = 1;
  }

  const isTree = state.mode === 'tree';
  const treeK = isTree ? Math.min(1, state.morph * 1.4) : 0;
  // 灯串 / 灯珠 / 挂饰 / 雪地：只在树形态出现
  const garFade = isTree ? THREE.MathUtils.lerp(garMat.uniforms.uFade.value, state.garland * 0.95, dt * 3) : 0;
  garMat.uniforms.uFade.value = garFade;
  lightMat.uniforms.uFade.value = isTree ? state.garland * 0.95 : 0;
  groundMat.uniforms.uFade.value = treeK;

  const goldWant = (isTree || state.mode === 'wreath') ? 0 : 1;
  state.goldK = (state.goldK || 0) + (goldWant - (state.goldK || 0)) * Math.min(1, dt * 3.2);
  [dustMat, garMat, snowMat, lightMat, groundMat].forEach(m => {
    m.uniforms.uTime.value = elapsed;
    m.uniforms.uMorph.value = state.morph;
    m.uniforms.uGold.value = state.goldK;
  });
  const isWreath = state.mode === 'wreath';
  const isHeart = state.mode === 'heart';
  dustMat.uniforms.uSize.value = state.size * (0.9 + state.glow * 0.35)
    * (isTree ? 1 : isWreath ? 0.7 : isHeart ? 0.5 : 0.66);
  const alphaWant = isWreath ? 0.5 * Math.max(0, 1 - (state.wreathK || 0) * 1.15)
    : isHeart ? 0.30 : isTree ? 0.32 : 0.08;   // 散落/绽放细星点只当稀疏背景，主角交给柔光金星
  dustMat.uniforms.uAlpha.value += (alphaWant - dustMat.uniforms.uAlpha.value) * Math.min(1, dt * 3.2);
  const freshWant = isWreath ? 0.8 : 0;
  dustMat.uniforms.uFresh.value += (freshWant - dustMat.uniforms.uFresh.value) * Math.min(1, dt * 3.2);
  // 爱心形态把点收紧（uHard 大 = 边缘更硬）：软圆点糊在一起就成了沙，硬一点才像一颗颗星
  const hardWant = isWreath ? 0.6 : isHeart ? 0.55 : 0;
  dustMat.uniforms.uHard.value += (hardWant - dustMat.uniforms.uHard.value) * Math.min(1, dt * 3.2);
  garMat.uniforms.uSize.value = state.size * (0.9 + state.glow * 0.4);
  lightMat.uniforms.uSize.value = state.size * (0.85 + state.glow * 0.4);
  groundMat.uniforms.uSize.value = state.size;
  dustMat.uniforms.uFade.value = Math.min(1, 0.55 + state.glow * 0.6) * (state.mode === 'bloom' ? 0.5 : 1);

  // 手带动星光：整棵树轻微绕根倾斜，树顶星星、照片球、灯串、雪地一起动，
  // 不会出现「树身弯了但星星还在原地」的脱节。
  // 幅度压到 0.10 弧度（约 6°）——再大就不像「被手推了一下」，像在摇晃。
  swayX += (swayTX - swayX) * Math.min(1, dt * 2.6);
  world.rotation.z = -swayX * 0.10;

  // 旋转
  if (gestureRot !== null) {
    state.userRot += (gestureRot - state.userRot) * 0.06;
  }
  // 立体物件：小幅转动 + 轻微俯仰，露出前后厚度；正面仍大致对着镜头，不晃。
  // 按 B 键时直接翻到 180°（wreathBackView），摆动照旧叠在上面。
  const targetRot = isWreath
    ? (wreathBackView ? Math.PI : 0) + Math.sin(elapsed * 0.26) * 0.17 + state.userRot * 0.45
    : isHeart
      ? Math.sin(elapsed * 0.34) * 0.20 + state.userRot * 0.4
      : state.userRot + Math.sin(elapsed * 0.16) * 0.045 + elapsed * 0.035 * state.spin;
  if (ROT_FIXED !== null) world.rotation.y = ROT_FIXED;
  else world.rotation.y += (targetRot - world.rotation.y) * 0.06;
  // 鼠标视差：幅度很小，只是让画面有点「立体」，不能大到像在漂。
  // 花环/爱心额外加缓慢俯仰，转动时能看到背后那两层的厚度。
  const tiltWant = -state.pointer.y * 0.03
    + (isWreath ? Math.sin(elapsed * 0.31) * 0.055 : 0)
    + (isHeart ? Math.sin(elapsed * 0.37) * 0.075 : 0);
  world.rotation.x += (tiltWant - world.rotation.x) * 0.04;
  world.position.x += ((-state.pointer.x * 0.22) - world.position.x) * 0.04;

  // 双手拉开 → 镜头推近，整片星光被放大。
  // 拉开跟得紧（像橡皮筋被拽住），收回慢一些（松手是「慢慢缩回」而不是弹回来）
  zoomK += (zoomKT - zoomK) * Math.min(1, dt * (zoomKT > zoomK ? 6.5 : 1.8));
  // 爱心形态整体推近一点：原片里那颗心是撑满画面的，这里也别缩成一小团
  const heartZWant = state.mode === 'heart' ? 1 : 0;
  state.heartZ = (state.heartZ || 0) + (heartZWant - (state.heartZ || 0)) * Math.min(1, dt * 2.5);
  // 竖屏时水平视野只有宽屏的 1/3，固定机位会把心形的左右两瓣切掉。
  // 按「心形宽度 ÷ 当前水平视野」反推机位，宽屏不动，窄屏自动退远。
  const asp = Math.max(0.35, window.innerWidth / Math.max(1, window.innerHeight));
  const fit = Math.min(2.1, Math.max(1, 7.6 / (asp * 2 * Math.tan(camera.fov * Math.PI / 360) * (state.camZ || 36.5))));
  // 爱心整体推近：原片那颗心撑满大半屏幕，之前宽屏只占约 1/4 宽。
  // 竖屏由 fit 把机位退远到不裁切，所以这里的推近量按宽高比给——
  // 宽屏推到 0.46，竖屏只推 0.30，免得两瓣顶到左上角的文案。
  // 爱心推近量：宽屏 0.34（用户连续反馈过大，从 0.58→0.48→0.34 逐档收），
  // 竖屏 0.26，避免左瓣压住「放入我的照片」按钮。
  const heartPush = 0.34 - 0.14 * Math.min(1, Math.max(0, (1.0 - asp) / 0.5));
  const fitZ = (state.camZ || 36.5) * (1 + (fit - 1) * state.heartZ) * (1 - heartPush * state.heartZ);
  // 爱心形态的双手放大收敛一些：心形本来就撑得比较大，再按 0.40 推近
  // 会把心尖和光环顶出画面。树/散落保持原来的放大幅度。
  const zoomAmt = 0.40 - 0.32 * state.heartZ;
  camera.position.z = fitZ * (1 - zoomAmt * zoomK);
  // 视点抬高会让画面内容往下掉。树形态推近时要抬，否则树顶顶出画面；
  // 但爱心形态的心本来就靠上，再抬就会把心尖和地面光环压到画面外。
  const lookY = 6.25 + state.pointer.y * 0.4 + 1.5 * zoomK * (1 - state.heartZ) - 0.15 * state.heartZ;
  camera.lookAt(0, lookY, 0);

  // 星芒脉动
  const pulse = 1 + Math.sin(elapsed * 1.7) * 0.05;
  const starWant = isTree ? 1 : 0;
  topStar.material.opacity += (starWant - topStar.material.opacity) * 0.06;
  starGlow.material.opacity += (starWant * 0.1 - starGlow.material.opacity) * 0.08;
  starFlare.material.opacity += (starWant * 0.1 - starFlare.material.opacity) * 0.08;
  topStar.visible = state.showStar && isTree && (state.nebK || 0) < 0.2;
  starFlare.visible = starGlow.visible = topStar.visible;
  topStar.scale.set(3.7 * pulse, 3.7 * pulse, 1);
  starGlow.scale.setScalar(5.4 * pulse);
  starFlare.scale.set(5.6 * pulse, 5.6 * pulse, 1);
  topStar.position.y = TREE_H + 0.38 + Math.sin(elapsed * 1.2) * 0.05;
  starGlow.position.y = topStar.position.y;
  starFlare.position.y = topStar.position.y;

  // 挂饰：随树形淡入淡出 + 轻微呼吸
  ornamentGroup.visible = treeK > 0.02;
  if (ornamentGroup.visible) {
    ornaments.forEach(sp => {
      const u = sp.userData;
      const tw = 0.9 + 0.1 * Math.sin(elapsed * 1.4 + u.phase);
      sp.material.opacity = u.op * treeK * tw;
      sp.scale.setScalar(u.base * (0.97 + 0.03 * Math.sin(elapsed * 1.1 + u.phase)));
    });
  }

  // 绽放星芒
  const burstWant = state.mode === 'bloom' ? 1 : 0;
  state.burstK = (state.burstK || 0) + (burstWant - (state.burstK || 0)) * Math.min(1, dt * 4);
  burstGroup.visible = state.burstK > 0.01;
  if (burstGroup.visible) {
    bursts.forEach(sp => {
      const u = sp.userData;
      const breathe = 0.92 + 0.08 * Math.sin(elapsed * 1.3 + u.phase);
      sp.material.opacity = u.op * state.burstK;
      sp.scale.setScalar(u.base * breathe * (0.85 + 0.15 * state.burstK));
    });
  }

  // 深蓝星云底：只在星光散开的形态显示（树 / 花环是暖黑底）
  const nebWant = (isTree || isWreath || isHeart) ? 0 : 1;   // 爱心形态照原片用纯黑底
  state.nebK = (state.nebK || 0) + (nebWant - (state.nebK || 0)) * Math.min(1, dt * 3);
  if (window.__neb) window.__neb.material.opacity = state.nebK * 0.42;   // 原片是深蓝近黑，不是一层浓雾

  // 散落 / 绽放：柔光金星 + 彩色十字星，原片这两态的主角
  const skyWant = (state.mode === 'scatter' || state.mode === 'bloom') ? 1 : 0;
  state.skyK = (state.skyK || 0) + (skyWant - (state.skyK || 0)) * Math.min(1, dt * 3);
  const skyOn = state.skyK > 0.01 && !HIDE.has('star') && !HIDE.has('bokeh');
  skyBokehSmall.visible = skyBokehMid.visible = skyBokehBig.visible = skyCross.visible = skyOn;
  if (skyOn) {
    const boost = state.mode === 'bloom' ? 1.5 : 1;
    skyBokehSmall.material.opacity = 0.45 * state.skyK * boost;
    skyBokehMid.material.opacity   = 0.48 * state.skyK * boost;
    skyBokehBig.material.opacity   = 0.32 * state.skyK * boost;
    skyCross.material.opacity      = 1.0 * state.skyK * boost;
  }

  // 星星闪动
  const bloomBoost = state.mode === 'bloom' ? 1.9 : 1;
  // 爱心形态：这些大颗四角星芒挪到心形轮廓上，边上就有原片那种一簇簇的亮星
  const heartSpark = isHeart ? Math.min(1, Math.max(0, (state.morph - 0.45) / 0.5)) : 0;
  const glowWant = isHeart ? 0.03 : 0;
  heartGlow.material.opacity += (glowWant - heartGlow.material.opacity) * Math.min(1, dt * 2.4);
  heartGlow.visible = heartGlow.material.opacity > 0.004;

  // 调试：?hide=star,photo,spark,glow 逐层关掉，排查画面里的异常块
  if (HIDE.size) {
    if (HIDE.has('glow')) heartGlow.visible = false;
    if (HIDE.has('photo')) state.photos.forEach(p => (p.visible = false));
    if (HIDE.has('spark')) sparks.forEach(p => (p.visible = false));
    if (HIDE.has('dust')) dustPoints.visible = false;
  }

  // 星芒层 / 心尖星流 / 地面光环：跟着心形一起淡入淡出
  const hk = heartSpark;
  const hOn = hk > 0.01;
  const showStar = hOn && !HIDE.has('star');
  heartStarsFine.visible = heartStarsMid.visible = heartStarsBig.visible = showStar;
  heartStream.pts.visible = showStar;
  heartFall.visible = hOn && !HIDE.has('star');
  groundRing.visible = hOn && !HIDE.has('ring');
  if (hOn) {
    heartStarsFine.material.opacity = hk;
    heartStarsMid.material.opacity = 0.92 * hk;
    heartStarsBig.material.opacity = 0.88 * hk;
    heartStream.pts.material.opacity = 0.95 * hk;
    heartFall.material.opacity = 0.85 * hk;
    groundRing.material.opacity = 0.22 * hk;
    // 星流顺着心尖往下淌，落到地面再从心尖重新开始
    const fp = heartFall.geometry.attributes.position.array;
    for (let i = 0; i < fp.length; i += 3) {
      fp[i + 1] -= dt * (0.42 + ((i / 3) % 6) * 0.06);
      if (fp[i + 1] < 0.10) fp[i + 1] += 2.90;
    }
    heartFall.geometry.attributes.position.needsUpdate = true;
    // 心形内部的中轴星流也一路往下收拢，接上心尖的星流
    heartStream.step(dt);
  }
  sparks.forEach((sp, i) => {
    const u = sp.userData;
    const tw = 0.55 + 0.45 * Math.sin(elapsed * 2.1 + u.phase);
    let tx = u.ox, ty = u.baseY + Math.sin(elapsed * 0.5 + u.phase) * 0.5, tz = u.oz;
    if (heartSpark > 0) {
      const p = heartPointAt(i / sparks.length + u.phase * 0.0021);
      const k = 0.86 + (i % 4) * 0.035;          // 稍微收进轮廓里，别被边上的照片挡住
      tx += (p[0] * HEART_K * k - tx) * heartSpark;
      ty += (HEART_Y + (p[1] - HEART_CY) * HEART_K * k - ty) * heartSpark;
      tz += (1.7 + (i % 3) * 0.4 - tz) * heartSpark;
    }
    sp.position.set(tx, ty, tz);
    sp.material.opacity = (0.12 + tw * 0.4) * bloomBoost * (1 + heartSpark * 0.85);
    const s = u.base * (0.85 + tw * 0.35) * (state.mode === 'bloom' ? 1.5 : 1) * (1 + heartSpark * 0.35);
    sp.scale.set(s, s, 1);
  });

  // 树底暖光：只在树形态
  baseGlow.material.opacity = 0.04 * treeK;
  midGlow.material.opacity = 0.03 * treeK;

  // 花环：粒子先飞成一圈，3D 几何花环随后接管
  const wreathWant = (isWreath && state.morph > 0.62) ? 1 : 0;
  if (INSTANT && wreathWant) state.wreathK = 1;      // 截图时不要停在淡入中途
  state.wreathK = (state.wreathK || 0) + (wreathWant - (state.wreathK || 0)) * Math.min(1, dt * 3.0);
  if (state.wreathK > 0.02 && !wreathBuilt) ensureWreathTexture();
  wreathGroup.visible = state.wreathK > 0.015;
  // 几何体接管后就不再画粒子，否则会在松枝上留下暗点
  dustPoints.visible = !(isWreath && state.wreathK > 0.86);
  if (wreathGroup.visible) {
    const top = Math.min(1, state.wreathK * 1.08);
    const bob = Math.sin(elapsed * 0.42) * 0.055;
    // 整体尺寸。1.02 → 0.86 → 0.75 → 0.80 → 0.90（用户仍觉得小，继续放大）
    const sc = WREATH_SCALE + 0.02 * Math.min(1, state.wreathK);
    wreathGroup.position.y = WREATH_Y + bob;  // 子物体以环心为原点，group 抬到 WREATH_Y
    wreathGroup.scale.set(sc, sc, sc);
    // 所有材质统一淡入；暖灯单独给更高亮度（吃 bloom）
    for (let i = 0; i < wreathParts.length; i++) {
      const m = wreathParts[i];
      m.opacity = top * (m.blending === THREE.AdditiveBlending ? 0.9 : 1.0);
    }
  }

  // 照片位置
  const photoMode = state.mode === 'tree' ? 'tree' : state.mode === 'wreath' ? 'wreath' : 'scatter';
  const heartMode = state.mode === 'heart';
  const pTotal = Math.max(1, state.photos.length);
  state.photos.forEach((sp, i) => {
    const u = sp.userData;
    if (heartMode) {
      // 照片就落在心形轮廓上（原片就是这么排的），心形的边由它们勾出来
      const [hx, hy] = heartPointAt(i / pTotal);
      // 之前按 1.03 排在轮廓外侧，加上球本身半径，左下 / 右下会明显鼓出去
      const pk = 0.94;
      // 同样前后交替：侧看是一圈有厚度的轮廓，而不是一条竖线
      // 幅度收小 + 整体前移，避免透视投影把球推出心形轮廓
      const hz = 0.34 + (i % 2 ? 1 : -1) * (0.44 + (i % 3) * 0.09);
      tmpVec.set(
        hx * HEART_K * pk,
        HEART_Y + (hy - HEART_CY) * HEART_K * pk,
        hz
      );
      tmpVec.y += Math.sin(elapsed * 0.5 + u.slot.phase) * 0.16;
    } else {
      tmpVec.copy(u.slot[photoMode]);
      if (photoMode === 'wreath') {
        // 花环整体缩放，球的位置和球径按同比例收（0.90/1.19），保持贴合环带
        const wk = 0.76;
        tmpVec.x *= wk;
        tmpVec.y = WREATH_Y + (tmpVec.y - WREATH_Y) * wk;
        tmpVec.z *= wk;
      }
      if (photoMode === 'tree') {
        tmpVec.y += Math.sin(elapsed * 0.9 + u.slot.phase) * 0.14;
      } else {
        tmpVec.y += Math.sin(elapsed * 0.55 + u.slot.phase) * 0.6;
        tmpVec.x += Math.cos(elapsed * 0.4 + u.slot.phase) * 0.5;
      }
    }
    if (INSTANT) sp.position.copy(tmpVec);
    else sp.position.lerp(tmpVec, 0.055);
    const target = photoMode === 'tree' ? u.base
      : heartMode ? u.base * 0.92
      : photoMode === 'wreath' ? u.slot.scaleW * 0.76
      : u.base * 1.35;
    const cur = sp.scale.x;
    sp.scale.setScalar(cur + (target - cur) * 0.06);
  });

  // 雪花下落
  if (state.showSnow) {
    const pos = snowGeo.getAttribute('position');
    snowState.forEach((s, i) => {
      let y = pos.array[i * 3 + 1] - s.speed * dt;
      if (y < -2) y = 24;
      pos.array[i * 3 + 1] = y;
      pos.array[i * 3] += Math.sin(elapsed * 0.3 + s.sway) * dt * 0.25;
    });
    pos.needsUpdate = true;
    snowGeo.getAttribute('aFrom').array.set(pos.array);
    snowGeo.getAttribute('aFrom').needsUpdate = true;
  }

  composer.render();

  // HUD
  fpsAcc += dt; fpsCount++;
  fpsTimer += dt;
  if (fpsTimer > 0.6) {
    const fps = Math.round(fpsCount / fpsAcc);
    dom.hudFps.textContent = fps;
    dom.hudGpu.textContent = Math.min(99, Math.round(28 + (60 - Math.min(60, fps)) * 1.1)) + '%';
    dom.hudLat.textContent = detectLatency ? detectLatency.toFixed(0) + 'ms' : '--';
    fpsAcc = 0; fpsCount = 0; fpsTimer = 0;
  }
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  const pr = Math.min(window.devicePixelRatio || 1, 1.6);
  renderer.setPixelRatio(pr);
  composer.setPixelRatio(pr);
  composer.setSize(window.innerWidth, window.innerHeight);
  [dustMat, garMat, snowMat, lightMat, groundMat].forEach(m => m.uniforms.uPR.value = pr);
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', onResize);
// 首帧布局可能还没稳定（尤其是整页快照/内嵌预览），补两次校准，
// 否则渲染缓冲和窗口比例对不上，画面会被横向拉伸、心形两侧被切掉。
window.addEventListener('load', onResize);
requestAnimationFrame(() => onResize());
setTimeout(onResize, 320);

/* ---------------------------- 启动 ---------------------------- */
const INSTANT = location.search.includes('instant');   // 调试/截图用：跳过所有过渡
// 构建时间由 build.py 注入。start.bat 打开时会带 ?fresh，页面右下角弹一下版本号，
// 用来判断「我看到的是不是刚构建的这一版」——本地 file:// 页面太容易被旧窗口骗到。
const BUILD_STAMP = '__BUILD_STAMP__';
const hashMode = (location.hash || '').replace('#', '');
setMode(MODE_FN[hashMode] ? hashMode : 'tree', true);
if (INSTANT) {
  dustGeo.getAttribute('aFrom').array.set(dustGeo.getAttribute('aTo').array);
  dustGeo.getAttribute('aFrom').needsUpdate = true;
  state.morph = 1; morphT = 1;
}
animate();

// 从 start.bat 打开时会带 ?fresh：弹一下这次构建的时间和花环缩放值，
// 两样都能对上才说明不是旧窗口
if (location.search.includes('fresh')) {
  const pct = Math.round((WREATH_SCALE + 0.02) * 100);
  setTimeout(() => toast(`页面已更新 · ${BUILD_STAMP} · 花环 ${pct}%`, 3600), 1100);
}

// 花环贴图比较重，等首屏稳定后在空闲时间里预生成
const warmWreath = () => (window.requestIdleCallback
  ? requestIdleCallback(ensureWreathTexture, { timeout: 4000 })
  : setTimeout(ensureWreathTexture, 1800));
setTimeout(warmWreath, 900);

// 调试钩子（便于本地排查）
window.__wb = { openViewer, closeViewer, stepViewer, state, vf, world, scene, camera, ensureWreathTexture, classify, handInfo,
  setSway: v => { swayTX = swayX = v; },     // 调试用：直接锁住星光摆动量
  setZoom: v => { zoomKT = zoomK = Math.max(0, Math.min(1, v)); } };   // 调试用：锁住双手放大量

// 摄像头延后启动，先保证画面流畅。
// file:// 下由下面的 isFile 分支先探测能不能读模型，再决定启不启动。
if (!isFile) setTimeout(startCamera, 900);

// 能不能读到本机的手势 wasm？file:// 下浏览器默认禁止，只有 start.bat
// （带 --allow-file-access-from-files）打开、或走 http 服务时才读得到。
async function canReadLocalWasm() {
  try {
    // 用一个比较小的同目录文件探路（策略和 wasm 完全一样，但省时间）
    const r = await fetch('libs/mediapipe/tasks-vision.js', {
      headers: { Range: 'bytes=0-1023' },
      cache: 'no-store',
    });
    return !!r && (r.ok || r.status === 206);
  } catch (e) {
    return false;
  }
}

if (isFile) {
  // 双击 index.html：先秒探一次能不能读模型。
  // 读不到就立刻提示（不再傻等 4 秒），读到就直接启动摄像头。
  const notice = document.getElementById('notice');
  const go = document.getElementById('noticeGo');
  const close = document.getElementById('noticeClose');
  const GO_TEXT = '我已用 start.bat 打开';
  let trying = false;

  const blocked = () => {
    go.textContent = '浏览器仍拦着 · 请关掉本页，用 start.bat 打开';
    setTimeout(() => { go.textContent = GO_TEXT; }, 3600);
    notice.classList.add('on');
  };

  canReadLocalWasm().then(ok => {
    // 读得到就只管启动；读不到（没带放行标志）才提示。
    // 读得到但摄像头没授权时，小窗自己会写「等待授权」，不需要这儿再弹层。
    if (!ok) { setTimeout(() => notice.classList.add('on'), 400); return; }
    startCamera();
  });

  go.addEventListener('click', async () => {
    if (trying) return;
    trying = true;
    go.textContent = '正在重新检测…';
    const ok = await canReadLocalWasm();
    trying = false;
    if (!ok) { blocked(); return; }
    notice.classList.remove('on');
    go.textContent = '手势已就绪';
    startCamera();
    setTimeout(() => { go.textContent = GO_TEXT; }, 2400);
  });
  close.addEventListener('click', () => notice.classList.remove('on'));
}
