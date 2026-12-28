// 取り込み前でもすぐ「水彩の旅」を試せる内蔵サンプル4枚（明るい面とやわらかな水彩フチのSVG）。
// 実際の 30 枚は ZIP や画像をドロップして手元の media/watercolor/ へ入れる（GitHub には上がらない）。

const svgUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;

const SAKURA_CASTLE = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640">
  <defs>
    <linearGradient id="sSky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#58b9ff"/>
      <stop offset="60%" stop-color="#bfe7ff"/>
      <stop offset="100%" stop-color="#ffe7f1"/>
    </linearGradient>
    <linearGradient id="sMoat" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#6ac2f0"/>
      <stop offset="100%" stop-color="#3c8cc2"/>
    </linearGradient>
    <radialGradient id="sBlossom" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#ffe5f1"/>
      <stop offset="65%" stop-color="#ff9ec4"/>
      <stop offset="100%" stop-color="#ff79b0" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="0" y="0" width="960" height="640" fill="url(#sSky)"/>
  <ellipse cx="760" cy="120" rx="130" ry="38" fill="#ffffff" opacity="0.55"/>
  <ellipse cx="220" cy="170" rx="140" ry="34" fill="#ffffff" opacity="0.45"/>
  <rect x="0" y="455" width="960" height="185" fill="url(#sMoat)"/>
  <path d="M0 455 Q240 420 480 455 T960 455 L960 475 L0 475 Z" fill="#9fb2bd"/>
  <path d="M400 455 L440 370 L660 370 L700 455 Z" fill="#8f9fa8"/>
  <g stroke="#296e62" stroke-width="3">
    <rect x="465" y="315" width="170" height="58" fill="#fffaf3"/>
    <path d="M430 322 L550 268 L670 322 Z" fill="#46a392"/>
    <rect x="488" y="255" width="124" height="44" fill="#fffaf3"/>
    <path d="M460 262 L550 212 L640 262 Z" fill="#46a392"/>
    <rect x="512" y="198" width="76" height="36" fill="#fffaf3"/>
    <path d="M490 204 L550 154 L610 204 Z" fill="#3a8e7f"/>
  </g>
  <path d="M540 144 Q550 128 560 144" stroke="#ffcf54" stroke-width="6" fill="none" stroke-linecap="round"/>
  <circle cx="170" cy="210" r="170" fill="url(#sBlossom)"/>
  <circle cx="290" cy="150" r="135" fill="url(#sBlossom)"/>
  <circle cx="120" cy="330" r="125" fill="url(#sBlossom)"/>
  <circle cx="800" cy="220" r="150" fill="url(#sBlossom)"/>
  <g fill="#ffeaf3" opacity="0.85">
    <ellipse cx="480" cy="520" rx="18" ry="5"/>
    <ellipse cx="620" cy="555" rx="22" ry="6"/>
    <ellipse cx="330" cy="545" rx="16" ry="5"/>
    <ellipse cx="720" cy="500" rx="14" ry="4"/>
  </g>
</svg>`;

const MAPLE_TEMPLE = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640">
  <defs>
    <linearGradient id="mSky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#4e9ce6"/>
      <stop offset="65%" stop-color="#b9dcff"/>
      <stop offset="100%" stop-color="#ffebd2"/>
    </linearGradient>
    <linearGradient id="mPond" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#538bb0"/>
      <stop offset="100%" stop-color="#224c66"/>
    </linearGradient>
    <radialGradient id="mLeafR" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#ff783d"/>
      <stop offset="65%" stop-color="#e33e22"/>
      <stop offset="100%" stop-color="#b02212" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="mLeafY" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#ffdf6e"/>
      <stop offset="65%" stop-color="#ffa929"/>
      <stop offset="100%" stop-color="#ff8c1a" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="0" y="0" width="960" height="640" fill="url(#mSky)"/>
  <path d="M0 360 Q220 260 480 320 T960 290 L960 470 L0 470 Z" fill="#6f9c88"/>
  <rect x="0" y="450" width="960" height="190" fill="url(#mPond)"/>
  <rect x="360" y="340" width="240" height="80" fill="#704026"/>
  <rect x="385" y="295" width="190" height="50" fill="#d9a441"/>
  <path d="M315 305 L480 232 L645 305 Z" fill="#4f3528"/>
  <rect x="422" y="218" width="116" height="44" fill="#f0c351"/>
  <path d="M380 226 L480 162 L580 226 Z" fill="#3f2b20"/>
  <rect x="380" y="472" width="200" height="90" fill="#e6b647" opacity="0.32"/>
  <circle cx="150" cy="200" r="170" fill="url(#mLeafR)"/>
  <circle cx="280" cy="145" r="130" fill="url(#mLeafY)"/>
  <circle cx="810" cy="215" r="175" fill="url(#mLeafR)"/>
  <circle cx="710" cy="135" r="125" fill="url(#mLeafY)"/>
  <circle cx="140" cy="390" r="110" fill="url(#mLeafY)"/>
  <circle cx="840" cy="400" r="110" fill="url(#mLeafR)"/>
</svg>`;

const BLUE_BRIDGE = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640">
  <defs>
    <linearGradient id="bSky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1f8cf0"/>
      <stop offset="70%" stop-color="#87d8ff"/>
      <stop offset="100%" stop-color="#e3f8ff"/>
    </linearGradient>
    <linearGradient id="bSea" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#19c4d6"/>
      <stop offset="50%" stop-color="#1288c4"/>
      <stop offset="100%" stop-color="#0a528a"/>
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="960" height="310" fill="url(#bSky)"/>
  <ellipse cx="260" cy="120" rx="150" ry="38" fill="#ffffff" opacity="0.72"/>
  <ellipse cx="700" cy="95" rx="165" ry="42" fill="#ffffff" opacity="0.65"/>
  <rect x="0" y="300" width="960" height="340" fill="url(#bSea)"/>
  <ellipse cx="620" cy="300" rx="160" ry="26" fill="#469e74"/>
  <path d="M120 640 Q420 420 620 312 L642 316 Q490 435 280 640 Z" fill="#f7fbff" opacity="0.92"/>
  <path d="M120 640 Q420 420 620 312" stroke="#dceaf5" stroke-width="14" fill="none"/>
  <g stroke="#e3f8ff" stroke-width="4" opacity="0.55">
    <path d="M60 410 Q180 400 300 410"/>
    <path d="M560 440 Q700 426 840 440"/>
    <path d="M460 530 Q620 512 790 530"/>
    <path d="M60 570 Q150 558 240 570"/>
  </g>
</svg>`;

const ONSEN_STEAM = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640">
  <defs>
    <linearGradient id="oSky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#3e8ee0"/>
      <stop offset="100%" stop-color="#bfe7ff"/>
    </linearGradient>
    <radialGradient id="oPool" cx="50%" cy="50%" r="55%">
      <stop offset="0%" stop-color="#5ff2ff"/>
      <stop offset="60%" stop-color="#19b2e6"/>
      <stop offset="100%" stop-color="#0b6da6"/>
    </radialGradient>
    <radialGradient id="oSteam" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.88"/>
      <stop offset="100%" stop-color="#eefbff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="0" y="0" width="960" height="640" fill="url(#oSky)"/>
  <path d="M0 320 Q200 180 440 270 T960 220 L960 640 L0 640 Z" fill="#3a7d5c"/>
  <path d="M40 520 Q160 390 490 400 Q820 410 920 540 L920 640 L40 640 Z" fill="#63707a"/>
  <ellipse cx="480" cy="495" rx="370" ry="118" fill="url(#oPool)"/>
  <circle cx="340" cy="360" r="145" fill="url(#oSteam)"/>
  <circle cx="480" cy="310" r="165" fill="url(#oSteam)"/>
  <circle cx="620" cy="350" r="140" fill="url(#oSteam)"/>
  <circle cx="450" cy="215" r="115" fill="url(#oSteam)"/>
  <circle cx="580" cy="200" r="105" fill="url(#oSteam)"/>
</svg>`;

export const BUILTIN_WATERCOLORS = [
  {
    id: 'builtin:sakura-castle',
    title: '桜の城（お試し）',
    region: '内蔵サンプル',
    theme: 'sakura',
    keys: ['桜', '城', '春', '花', '名古屋'],
    reply: '春の桜が、絵の中からふわりと舞い出します',
    url: svgUrl(SAKURA_CASTLE),
    builtin: true,
    autoTheme: false,
  },
  {
    id: 'builtin:maple-temple',
    title: '紅葉の古寺（お試し）',
    region: '内蔵サンプル',
    theme: 'maple',
    keys: ['紅葉', '京都', '秋', '寺', '金閣寺', '清水寺'],
    reply: '紅葉の彩りが、水面にやさしく広がります',
    url: svgUrl(MAPLE_TEMPLE),
    builtin: true,
    autoTheme: false,
  },
  {
    id: 'builtin:blue-bridge',
    title: '青い海の橋（お試し）',
    region: '内蔵サンプル',
    theme: 'water',
    keys: ['海', '橋', '夏', '青', '水', '角島', '天橋立'],
    reply: '透き通る海の光が、波紋になって届きます',
    url: svgUrl(BLUE_BRIDGE),
    builtin: true,
    autoTheme: false,
  },
  {
    id: 'builtin:onsen-steam',
    title: '湯けむりの温泉（お試し）',
    region: '内蔵サンプル',
    theme: 'steam',
    keys: ['温泉', '湯気', '湯', '別府', '海地獄'],
    reply: 'あたたかな湯気が、静かに立ち昇ります',
    url: svgUrl(ONSEN_STEAM),
    builtin: true,
    autoTheme: false,
  },
];
