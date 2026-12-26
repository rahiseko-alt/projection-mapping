// イラストを Three.js のメッシュと Matter.js の軟体バネ物理で伸縮描画する部品。
// WebGL が使えない環境では、同じ Matter.js メッシュを Canvas 2D の三角形で描画する。
import * as THREE from '/vendor/three/three.module.js';
import { createStretchMesh, computeImageRect } from '/shared/stretch.mjs';

function drawTriangleAffine(ctx, img, sx0, sy0, sx1, sy1, sx2, sy2, dx0, dy0, dx1, dy1, dx2, dy2) {
  const denom = sx0 * (sy1 - sy2) + sx1 * (sy2 - sy0) + sx2 * (sy0 - sy1);
  if (Math.abs(denom) < 1e-6) return;
  const a = (dx0 * (sy1 - sy2) + dx1 * (sy2 - sy0) + dx2 * (sy0 - sy1)) / denom;
  const b = (dy0 * (sy1 - sy2) + dy1 * (sy2 - sy0) + dy2 * (sy0 - sy1)) / denom;
  const c = (dx0 * (sx2 - sx1) + dx1 * (sx0 - sx2) + dx2 * (sx1 - sx0)) / denom;
  const d = (dy0 * (sx2 - sx1) + dy1 * (sx0 - sx2) + dy2 * (sx1 - sx0)) / denom;
  const e = (dx0 * (sx1 * sy2 - sx2 * sy1) + dx1 * (sx2 * sy0 - sx0 * sy2) + dx2 * (sx0 * sy1 - sx1 * sy0)) / denom;
  const f = (dy0 * (sx1 * sy2 - sx2 * sy1) + dy1 * (sx2 * sy0 - sx0 * sy2) + dy2 * (sx0 * sy1 - sx1 * sy0)) / denom;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(dx0, dy0);
  ctx.lineTo(dx1, dy1);
  ctx.lineTo(dx2, dy2);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

export function createStretchView({ Matter, cols = 13, rows = 13 }) {
  let width = 1280;
  let height = 720;
  let img = null;
  let imgW = 600;
  let imgH = 600;
  let loadSeq = 0;

  const mesh = createStretchMesh({
    Matter,
    cols,
    rows,
    rect: computeImageRect(imgW, imgH, width, height),
    mode: 'rubber',
  });

  // Three.js（WebGL）を優先し、失敗したら 2D 描画へ切り替える
  let renderer = null;
  let scene = null;
  let camera = null;
  let geometry = null;
  let material = null;
  let texture = null;
  let posAttr = null;
  let posArr = null;
  let backend = '2d';

  try {
    renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'low-power',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);

    scene = new THREE.Scene();
    camera = new THREE.OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2, 0.1, 100);
    camera.position.z = 10;

    geometry = new THREE.PlaneGeometry(1, 1, cols - 1, rows - 1);
    posAttr = geometry.attributes.position;
    posArr = posAttr.array;

    material = new THREE.MeshBasicMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const plane = new THREE.Mesh(geometry, material);
    scene.add(plane);
    backend = 'webgl';
  } catch (e) {
    console.warn('Three.js WebGL を使えないため 2D 描画に切り替えます', e);
    renderer = null;
    backend = '2d';
  }

  function applyRect() {
    mesh.setRect(computeImageRect(imgW, imgH, width, height));
  }

  function resize(W, H) {
    const nw = Math.max(100, Math.round(W || 1280));
    const nh = Math.max(100, Math.round(H || 720));
    if (nw === width && nh === height) return;
    width = nw;
    height = nh;
    if (renderer && camera) {
      renderer.setSize(width, height, false);
      camera.left = -width / 2;
      camera.right = width / 2;
      camera.top = height / 2;
      camera.bottom = -height / 2;
      camera.updateProjectionMatrix();
    }
    applyRect();
  }

  function loadImage(url) {
    const seq = ++loadSeq;
    return new Promise((resolve, reject) => {
      const nextImg = new Image();
      if (/^https?:/.test(url) && !url.startsWith(location.origin)) nextImg.crossOrigin = 'anonymous';
      nextImg.onload = () => {
        if (seq !== loadSeq) { resolve(false); return; }
        img = nextImg;
        imgW = nextImg.naturalWidth || nextImg.width || 600;
        imgH = nextImg.naturalHeight || nextImg.height || 600;
        if (renderer && material) {
          const prevTex = texture;
          const nextTex = new THREE.Texture(nextImg);
          nextTex.colorSpace = THREE.SRGBColorSpace;
          nextTex.flipY = true;
          nextTex.minFilter = THREE.LinearFilter;
          nextTex.magFilter = THREE.LinearFilter;
          nextTex.needsUpdate = true;
          texture = nextTex;
          material.map = nextTex;
          material.needsUpdate = true;
          if (prevTex) prevTex.dispose();
        }
        applyRect();
        resolve(true);
      };
      nextImg.onerror = () => {
        if (seq === loadSeq) reject(new Error('画像を読み込めませんでした'));
        else resolve(false);
      };
      nextImg.src = url;
    });
  }

  function drawFallback2D(targetCtx) {
    if (!img) return;
    const pts = mesh.getPoints();
    for (let r = 0; r < rows - 1; r++) {
      const sy0 = (imgH * r) / (rows - 1);
      const sy1 = (imgH * (r + 1)) / (rows - 1);
      for (let c = 0; c < cols - 1; c++) {
        const sx0 = (imgW * c) / (cols - 1);
        const sx1 = (imgW * (c + 1)) / (cols - 1);
        const p00 = pts[r * cols + c];
        const p10 = pts[r * cols + c + 1];
        const p01 = pts[(r + 1) * cols + c];
        const p11 = pts[(r + 1) * cols + c + 1];
        drawTriangleAffine(targetCtx, img, sx0, sy0, sx1, sy0, sx1, sy1, p00.x, p00.y, p10.x, p10.y, p11.x, p11.y);
        drawTriangleAffine(targetCtx, img, sx0, sy0, sx1, sy1, sx0, sy1, p00.x, p00.y, p11.x, p11.y, p01.x, p01.y);
      }
    }
  }

  function updateAndDraw(targetCtx, W, H, hands, dtMs) {
    if (W !== width || H !== height) resize(W, H);
    const res = mesh.step(hands, dtMs);
    if (img) {
      if (renderer && scene && camera && posAttr && posArr) {
        mesh.writePositions(posArr, width, height);
        posAttr.needsUpdate = true;
        renderer.render(scene, camera);
        targetCtx.drawImage(renderer.domElement, 0, 0, width, height);
      } else {
        drawFallback2D(targetCtx);
      }
    }
    const markers = mesh.getGrabMarkers();
    if (markers.length) {
      targetCtx.save();
      for (const m of markers) {
        targetCtx.strokeStyle = 'rgba(127, 227, 208, 0.85)';
        targetCtx.lineWidth = 3;
        targetCtx.beginPath();
        targetCtx.arc(m.x, m.y, 20, 0, 6.283);
        targetCtx.stroke();
        targetCtx.fillStyle = 'rgba(255, 255, 255, 0.9)';
        targetCtx.beginPath();
        targetCtx.arc(m.x, m.y, 5, 0, 6.283);
        targetCtx.fill();
      }
      targetCtx.restore();
    }
    return res;
  }

  return {
    backend,
    loadImage,
    resize,
    updateAndDraw,
    setMode: (mode) => mesh.setMode(mode),
    getMode: () => mesh.getMode(),
    reset: () => mesh.reset(),
  };
}
