// 触れると絵の具が滲み出し、テーマに合わせて光・花びら・湯気・波紋が生き出す水彩画描画部品。
// すべての描画は呼び出し元の共通 master 描画領域（ctx）へ行い、複数面の立体展開とそのまま両立させる。
import { WATERCOLOR_THEMES, computeWatercolorRect, computeTitlePillRect, inferThemeFromRgb } from '/shared/watercolor.mjs';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function loadImg(url) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error('load failed'));
    im.src = url;
  });
}

// 白い水彩のにじみ枠だけを黒背景へ自然に馴染ませ、絵の中の雲・湯気・白い毛は残す
function preparePaintedCanvas(img, W, H) {
  const rect = computeWatercolorRect(img.naturalWidth || 960, img.naturalHeight || 640, W, H, 0.05);
  const c = makeCanvas(rect.w, rect.h);
  const cctx = c.getContext('2d', { willReadFrequently: true });
  cctx.drawImage(img, 0, 0, rect.w, rect.h);

  let avgR = 140;
  let avgG = 160;
  let avgB = 180;
  try {
    const dataObj = cctx.getImageData(0, 0, rect.w, rect.h);
    const d = dataObj.data;
    const edgeBandX = Math.max(12, Math.round(rect.w * 0.1));
    const edgeBandY = Math.max(12, Math.round(rect.h * 0.1));
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let cnt = 0;
    for (let y = 0; y < rect.h; y++) {
      const dy = Math.min(y, rect.h - 1 - y);
      const ey = dy < edgeBandY ? dy / edgeBandY : 1;
      for (let x = 0; x < rect.w; x++) {
        const idx = (y * rect.w + x) * 4;
        const r = d[idx];
        const g = d[idx + 1];
        const b = d[idx + 2];
        if ((x & 7) === 0 && (y & 7) === 0 && ey >= 0.99) {
          sumR += r;
          sumG += g;
          sumB += b;
          cnt += 1;
        }
        const dx = Math.min(x, rect.w - 1 - x);
        const ex = dx < edgeBandX ? dx / edgeBandX : 1;
        const edge = Math.min(ex, ey);
        if (edge < 1) {
          // 紙の白さ（高輝度かつ低彩度）を外縁ほど柔らかく透明にする
          const minC = Math.min(r, g, b);
          const maxC = Math.max(r, g, b);
          const lum = (r + g + b) / 3;
          const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
          const isPaperWhite = lum > 224 && sat < 0.16;
          const smooth = edge * edge * (3 - 2 * edge);
          const edgeAlpha = isPaperWhite ? Math.pow(smooth, 1.8) * 0.85 : 0.35 + 0.65 * smooth;
          d[idx + 3] = Math.round(d[idx + 3] * edgeAlpha);
        }
      }
    }
    if (cnt > 0) {
      avgR = sumR / cnt;
      avgG = sumG / cnt;
      avgB = sumB / cnt;
    }
    cctx.putImageData(dataObj, 0, 0);
  } catch {
    // 読み取れない環境ではそのまま描画
  }
  return { canvas: c, rect, avgRgb: { r: avgR, g: avgG, b: avgB } };
}

function makeParticle(W, H, effect, randomY = true) {
  const x = Math.random() * W;
  const y = randomY ? Math.random() * H : (effect === 'steam' || effect === 'lantern' ? H + 20 : -20);
  return {
    x,
    y,
    vx: (Math.random() - 0.5) * (effect === 'sand' ? 95 : 26),
    vy: effect === 'steam'
      ? -(24 + Math.random() * 44)
      : effect === 'lantern'
        ? -(12 + Math.random() * 24)
        : effect === 'sakura' || effect === 'maple'
          ? 24 + Math.random() * 42
          : (Math.random() - 0.5) * 18,
    size: effect === 'steam'
      ? 26 + Math.random() * 54
      : effect === 'maple'
        ? 6 + Math.random() * 9
        : effect === 'sakura'
          ? 4 + Math.random() * 6
          : effect === 'lantern'
            ? 4 + Math.random() * 7
            : 2 + Math.random() * 4,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 2.2,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.35 + Math.random() * 0.55,
  };
}

export function createWatercolorView() {
  let width = 1280;
  let height = 720;
  let revealMode = 'paint';
  let loadSeq = 0;

  let currentItem = null;
  let activeTheme = WATERCOLOR_THEMES.sakura;
  let prepared = null; // { canvas, rect }
  let prevSnapshot = null;
  let transitionStart = 0;
  const TRANSITION_MS = 900;

  // にじみ範囲は半解像度にして CPU 負荷を抑えつつ柔らかく広げる
  let maskScale = 0.5;
  let maskCanvas = makeCanvas(width * maskScale, height * maskScale);
  let maskCtx = maskCanvas.getContext('2d');
  let compCanvas = makeCanvas(width, height);
  let compCtx = compCanvas.getContext('2d');

  let blobs = [];
  let ripples = [];
  let particles = [];
  let lastHandPos = new Map();
  let lastPaintTime = 0;
  let seedDone = false;
  let timeSec = 0;

  function ensureParticles(reset = false) {
    const target = 56;
    const effect = activeTheme.effect;
    if (reset) particles = [];
    while (particles.length < target) particles.push(makeParticle(width, height, effect, true));
    particles.length = target;
  }

  function stampMaskLobe(x, y, radius, alpha = 0.38) {
    const mx = x * maskScale;
    const my = y * maskScale;
    const mr = Math.max(8, radius * maskScale);
    const grad = maskCtx.createRadialGradient(mx, my, mr * 0.12, mx, my, mr);
    grad.addColorStop(0, `rgba(255,255,255,${alpha})`);
    grad.addColorStop(0.62, `rgba(255,255,255,${alpha * 0.55})`);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    maskCtx.fillStyle = grad;
    maskCtx.beginPath();
    maskCtx.arc(mx, my, mr, 0, Math.PI * 2);
    maskCtx.fill();
  }

  function spawnBloom(x, y, baseRadius = 85, count = 4, alpha = 0.32) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = (0.1 + Math.random() * 0.48) * baseRadius;
      blobs.push({
        x: x + Math.cos(ang) * dist,
        y: y + Math.sin(ang) * dist,
        r: baseRadius * (0.28 + Math.random() * 0.2),
        maxR: baseRadius * (0.9 + Math.random() * 0.55),
        alpha,
        life: 0,
        dur: 0.55 + Math.random() * 0.45,
      });
    }
    if (blobs.length > 180) blobs.splice(0, blobs.length - 180);
  }

  function seedCenter() {
    maskCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    blobs = [];
    const cx = width * 0.5;
    const cy = height * 0.5;
    const r = Math.min(width, height) * 0.22;
    stampMaskLobe(cx, cy, r * 1.15, 0.92);
    spawnBloom(cx, cy, r * 0.95, 7, 0.34);
    seedDone = true;
  }

  function splash(x, y, strength = 1) {
    const r = Math.min(width, height) * 0.16 * Math.max(0.5, Math.min(2, strength));
    spawnBloom(x, y, r, 6, 0.42);
    ripples.push({
      x,
      y,
      r: 8,
      maxR: (activeTheme.effect === 'roar' ? 280 : 170) * strength,
      alpha: 0.85,
      color: activeTheme.scene.colors[0],
      lineW: activeTheme.effect === 'roar' ? 5 : 2.8,
    });
    if (ripples.length > 24) ripples.shift();
    for (let i = 0; i < 6; i++) {
      const p = makeParticle(width, height, activeTheme.effect, false);
      const a = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * 110;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(a) * spd;
      p.vy = Math.sin(a) * spd - (activeTheme.effect === 'steam' ? 50 : 20);
      particles.push(p);
    }
    if (particles.length > 90) particles.splice(0, particles.length - 90);
  }

  function fillAll() {
    maskCtx.fillStyle = '#fff';
    maskCtx.fillRect(0, 0, maskCanvas.width, maskCanvas.height);
    blobs = [];
    seedDone = true;
    splash(width * 0.5, height * 0.5, 1.3);
  }

  function clearReveal() {
    seedCenter();
  }

  function cancelLoad() {
    loadSeq += 1;
  }

  function clearState() {
    loadSeq += 1;
    currentItem = null;
    prepared = null;
    prevSnapshot = null;
    blobs = [];
    ripples = [];
    particles = [];
    lastHandPos.clear();
    seedDone = false;
    maskCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    compCtx.clearRect(0, 0, compCanvas.width, compCanvas.height);
  }

  function setRevealMode(mode) {
    revealMode = mode === 'full' ? 'full' : 'paint';
    if (revealMode === 'full') fillAll();
    else if (!seedDone) seedCenter();
  }

  function resize(W, H) {
    const nw = Math.max(100, Math.round(W || 1280));
    const nh = Math.max(100, Math.round(H || 720));
    if (nw === width && nh === height) return;
    width = nw;
    height = nh;
    maskCanvas = makeCanvas(width * maskScale, height * maskScale);
    maskCtx = maskCanvas.getContext('2d');
    compCanvas = makeCanvas(width, height);
    compCtx = compCanvas.getContext('2d');
    if (currentItem && currentItem._img) {
      prepared = preparePaintedCanvas(currentItem._img, width, height);
    }
    if (revealMode === 'full') fillAll();
    else seedCenter();
  }

  async function loadItem(item) {
    if (!item || !item.url) return null;
    const seq = ++loadSeq;
    const img = await loadImg(item.url);
    if (seq !== loadSeq) return null;

    if (prepared) {
      prevSnapshot = makeCanvas(width, height);
      const pctx = prevSnapshot.getContext('2d');
      pctx.drawImage(compCanvas, 0, 0);
      transitionStart = performance.now();
    }

    currentItem = { ...item, _img: img };
    prepared = preparePaintedCanvas(img, width, height);
    let themeId = item.theme;
    if (item.autoTheme) {
      themeId = inferThemeFromRgb(prepared.avgRgb.r, prepared.avgRgb.g, prepared.avgRgb.b);
    }
    activeTheme = WATERCOLOR_THEMES[themeId] || WATERCOLOR_THEMES.light;
    ensureParticles(true);
    ripples = [];
    if (revealMode === 'full') {
      maskCtx.fillStyle = '#fff';
      maskCtx.fillRect(0, 0, maskCanvas.width, maskCanvas.height);
    } else {
      seedCenter();
    }
    return activeTheme;
  }

  function drawSunbeams(ctx, W, H, t, earBoost) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i++) {
      const sway = Math.sin(t * 0.4 + i * 1.4) * 55;
      const x0 = W * (0.16 + i * 0.22) + sway;
      const bw = 95 + i * 18;
      const g = ctx.createLinearGradient(x0, 0, x0 + 180, H);
      g.addColorStop(0, `rgba(255,244,195,${0.09 + earBoost * 0.08})`);
      g.addColorStop(0.7, 'rgba(255,244,195,0.03)');
      g.addColorStop(1, 'rgba(255,244,195,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      ctx.lineTo(x0 + bw, 0);
      ctx.lineTo(x0 + bw + 210, H);
      ctx.lineTo(x0 + 130, H);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawParticles(ctx, dt, hands, earBoost) {
    const effect = activeTheme.effect;
    const colors = activeTheme.scene.colors;
    if (effect === 'light') drawSunbeams(ctx, width, height, timeSec, earBoost);

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const sp = 1 + earBoost * 0.9;
      p.phase += dt * 1.7;
      p.rot += p.vrot * dt;

      if (effect === 'sakura' || effect === 'maple') {
        p.x += (p.vx + Math.sin(p.phase) * 34) * dt * sp;
        p.y += p.vy * dt * sp;
      } else if (effect === 'sand') {
        p.x += (75 + Math.abs(p.vx)) * dt * sp;
        p.y += Math.sin(p.phase) * 18 * dt;
      } else if (effect === 'steam') {
        p.x += Math.sin(p.phase * 0.7) * 20 * dt;
        p.y += p.vy * dt * sp;
      } else if (effect === 'lantern') {
        p.x += Math.sin(p.phase) * 18 * dt;
        p.y += p.vy * dt * sp;
      } else {
        p.x += (p.vx + Math.sin(p.phase) * 14) * dt * sp;
        p.y += (p.vy + Math.cos(p.phase * 0.8) * 12) * dt * sp;
      }

      // 手が近づいた粒はやわらかく押し広げて反応させる
      for (const h of hands) {
        const dx = p.x - h.x;
        const dy = p.y - h.y;
        const d = Math.hypot(dx, dy);
        if (d > 1 && d < 140) {
          const push = (140 - d) * 0.45 * dt;
          p.x += (dx / d) * push * 8;
          p.y += (dy / d) * push * 8;
        }
      }

      if (p.y > height + 40) { p.y = -24; p.x = Math.random() * width; }
      if (p.y < -60) { p.y = height + 36; p.x = Math.random() * width; }
      if (p.x > width + 40) p.x = -24;
      if (p.x < -40) p.x = width + 24;

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.min(0.95, p.alpha + earBoost * 0.2);
      const col = colors[i % colors.length];
      if (effect === 'sakura') {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size * 1.45, p.size * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (effect === 'maple') {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(0, -p.size);
        ctx.lineTo(p.size * 0.55, -p.size * 0.15);
        ctx.lineTo(p.size, p.size * 0.15);
        ctx.lineTo(0, p.size);
        ctx.lineTo(-p.size, p.size * 0.15);
        ctx.lineTo(-p.size * 0.55, -p.size * 0.15);
        ctx.closePath();
        ctx.fill();
      } else if (effect === 'steam') {
        const g = ctx.createRadialGradient(0, 0, 2, 0, 0, p.size);
        g.addColorStop(0, 'rgba(235,252,255,0.18)');
        g.addColorStop(1, 'rgba(235,252,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (effect === 'sand') {
        ctx.fillStyle = col;
        ctx.fillRect(-p.size * 2.4, -1, p.size * 4.8, 2);
      } else if (effect === 'lantern') {
        const g = ctx.createRadialGradient(0, 0, 1, 0, 0, p.size * 2.6);
        g.addColorStop(0, '#fff7dc');
        g.addColorStop(0.35, col);
        g.addColorStop(1, 'rgba(255,150,60,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 2.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (effect === 'water') {
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 1.4, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      rp.r += (activeTheme.effect === 'roar' ? 320 : 140) * dt;
      rp.alpha -= dt * 1.05;
      if (rp.alpha <= 0 || rp.r >= rp.maxR) {
        ripples.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.strokeStyle = rp.color;
      ctx.globalAlpha = Math.max(0, rp.alpha);
      ctx.lineWidth = rp.lineW;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function updateAndDraw(ctx, W, H, hands = [], dtMs = 16.6, { earEnergy = 0, showTitle = true, titleCrop = [0, 0, 1, 1] } = {}) {
    if (W !== width || H !== height) resize(W, H);
    const dt = Math.min(0.05, Math.max(0.004, dtMs / 1000));
    timeSec += dt;
    const earBoost = Math.min(1, Math.max(0, Number(earEnergy) || 0));

    // 手やマウスが動いたところから絵の具を滲ませる
    const now = performance.now();
    if (revealMode === 'paint' && Array.isArray(hands) && hands.length > 0 && now - lastPaintTime >= 35) {
      lastPaintTime = now;
      for (const h of hands) {
        const key = h.id || 'h';
        const prev = lastHandPos.get(key);
        const moved = !prev || Math.hypot(h.x - prev.x, h.y - prev.y) > 8;
        if (moved || h.grab) {
          spawnBloom(h.x, h.y, h.grab ? 110 : 72, h.grab ? 4 : 2, h.grab ? 0.36 : 0.24);
          if (Math.random() < 0.28) {
            ripples.push({
              x: h.x,
              y: h.y,
              r: 6,
              maxR: 95,
              alpha: 0.45,
              color: activeTheme.scene.colors[0],
              lineW: 1.8,
            });
          }
          lastHandPos.set(key, { x: h.x, y: h.y });
        }
      }
      if (lastHandPos.size > 10) lastHandPos.clear();
    }

    // 滲みの雫を広げてにじみ範囲へ焼き付ける
    for (let i = blobs.length - 1; i >= 0; i--) {
      const b = blobs[i];
      b.life += dt;
      const ratio = Math.min(1, b.life / b.dur);
      b.r += (b.maxR - b.r) * Math.min(1, dt * 5.2);
      stampMaskLobe(b.x, b.y, b.r, b.alpha * (1 - ratio * 0.55) * dt * 8);
      if (ratio >= 1) blobs.splice(i, 1);
    }

    // 合成用の描画先へ現在の水彩画を描く
    compCtx.clearRect(0, 0, width, height);
    if (prepared) {
      const { canvas, rect } = prepared;
      const breathe = 1 + Math.sin(timeSec * 0.45) * 0.008;
      const dw = rect.w * breathe;
      const dh = rect.h * breathe;
      const dx = rect.x - (dw - rect.w) / 2;
      const dy = rect.y - (dh - rect.h) / 2;

      if (revealMode === 'full') {
        compCtx.drawImage(canvas, dx, dy, dw, dh);
      } else {
        compCtx.globalCompositeOperation = 'source-over';
        compCtx.drawImage(canvas, dx, dy, dw, dh);
        compCtx.globalCompositeOperation = 'destination-in';
        compCtx.drawImage(maskCanvas, 0, 0, width, height);
        compCtx.globalCompositeOperation = 'source-over';
      }
    }

    // 切り替え中のフェードアウト
    if (prevSnapshot) {
      const elapsed = performance.now() - transitionStart;
      if (elapsed >= TRANSITION_MS) {
        prevSnapshot = null;
      } else {
        const remain = 1 - elapsed / TRANSITION_MS;
        ctx.save();
        ctx.globalAlpha = remain * 0.9;
        ctx.drawImage(prevSnapshot, 0, 0);
        ctx.restore();
      }
    }

    // 絵の下地をうっすら見せて、どこをなぞれば現れるか分かりやすくする
    if (prepared && revealMode === 'paint') {
      ctx.save();
      ctx.globalAlpha = 0.14;
      ctx.drawImage(prepared.canvas, prepared.rect.x, prepared.rect.y, prepared.rect.w, prepared.rect.h);
      ctx.restore();
    }

    ctx.drawImage(compCanvas, 0, 0);
    drawParticles(ctx, dt, Array.isArray(hands) ? hands : [], earBoost);

    // 絵の名前を第1投影面の切り出し範囲の下部中央へ収める（返事の文字オン時のみ・ADR-0001）
    if (showTitle && currentItem) {
      const label = currentItem.region
        ? `${currentItem.title}　｜　${currentItem.region}　（${activeTheme.label}）`
        : currentItem.title;
      ctx.save();
      const fontSize = titleCrop[2] < 0.6 || titleCrop[3] < 0.6 ? 13 : 18;
      ctx.font = `600 ${fontSize}px system-ui,"Yu Gothic UI","Meiryo",sans-serif`;
      const tw = ctx.measureText(label).width;
      const box = computeTitlePillRect(width, height, titleCrop, tw + 30, fontSize + 18);
      ctx.fillStyle = 'rgba(8,10,16,0.68)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(box.x, box.y, box.w, box.h, box.h / 2);
      else ctx.rect(box.x, box.y, box.w, box.h);
      ctx.fill();
      ctx.strokeStyle = activeTheme.scene.colors[0];
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, box.x + box.w / 2, box.y + box.h / 2 + 1, Math.max(20, box.w - 20));
      ctx.restore();
    }

    return { themeId: activeTheme.id, title: currentItem?.title || '' };
  }

  return {
    resize,
    loadItem,
    cancelLoad,
    clearState,
    setRevealMode,
    fillAll,
    clearReveal,
    splash,
    updateAndDraw,
    getTheme: () => activeTheme,
  };
}
