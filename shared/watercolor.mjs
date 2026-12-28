// 旅する水彩画（水彩の旅）の共通定義: 8つの空気感テーマ、30枚の旅先カタログ、声のキーワード選択、描画範囲計算。
// ブラウザと Node の両方でそのまま使う（外部依存なし）。

export const WATERCOLOR_THEMES = {
  sakura: {
    id: 'sakura',
    label: '桜吹雪',
    effect: 'sakura',
    scene: { form: 'bloom', colors: ['#ff9ec4', '#ffd8e8', '#ffffff'], speed: 0.85, count: 420 },
    sound: { base: 220, wave: 'triangle', bright: 0.65, pulse: 0.35, scale: 'bright' },
  },
  maple: {
    id: 'maple',
    label: '舞う紅葉',
    effect: 'maple',
    scene: { form: 'flow', colors: ['#ff5a2a', '#ffb830', '#ffe3a3'], speed: 0.9, count: 460 },
    sound: { base: 165, wave: 'triangle', bright: 0.5, pulse: 0.25, scale: 'calm' },
  },
  water: {
    id: 'water',
    label: 'きらめく水面',
    effect: 'water',
    scene: { form: 'flow', colors: ['#1ec8e8', '#7cf2ff', '#e8ffff'], speed: 0.75, count: 500 },
    sound: { base: 130, wave: 'sine', bright: 0.45, pulse: 0.2, scale: 'calm' },
  },
  steam: {
    id: 'steam',
    label: '立ち昇る湯気',
    effect: 'steam',
    scene: { form: 'swarm', colors: ['#63e6ff', '#d8f8ff', '#ffffff'], speed: 0.6, count: 380 },
    sound: { base: 110, wave: 'sine', bright: 0.3, pulse: 0.12, scale: 'calm' },
  },
  light: {
    id: 'light',
    label: '差し込む光',
    effect: 'light',
    scene: { form: 'orbit', colors: ['#ffe382', '#a8f0c6', '#ffffff'], speed: 0.7, count: 420 },
    sound: { base: 196, wave: 'sine', bright: 0.55, pulse: 0.18, scale: 'bright' },
  },
  sand: {
    id: 'sand',
    label: '風に流れる砂',
    effect: 'sand',
    scene: { form: 'flow', colors: ['#f5c16c', '#ffe4a8', '#70d6ff'], speed: 1.05, count: 520 },
    sound: { base: 146, wave: 'triangle', bright: 0.4, pulse: 0.3, scale: 'calm' },
  },
  lantern: {
    id: 'lantern',
    label: 'にぎわう灯り',
    effect: 'lantern',
    scene: { form: 'swarm', colors: ['#ff5c4d', '#ffc857', '#fff0b8'], speed: 1.25, count: 540 },
    sound: { base: 174, wave: 'triangle', bright: 0.7, pulse: 0.8, scale: 'bright' },
  },
  roar: {
    id: 'roar',
    label: '響く衝撃波',
    effect: 'roar',
    scene: { form: 'swarm', colors: ['#ff7b29', '#ffd166', '#9cf0d8'], speed: 1.45, count: 580 },
    sound: { base: 92, wave: 'sawtooth', bright: 0.65, pulse: 1.4, scale: 'dark' },
  },
};

export const WATERCOLOR_CATALOG = {
  '21.jpg': {
    title: '金沢21世紀美術館',
    region: '北陸・石川',
    theme: 'light',
    keys: ['美術館', '金沢', '石川', '球体', '光', '現代アート'],
    reply: '銀の球体に、空と木漏れ日が映り込みます',
  },
  'upload-074326a4.jpg': {
    title: '名古屋城と満開の桜',
    region: '東海・愛知',
    theme: 'sakura',
    keys: ['名古屋', '名古屋城', '愛知', '桜', '城', '春', '花見'],
    reply: 'お堀の桜が、水面にふわりと舞い落ちます',
  },
  'upload-09772935.jpg': {
    title: '鳥取砂丘',
    region: '山陰・鳥取',
    theme: 'sand',
    keys: ['鳥取', '砂丘', '砂', '海', '山陰', '風'],
    reply: '風紋の上を、光の粒がさらさら渡ります',
  },
  'upload-21ae2b0d.jpg': {
    title: '秋吉台カルスト',
    region: '中国・山口',
    theme: 'sand',
    keys: ['秋吉台', 'カルスト', '草原', '山口', '岩', '秋'],
    reply: '広がる草原を、秋の風が吹き抜けていきます',
  },
  'upload-23c153ca.jpg': {
    title: 'ホッキョクグマと滝',
    region: '水辺の動物',
    theme: 'water',
    keys: ['シロクマ', 'ホッキョクグマ', '熊', 'クマ', '動物', '滝', '水'],
    reply: '滝のしぶきが、冷たい光になって弾けます',
  },
  'upload-2c558700.jpg': {
    title: '境港・妖怪スイーツ',
    region: '山陰・鳥取',
    theme: 'lantern',
    keys: ['妖怪', '境港', '目玉', 'おやじ', 'スイーツ', 'ラテ', '鳥取', 'おやつ'],
    reply: 'たのしい妖怪の灯りが、くるくる弾みます',
  },
  'upload-2c7d0e9f.jpg': {
    title: 'ラ コリーナ近江八幡',
    region: '関西・滋賀',
    theme: 'light',
    keys: ['滋賀', '近江八幡', 'ラコリーナ', '草屋根', '森', '緑'],
    reply: '草の屋根に、あたたかな陽射しがそそぎます',
  },
  'upload-2cebec0b.jpg': {
    title: '神戸南京町とポートタワー',
    region: '関西・兵庫',
    theme: 'lantern',
    keys: ['神戸', '兵庫', '南京町', '中華街', 'ポートタワー', '提灯', '港'],
    reply: '赤い提灯と港の光が、にぎやかに揺れます',
  },
  'upload-2d3a7ff6.jpg': {
    title: '蒜山高原の牧場',
    region: '中国・岡山',
    theme: 'light',
    keys: ['蒜山', '高原', '岡山', '牧場', '牛', '青空'],
    reply: '澄んだ高原の風が、光の雲をはこびます',
  },
  'upload-36b22c65.jpg': {
    title: '青空の東京タワー',
    region: '関東・東京',
    theme: 'lantern',
    keys: ['東京', '東京タワー', 'タワー', '関東', '青空', '都会'],
    reply: '空へ伸びる赤と白に、光がきらめきます',
  },
  'upload-3eca8a1a.jpg': {
    title: '白川郷の合掌造り',
    region: '北陸・岐阜',
    theme: 'maple',
    keys: ['白川郷', '合掌造り', '岐阜', '紅葉', '秋', '里山'],
    reply: '色づく山の里に、せせらぎの音が響きます',
  },
  'upload-3fe14e5a.jpg': {
    title: '東大寺の大仏と鹿',
    region: '関西・奈良',
    theme: 'light',
    keys: ['大仏', '東大寺', '奈良', '鹿', '仏', '光'],
    reply: '静かな大仏さまのもと、光の筋が降ります',
  },
  'upload-670f0a69.jpg': {
    title: '金沢駅・鼓門',
    region: '北陸・石川',
    theme: 'maple',
    keys: ['金沢駅', '鼓門', '金沢', '石川', '門', '紅葉'],
    reply: '木の鼓門のそばで、紅葉がやさしく踊ります',
  },
  'upload-8ecbbf1d.jpg': {
    title: '元乃隅神社の千本鳥居',
    region: '中国・山口',
    theme: 'water',
    keys: ['元乃隅', '鳥居', '神社', '山口', '日本海', '海', '赤'],
    reply: '並ぶ朱の鳥居と、青い海風が出会います',
  },
  'upload-8f4780c0.jpg': {
    title: '金刀比羅宮の石段',
    region: '四国・香川',
    theme: 'light',
    keys: ['金刀比羅宮', 'こんぴら', '香川', '四国', '神社', '石段', '緑'],
    reply: '木漏れ日の石段を、光の粒が昇っていきます',
  },
  'upload-90a05f7d.jpg': {
    title: '夏のブルーベリー畑',
    region: '果樹園',
    theme: 'sakura',
    keys: ['ブルーベリー', '果樹', '畑', '実', '夏', '青', '花'],
    reply: 'みずみずしい実のまわりに、花光が浮かびます',
  },
  'upload-9210cb5f.jpg': {
    title: '角島大橋と青い海',
    region: '中国・山口',
    theme: 'water',
    keys: ['角島', '角島大橋', '橋', '海', '山口', 'ハイビスカス', '夏'],
    reply: 'エメラルドの海を渡る、光の橋が開きます',
  },
  'upload-9a96174b.jpg': {
    title: '金閣寺の紅葉と池',
    region: '関西・京都',
    theme: 'maple',
    keys: ['金閣寺', '京都', '紅葉', '秋', '池', '金', '寺'],
    reply: '黄金の影が揺れる池へ、紅葉が舞い降ります',
  },
  'upload-9c9d5f7a.jpg': {
    title: '春日大社の朱色と紅葉',
    region: '関西・奈良',
    theme: 'maple',
    keys: ['春日大社', '奈良', '鹿', '紅葉', '灯籠', '神社', '秋'],
    reply: '灯籠の並木道に、朱と紅葉の光がともります',
  },
  'upload-a35e63cf.jpg': {
    title: '別府・海地獄の温泉',
    region: '九州・大分',
    theme: 'steam',
    keys: ['海地獄', '別府', '温泉', '湯気', '大分', '九州', '湯'],
    reply: 'コバルトの湯から、白い湯気が昇ります',
  },
  'upload-aed22012.jpg': {
    title: '出雲大社',
    region: '山陰・島根',
    theme: 'light',
    keys: ['出雲', '出雲大社', '島根', '山陰', '神社', 'しめ縄'],
    reply: 'おおらかな空の下、ご縁の光がめぐります',
  },
  'upload-bd1ef697.jpg': {
    title: '兼六園の雪吊りと紅葉',
    region: '北陸・石川',
    theme: 'maple',
    keys: ['兼六園', '金沢', '石川', '雪吊り', '紅葉', '庭', '池'],
    reply: '水面に映る雪吊りと紅葉が、静かに呼吸します',
  },
  'upload-bffe9ef7.jpg': {
    title: '清水寺の紅葉の舞台',
    region: '関西・京都',
    theme: 'maple',
    keys: ['清水寺', '京都', '舞台', '紅葉', '寺', '秋'],
    reply: '紅葉の海の上で、光の粒がゆっくり舞います',
  },
  'upload-c7b9c6cb.jpg': {
    title: '奈良公園の鹿と大仏殿',
    region: '関西・奈良',
    theme: 'maple',
    keys: ['奈良公園', '奈良', '鹿', '大仏殿', '紅葉', '秋'],
    reply: '鹿たちのまわりに、秋の光がやわらかく集まります',
  },
  'upload-d7277c37.jpg': {
    title: '天橋立の絶景',
    region: '関西・京都',
    theme: 'water',
    keys: ['天橋立', '京都', '海', '松', '砂州', '空'],
    reply: '空と海をつなぐ道に、さざ波の光が渡ります',
  },
  'upload-de5cdf08.jpg': {
    title: '錦帯橋と清流',
    region: '中国・山口',
    theme: 'water',
    keys: ['錦帯橋', '山口', '橋', '川', '清流', '水'],
    reply: '五つのアーチの下で、清流の波紋が広がります',
  },
  'upload-e35c52a7.jpg': {
    title: '福井駅の恐竜広場',
    region: '北陸・福井',
    theme: 'roar',
    keys: ['恐竜', '福井', '福井駅', '北陸', 'ティラノ', 'トリケラ'],
    reply: 'ズシン！恐竜の足音に合わせて光が弾けます',
  },
  'upload-eca9e585.jpg': {
    title: '大阪・道頓堀のにぎわい',
    region: '関西・大阪',
    theme: 'lantern',
    keys: ['大阪', '道頓堀', 'グリコ', '川', '街', '看板', '船'],
    reply: '川面に映る看板の光が、にぎやかに弾みます',
  },
  'upload-fce08030.jpg': {
    title: '秋芳洞の地底川',
    region: '中国・山口',
    theme: 'water',
    keys: ['秋芳洞', '鍾乳洞', '洞窟', '山口', '地底', '川', '水'],
    reply: '青い地底川に、神秘の波紋が静かに広がります',
  },
  'upload.jpg': {
    title: '祖谷のかずら橋',
    region: '四国・徳島',
    theme: 'water',
    keys: ['かずら橋', '祖谷', '徳島', '四国', '橋', '渓谷', '川'],
    reply: '深い渓谷のせせらぎと、木漏れ日が揺れます',
  },
};

export function inferThemeFromName(name) {
  const s = String(name || '').toLowerCase();
  if (/桜|さくら|sakura|cherry|花見|bloom|春/.test(s)) return 'sakura';
  if (/紅葉|もみじ|maple|autumn|秋|銀杏/.test(s)) return 'maple';
  if (/温泉|湯気|地獄|steam|onsen|spa|湯/.test(s)) return 'steam';
  if (/恐竜|dino|roar|rex/.test(s)) return 'roar';
  if (/砂丘|砂漠|sand|dune|草原/.test(s)) return 'sand';
  if (/祭|提灯|夜|街|タワー|lantern|night|city|tower/.test(s)) return 'lantern';
  if (/海|川|橋|滝|湖|池|水|water|sea|ocean|river|bridge|cave/.test(s)) return 'water';
  return null;
}

export function inferThemeFromRgb(r, g, b) {
  const R = Number(r) || 0;
  const G = Number(g) || 0;
  const B = Number(b) || 0;
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const sat = max > 0 ? (max - min) / max : 0;
  if (B > R + 20 && B >= G - 10) return sat < 0.3 ? 'steam' : 'water';
  if (R > B + 35 && G < R * 0.72) return 'maple';
  if (R > G + 20 && B > G * 0.75) return 'sakura';
  if (R > 165 && G > 140 && B < G - 25) return 'sand';
  if (R > 180 && G > 110 && B < 100) return 'lantern';
  return 'light';
}

function titleFromFilename(filename) {
  const base = String(filename || '水彩画').replace(/^.*[\\/]/, '');
  const noExt = base.replace(/\.[^.]+$/, '');
  return noExt || '水彩画';
}

export function describeWatercolorItem({ filename, url, rgbHint } = {}) {
  const base = String(filename || '').replace(/^.*[\\/]/, '');
  const known = Object.hasOwn(WATERCOLOR_CATALOG, base) ? WATERCOLOR_CATALOG[base] : null;
  if (known) {
    return {
      id: `wc:${base}`,
      file: base,
      url,
      title: known.title,
      region: known.region,
      theme: known.theme,
      keys: [...known.keys],
      reply: known.reply,
      builtin: false,
      autoTheme: false,
    };
  }
  const byName = inferThemeFromName(base);
  const theme = byName || (rgbHint ? inferThemeFromRgb(rgbHint.r, rgbHint.g, rgbHint.b) : 'light');
  const t = WATERCOLOR_THEMES[theme] || WATERCOLOR_THEMES.light;
  const title = titleFromFilename(base);
  return {
    id: `wc:${base}`,
    file: base,
    url,
    title,
    region: '水彩画',
    theme: t.id,
    keys: [title, t.label],
    reply: `${t.label}の光が、絵の中から動き出します`,
    builtin: false,
    autoTheme: !byName,
  };
}

export function pickWatercolorByKeyword(text, items = [], currentIndex = 0) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const n = items.length;
  const cur = ((Number(currentIndex) || 0) % n + n) % n;
  const t = String(text || '').trim().toLowerCase();
  if (!t) return { index: (cur + 1) % n, item: items[(cur + 1) % n], matched: false };

  const matches = [];
  for (let i = 0; i < n; i++) {
    const it = items[i];
    const themeLabel = WATERCOLOR_THEMES[it.theme]?.label || '';
    const words = [it.title, it.region, themeLabel, ...(Array.isArray(it.keys) ? it.keys : [])]
      .map((w) => String(w || '').trim().toLowerCase())
      .filter(Boolean);
    if (words.some((w) => t.includes(w))) matches.push(i);
  }
  if (matches.length > 0) {
    const nextAfter = matches.find((i) => i > cur) ?? matches[0];
    return { index: nextAfter, item: items[nextAfter], matched: true };
  }

  if (/^(次|つぎ|次へ|つぎへ|次の絵|変えて|別の|ランダム)$|次の絵|つぎの絵|変えて|別の場所|旅しよう/.test(t)) {
    const next = (cur + 1) % n;
    return { index: next, item: items[next], matched: true };
  }
  if (/^(前|まえ|前へ|まえへ|前の絵|戻って|もどって)$|前の絵|まえの絵|戻って|もどって/.test(t)) {
    const prev = (cur - 1 + n) % n;
    return { index: prev, item: items[prev], matched: true };
  }

  const fallback = (cur + 1) % n;
  return { index: fallback, item: items[fallback], matched: false };
}

export function computeWatercolorRect(imgW, imgH, viewW, viewH, margin = 0.05) {
  const iw = Math.max(1, Number(imgW) || 1);
  const ih = Math.max(1, Number(imgH) || 1);
  const vw = Math.max(100, Number(viewW) || 1280);
  const vh = Math.max(100, Number(viewH) || 720);
  const m = Math.min(0.25, Math.max(0, Number(margin) || 0));
  const maxW = vw * (1 - m * 2);
  const maxH = vh * (1 - m * 2);
  const s = Math.min(maxW / iw, maxH / ih);
  const w = Math.max(1, Math.round(iw * s));
  const h = Math.max(1, Math.round(ih * s));
  return {
    x: Math.round((vw - w) / 2),
    y: Math.round((vh - h) / 2),
    w,
    h,
  };
}

/** 第1投影面の切り出し領域（crop: [cx, cy, cw, ch]）の下部中央に収めるタイトル枠座標を計算する（ADR-0001）。 */
export function computeTitlePillRect(viewW, viewH, crop = [0, 0, 1, 1], desiredW = 280, desiredH = 36) {
  const vw = Math.max(100, Number(viewW) || 1280);
  const vh = Math.max(100, Number(viewH) || 720);
  const [cx, cy, cw, ch] = Array.isArray(crop) && crop.length === 4 ? crop : [0, 0, 1, 1];
  const rx = vw * cx;
  const ry = vh * cy;
  const rw = Math.max(40, vw * cw);
  const rh = Math.max(40, vh * ch);
  const padX = Math.min(16, rw * 0.05);
  const padY = Math.min(20, rh * 0.06);
  const w = Math.min(Math.max(40, rw - padX * 2), Math.max(40, Number(desiredW) || 280));
  const h = Math.min(Math.max(22, rh - padY * 2), Math.max(22, Number(desiredH) || 36));
  const x = rx + (rw - w) / 2;
  const y = ry + rh - h - padY;
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), rx, ry, rw, rh };
}
