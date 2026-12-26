// イラスト伸縮用の 2D 軟体バネメッシュ（Matter.js）と手のつまみ判定。
// Node の単体検査とブラウザ（Three.js 描画）の両方から使う。

export function computeImageRect(imgW, imgH, W, H, scale = 0.72, centerYRatio = 0.48) {
  const iw = Math.max(1, Number(imgW) || 1);
  const ih = Math.max(1, Number(imgH) || 1);
  const maxW = Math.max(40, (Number(W) || 800) * scale);
  const maxH = Math.max(40, (Number(H) || 600) * scale);
  const fit = Math.min(maxW / iw, maxH / ih);
  const w = iw * fit;
  const h = ih * fit;
  return {
    x: (Number(W) || 800) / 2 - w / 2,
    y: (Number(H) || 600) * centerYRatio - h / 2,
    w,
    h,
  };
}

/** MediaPipe の手21点から、つまみ（親指＋人差し指）またはグーを判定する。 */
export function detectHandGrab(lm, mapPoint) {
  const P = (j) => ({ x: lm[j][0], y: lm[j][1] });
  const w = P(0), mm = P(9), thumb = P(4), idx = P(8);
  const palm = Math.hypot(w.x - mm.x, w.y - mm.y) + 1e-3;
  const pinch = Math.hypot(thumb.x - idx.x, thumb.y - idx.y) < palm * 0.58;
  const fist = [8, 12, 16, 20].filter((j) => Math.hypot(lm[j][0] - w.x, lm[j][1] - w.y) < palm * 1.25).length >= 3;
  const nx = pinch ? (thumb.x + idx.x) / 2 : idx.x;
  const ny = pinch ? (thumb.y + idx.y) / 2 : idx.y;
  const pos = mapPoint(nx, ny);
  return { x: pos.x, y: pos.y, pinch, fist, grab: pinch || fist };
}

function clampToRest(x, y, restX, restY, maxStretch) {
  const dx = x - restX;
  const dy = y - restY;
  const cx = Math.max(-maxStretch, Math.min(maxStretch, Number.isFinite(dx) ? dx : 0));
  const cy = Math.max(-maxStretch, Math.min(maxStretch, Number.isFinite(dy) ? dy : 0));
  return [restX + cx, restY + cy];
}

export function createStretchMesh({
  Matter,
  cols = 13,
  rows = 13,
  rect = { x: 200, y: 100, w: 400, h: 400 },
  mode = 'rubber',
} = {}) {
  const { Engine, Bodies, Constraint, Composite, Body } = Matter;
  const engine = Engine.create({ gravity: { x: 0, y: 0 } });
  let curRect = { ...rect };
  let curMode = mode === 'clay' ? 'clay' : 'rubber';

  const nodes = [];
  const springs = [];
  const anchors = [];
  const grabs = new Map(); // id -> { x, y, items: [{ node, offsetX, offsetY, weight }] }
  const prevOpen = new Map(); // id -> { x, y }

  const idxOf = (c, r) => r * cols + c;
  const restAt = (c, r) => [
    curRect.x + (cols > 1 ? (curRect.w * c) / (cols - 1) : curRect.w / 2),
    curRect.y + (rows > 1 ? (curRect.h * r) / (rows - 1) : curRect.h / 2),
  ];

  // 格子状の軟体ノード
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const [rx, ry] = restAt(c, r);
      const isCorner = (c === 0 || c === cols - 1) && (r === 0 || r === rows - 1);
      const body = Bodies.circle(rx, ry, 4, {
        frictionAir: 0.14,
        inertia: Infinity,
        collisionFilter: { group: -1, mask: 0 },
      });
      nodes.push({ body, c, r, restX: rx, restY: ry, isCorner });
      const anchor = Constraint.create({
        pointA: { x: rx, y: ry },
        bodyB: body,
        length: 0,
        stiffness: isCorner ? 0.08 : 0.045,
        damping: 0.18,
      });
      anchors.push(anchor);
    }
  }

  function addSpring(aIdx, bIdx, kind) {
    const a = nodes[aIdx], b = nodes[bIdx];
    const baseLen = Math.hypot(a.restX - b.restX, a.restY - b.restY);
    const constraint = Constraint.create({
      bodyA: a.body,
      bodyB: b.body,
      length: baseLen,
      stiffness: kind === 'struct' ? 0.24 : 0.11,
      damping: kind === 'struct' ? 0.16 : 0.12,
    });
    springs.push({ constraint, aIdx, bIdx, kind, baseLen });
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (c + 1 < cols) addSpring(idxOf(c, r), idxOf(c + 1, r), 'struct');
      if (r + 1 < rows) addSpring(idxOf(c, r), idxOf(c, r + 1), 'struct');
      if (c + 1 < cols && r + 1 < rows) {
        addSpring(idxOf(c, r), idxOf(c + 1, r + 1), 'shear');
        addSpring(idxOf(c + 1, r), idxOf(c, r + 1), 'shear');
      }
    }
  }

  Composite.add(engine.world, [
    ...nodes.map((n) => n.body),
    ...anchors,
    ...springs.map((s) => s.constraint),
  ]);

  function applyModeParams() {
    const clay = curMode === 'clay';
    for (let i = 0; i < nodes.length; i++) {
      nodes[i].body.frictionAir = clay ? 0.42 : 0.14;
      anchors[i].stiffness = clay ? (nodes[i].isCorner ? 0.015 : 0) : (nodes[i].isCorner ? 0.08 : 0.045);
      anchors[i].damping = clay ? 0.35 : 0.18;
    }
    for (const s of springs) {
      s.constraint.stiffness = clay
        ? (s.kind === 'struct' ? 0.07 : 0.03)
        : (s.kind === 'struct' ? 0.24 : 0.11);
      s.constraint.damping = clay ? 0.35 : (s.kind === 'struct' ? 0.16 : 0.12);
      if (!clay) s.constraint.length = s.baseLen;
    }
  }

  applyModeParams();

  function reset() {
    grabs.clear();
    prevOpen.clear();
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      Body.setPosition(n.body, { x: n.restX, y: n.restY });
      Body.setVelocity(n.body, { x: 0, y: 0 });
      anchors[i].pointA.x = n.restX;
      anchors[i].pointA.y = n.restY;
    }
    for (const s of springs) {
      s.constraint.length = s.baseLen;
    }
  }

  function setMode(nextMode) {
    curMode = nextMode === 'clay' ? 'clay' : 'rubber';
    applyModeParams();
  }

  function setRect(nextRect) {
    curRect = {
      x: Number(nextRect.x) || 0,
      y: Number(nextRect.y) || 0,
      w: Math.max(40, Number(nextRect.w) || 200),
      h: Math.max(40, Number(nextRect.h) || 200),
    };
    for (let i = 0; i < nodes.length; i++) {
      const [rx, ry] = restAt(nodes[i].c, nodes[i].r);
      nodes[i].restX = rx;
      nodes[i].restY = ry;
    }
    for (const s of springs) {
      const a = nodes[s.aIdx], b = nodes[s.bIdx];
      s.baseLen = Math.hypot(a.restX - b.restX, a.restY - b.restY);
    }
    reset();
  }

  function bindGrab(hx, hy) {
    const grabRadius = Math.max(30, Math.min(curRect.w, curRect.h) * 0.3);
    const items = [];
    let bestNode = nodes[0];
    let bestDist = Infinity;
    for (const n of nodes) {
      const d = Math.hypot(n.body.position.x - hx, n.body.position.y - hy);
      if (d < bestDist) {
        bestDist = d;
        bestNode = n;
      }
      if (d <= grabRadius) {
        items.push({
          node: n,
          offsetX: n.body.position.x - hx,
          offsetY: n.body.position.y - hy,
          weight: Math.pow(Math.max(0, 1 - d / grabRadius), 1.4),
        });
      }
    }
    if (!items.length) {
      const fallbackRadius = bestDist + grabRadius * 0.45;
      for (const n of nodes) {
        const d = Math.hypot(n.body.position.x - hx, n.body.position.y - hy);
        if (d <= fallbackRadius) {
          const w = n === bestNode ? 1 : Math.pow(Math.max(0, 1 - d / fallbackRadius), 1.4) * 0.85;
          items.push({
            node: n,
            offsetX: n.body.position.x - hx,
            offsetY: n.body.position.y - hy,
            weight: w,
          });
        }
      }
    }
    return { x: hx, y: hy, items };
  }

  function step(hands = [], dtMs = 16.67) {
    const maxStretch = Math.max(curRect.w, curRect.h) * 0.95;
    const seenIds = new Set();
    let activeGrabs = 0;

    for (const h of hands) {
      if (!h || h.id === undefined || !Number.isFinite(h.x) || !Number.isFinite(h.y)) continue;
      seenIds.add(h.id);
      if (h.grab) {
        prevOpen.delete(h.id);
        let g = grabs.get(h.id);
        if (!g) {
          g = bindGrab(h.x, h.y);
          grabs.set(h.id, g);
        } else {
          g.x = h.x;
          g.y = h.y;
        }
        activeGrabs++;
        for (const item of g.items) {
          const n = item.node;
          const [tx, ty] = clampToRest(h.x + item.offsetX, h.y + item.offsetY, n.restX, n.restY, maxStretch);
          const blend = 0.25 + 0.65 * item.weight;
          const nx = n.body.position.x + (tx - n.body.position.x) * blend;
          const ny = n.body.position.y + (ty - n.body.position.y) * blend;
          Body.setPosition(n.body, { x: nx, y: ny });
          Body.setVelocity(n.body, { x: (nx - n.body.position.x) * 0.2, y: (ny - n.body.position.y) * 0.2 });
        }
      } else {
        grabs.delete(h.id);
        const prev = prevOpen.get(h.id);
        if (prev) {
          const mvx = h.x - prev.x;
          const mvy = h.y - prev.y;
          const speed = Math.hypot(mvx, mvy);
          if (speed > 1.5) {
            const radius = Math.max(40, Math.min(curRect.w, curRect.h) * 0.26);
            const cap = Math.min(18, speed) / speed;
            for (const n of nodes) {
              const d = Math.hypot(n.body.position.x - h.x, n.body.position.y - h.y);
              if (d < radius) {
                const w = (1 - d / radius) * 0.00025;
                Body.applyForce(n.body, n.body.position, { x: mvx * cap * w, y: mvy * cap * w });
              }
            }
          }
        }
        prevOpen.set(h.id, { x: h.x, y: h.y });
      }
    }

    for (const id of [...grabs.keys()]) if (!seenIds.has(id)) grabs.delete(id);
    for (const id of [...prevOpen.keys()]) if (!seenIds.has(id)) prevOpen.delete(id);

    Engine.update(engine, Math.min(16.666, Math.max(4, Number(dtMs) || 16.666)));

    if (curMode === 'clay' && activeGrabs > 0) {
      // 粘土モードは引っ張った長さにバネの自然長をなじませ、離しても形を残す
      for (const s of springs) {
        const a = nodes[s.aIdx].body.position;
        const b = nodes[s.bIdx].body.position;
        const curLen = Math.hypot(a.x - b.x, a.y - b.y);
        const maxLen = Math.max(s.baseLen * 3.5, 40);
        const target = Math.min(maxLen, Math.max(s.baseLen * 0.45, curLen));
        s.constraint.length += (target - s.constraint.length) * 0.35;
      }
    }

    let maxDisplacement = 0;
    for (const n of nodes) {
      const [cx, cy] = clampToRest(n.body.position.x, n.body.position.y, n.restX, n.restY, maxStretch);
      if (cx !== n.body.position.x || cy !== n.body.position.y) {
        Body.setPosition(n.body, { x: cx, y: cy });
        Body.setVelocity(n.body, { x: 0, y: 0 });
      } else if (!Number.isFinite(n.body.velocity.x) || !Number.isFinite(n.body.velocity.y)) {
        Body.setVelocity(n.body, { x: 0, y: 0 });
      }
      const disp = Math.hypot(cx - n.restX, cy - n.restY);
      if (disp > maxDisplacement) maxDisplacement = disp;
    }

    return { activeGrabs, maxDisplacement };
  }

  function writePositions(arr, W, H) {
    const hw = W / 2, hh = H / 2;
    for (let i = 0; i < nodes.length; i++) {
      const p = nodes[i].body.position;
      const o = i * 3;
      arr[o] = p.x - hw;
      arr[o + 1] = hh - p.y;
      arr[o + 2] = 0;
    }
  }

  return {
    cols,
    rows,
    step,
    reset,
    setMode,
    setRect,
    writePositions,
    getMode: () => curMode,
    getRect: () => ({ ...curRect }),
    getPoints: () => nodes.map((n) => ({ x: n.body.position.x, y: n.body.position.y })),
    getGrabMarkers: () => [...grabs.values()].map((g) => ({ x: g.x, y: g.y })),
  };
}
