// 投影ですぐ試せる内蔵イラスト（透過背景の SVG データ URL）。
// 暗い壁や段ボール箱の上で映えるように、明るい面と光の輪郭で描いている。

const svgUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;

const CAT_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600">
  <defs>
    <radialGradient id="catBody" cx="50%" cy="40%" r="55%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="72%" stop-color="#eafcf7"/>
      <stop offset="100%" stop-color="#9cf0df"/>
    </radialGradient>
    <radialGradient id="catGlow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#7fe3d0" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#7fe3d0" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="earIn" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ff9ec2"/>
      <stop offset="100%" stop-color="#ff6b9d"/>
    </linearGradient>
  </defs>
  <ellipse cx="300" cy="325" rx="260" ry="230" fill="url(#catGlow)"/>
  <!-- しっぽ -->
  <path d="M465 390 C545 360, 560 265, 505 245 C475 235, 455 268, 480 285" fill="none" stroke="#9cf0df" stroke-width="34" stroke-linecap="round"/>
  <path d="M465 390 C545 360, 560 265, 505 245 C475 235, 455 268, 480 285" fill="none" stroke="#ffffff" stroke-width="22" stroke-linecap="round"/>
  <!-- 耳 -->
  <path d="M150 230 L118 85 Q122 65 142 75 L252 148 Z" fill="url(#catBody)" stroke="#7fe3d0" stroke-width="10" stroke-linejoin="round"/>
  <path d="M160 202 L140 112 L218 162 Z" fill="url(#earIn)"/>
  <path d="M450 230 L482 85 Q478 65 458 75 L348 148 Z" fill="url(#catBody)" stroke="#7fe3d0" stroke-width="10" stroke-linejoin="round"/>
  <path d="M440 202 L460 112 L382 162 Z" fill="url(#earIn)"/>
  <!-- 体（もちボディ） -->
  <path d="M105 340 C105 190, 190 135, 300 135 C410 135, 495 190, 495 340 C495 455, 420 515, 300 515 C180 515, 105 455, 105 340 Z" fill="url(#catBody)" stroke="#7fe3d0" stroke-width="12"/>
  <!-- 額のしま模様 -->
  <path d="M270 155 Q275 195 272 210 M300 148 Q300 198 300 218 M330 155 Q325 195 328 210" stroke="#7fe3d0" stroke-width="12" stroke-linecap="round"/>
  <!-- ほっぺ -->
  <ellipse cx="182" cy="346" rx="42" ry="26" fill="#ff94bb" opacity="0.72"/>
  <ellipse cx="418" cy="346" rx="42" ry="26" fill="#ff94bb" opacity="0.72"/>
  <!-- 目 -->
  <ellipse cx="225" cy="296" rx="22" ry="28" fill="#18222f"/>
  <ellipse cx="375" cy="296" rx="22" ry="28" fill="#18222f"/>
  <circle cx="218" cy="285" r="9" fill="#ffffff"/>
  <circle cx="233" cy="306" r="4" fill="#b8fff1"/>
  <circle cx="368" cy="285" r="9" fill="#ffffff"/>
  <circle cx="383" cy="306" r="4" fill="#b8fff1"/>
  <!-- 鼻と口 -->
  <path d="M286 322 Q300 315 314 322 Q306 336 300 338 Q294 336 286 322 Z" fill="#ff7aa8"/>
  <path d="M300 338 Q284 368 258 354 M300 338 Q316 368 342 354" fill="none" stroke="#1d2c3b" stroke-width="9" stroke-linecap="round"/>
  <!-- ひげ -->
  <path d="M135 312 L68 296 M132 338 L62 342 M138 364 L78 386" stroke="#c8fff4" stroke-width="8" stroke-linecap="round"/>
  <path d="M465 312 L532 296 M468 338 L538 342 M462 364 L522 386" stroke="#c8fff4" stroke-width="8" stroke-linecap="round"/>
  <!-- お手々 -->
  <ellipse cx="225" cy="496" rx="46" ry="28" fill="#ffffff" stroke="#7fe3d0" stroke-width="9"/>
  <ellipse cx="375" cy="496" rx="46" ry="28" fill="#ffffff" stroke="#7fe3d0" stroke-width="9"/>
</svg>`;

const JELLY_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600">
  <defs>
    <radialGradient id="dome" cx="45%" cy="32%" r="65%">
      <stop offset="0%" stop-color="#f2fbff"/>
      <stop offset="38%" stop-color="#6ef2ff"/>
      <stop offset="78%" stop-color="#5d7bff"/>
      <stop offset="100%" stop-color="#c46bff"/>
    </radialGradient>
    <radialGradient id="jGlow" cx="50%" cy="38%" r="52%">
      <stop offset="0%" stop-color="#5de8ff" stop-opacity="0.5"/>
      <stop offset="100%" stop-color="#8b5dff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="tent" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#8bf6ff"/>
      <stop offset="55%" stop-color="#a27aff"/>
      <stop offset="100%" stop-color="#ff78c8"/>
    </linearGradient>
  </defs>
  <circle cx="300" cy="245" r="235" fill="url(#jGlow)"/>
  <!-- 触手 -->
  <g fill="none" stroke="url(#tent)" stroke-linecap="round">
    <path d="M180 300 C150 370, 195 430, 148 520" stroke-width="18" opacity="0.9"/>
    <path d="M235 305 C212 385, 252 455, 218 548" stroke-width="22" opacity="0.95"/>
    <path d="M300 310 C282 395, 326 460, 298 560" stroke-width="24"/>
    <path d="M365 305 C388 385, 348 455, 382 548" stroke-width="22" opacity="0.95"/>
    <path d="M420 300 C450 370, 405 430, 452 520" stroke-width="18" opacity="0.9"/>
  </g>
  <!-- かさ -->
  <path d="M115 275 C115 125, 200 68, 300 68 C400 68, 485 125, 485 275 C485 316, 445 318, 415 298 C385 322, 342 322, 300 300 C258 322, 215 322, 185 298 C155 318, 115 316, 115 275 Z" fill="url(#dome)" stroke="#d6fbff" stroke-width="8"/>
  <!-- 光の斑点 -->
  <ellipse cx="222" cy="150" rx="52" ry="24" transform="rotate(-24 222 150)" fill="#ffffff" opacity="0.62"/>
  <circle cx="382" cy="148" r="18" fill="#ffffff" opacity="0.48"/>
  <circle cx="416" cy="192" r="10" fill="#ffd9ff" opacity="0.6"/>
  <!-- 顔 -->
  <circle cx="242" cy="235" r="15" fill="#182144"/>
  <circle cx="358" cy="235" r="15" fill="#182144"/>
  <circle cx="237" cy="229" r="5.5" fill="#ffffff"/>
  <circle cx="353" cy="229" r="5.5" fill="#ffffff"/>
  <ellipse cx="206" cy="258" rx="18" ry="11" fill="#ff9bd8" opacity="0.72"/>
  <ellipse cx="394" cy="258" rx="18" ry="11" fill="#ff9bd8" opacity="0.72"/>
  <path d="M278 258 Q300 278 322 258" fill="none" stroke="#182144" stroke-width="8" stroke-linecap="round"/>
</svg>`;

const STAR_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600">
  <defs>
    <radialGradient id="sBody" cx="50%" cy="42%" r="58%">
      <stop offset="0%" stop-color="#fffef0"/>
      <stop offset="52%" stop-color="#ffe066"/>
      <stop offset="100%" stop-color="#ff9922"/>
    </radialGradient>
    <radialGradient id="sGlow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#ffe066" stop-opacity="0.52"/>
      <stop offset="100%" stop-color="#ff9922" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <circle cx="300" cy="300" r="265" fill="url(#sGlow)"/>
  <path d="M300 58 Q318 58 328 84 L372 198 L494 206 Q522 208 530 232 Q538 256 516 274 L424 352 L454 470 Q461 498 440 513 Q419 528 395 513 L300 449 L205 513 Q181 528 160 513 Q139 498 146 470 L176 352 L84 274 Q62 256 70 232 Q78 208 106 206 L228 198 L272 84 Q282 58 300 58 Z" fill="url(#sBody)" stroke="#fff4b8" stroke-width="12" stroke-linejoin="round"/>
  <!-- ほっぺ -->
  <ellipse cx="222" cy="336" rx="28" ry="17" fill="#ff7aa8" opacity="0.72"/>
  <ellipse cx="378" cy="336" rx="28" ry="17" fill="#ff7aa8" opacity="0.72"/>
  <!-- 目 -->
  <ellipse cx="248" cy="292" rx="18" ry="26" fill="#2b2116"/>
  <ellipse cx="352" cy="292" rx="18" ry="26" fill="#2b2116"/>
  <circle cx="242" cy="282" r="8" fill="#ffffff"/>
  <circle cx="346" cy="282" r="8" fill="#ffffff"/>
  <!-- 笑顔 -->
  <path d="M266 334 Q300 376 334 334" fill="none" stroke="#2b2116" stroke-width="10" stroke-linecap="round"/>
  <!-- きらきら -->
  <path d="M126 112 L134 134 L156 142 L134 150 L126 172 L118 150 L96 142 L118 134 Z" fill="#fff6bf"/>
  <path d="M482 110 L488 126 L504 132 L488 138 L482 154 L476 138 L460 132 L476 126 Z" fill="#fff6bf"/>
</svg>`;

export const BUILTIN_ILLUSTS = [
  { id: 'cat', name: 'もちネコ', url: svgUrl(CAT_SVG) },
  { id: 'jelly', name: '光のクラゲ', url: svgUrl(JELLY_SVG) },
  { id: 'star', name: 'ほしの子', url: svgUrl(STAR_SVG) },
];
