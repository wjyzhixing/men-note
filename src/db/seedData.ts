import type { NoodleEntry, WishItem } from '../types/noodle';

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

// Bespoke warm film-style overhead bowl illustrations (100% offline & Canvas-safe)
const RAMEN_ART = svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 720">
  <defs>
    <radialGradient id="table1" cx="50%" cy="45%" r="68%">
      <stop offset="0%" stop-color="#F6E6D2"/>
      <stop offset="100%" stop-color="#DFC4A6"/>
    </radialGradient>
    <radialGradient id="broth1" cx="46%" cy="42%" r="55%">
      <stop offset="0%" stop-color="#F7DDA9"/>
      <stop offset="70%" stop-color="#E8B974"/>
      <stop offset="100%" stop-color="#D2954E"/>
    </radialGradient>
    <filter id="softShadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="18" stdDeviation="20" flood-color="#5A3F2B" flood-opacity="0.22"/>
    </filter>
  </defs>
  <rect width="900" height="720" fill="url(#table1)"/>
  <!-- Subtle wooden table lines -->
  <path d="M0 120 H900 M0 280 H900 M0 470 H900 M0 630 H900" stroke="#C9A885" stroke-opacity="0.25" stroke-width="2"/>
  <!-- Linen napkin corner -->
  <polygon points="0,480 260,720 0,720" fill="#FAF5EC" opacity="0.88"/>
  <path d="M22,520 L215,710" stroke="#E2D3BE" stroke-width="3" stroke-dasharray="10 8"/>
  <!-- Little soy sauce dish -->
  <circle cx="760" cy="130" r="56" fill="#FAF6F0" stroke="#C8B6A3" stroke-width="4"/>
  <circle cx="760" cy="130" r="36" fill="#5D3723" opacity="0.86"/>
  <!-- Ceramic bowl -->
  <g filter="url(#softShadow)">
    <circle cx="445" cy="365" r="245" fill="#3D322E"/>
    <circle cx="445" cy="365" r="226" fill="#FAF6F0"/>
    <circle cx="445" cy="365" r="212" fill="url(#broth1)"/>
  </g>
  <!-- Broth oil droplets -->
  <g fill="#FFF7DF" opacity="0.48">
    <circle cx="310" cy="300" r="10"/><circle cx="332" cy="276" r="5"/>
    <circle cx="565" cy="435" r="11"/><circle cx="590" cy="408" r="6"/>
    <circle cx="350" cy="480" r="8"/><circle cx="485" cy="220" r="7"/>
  </g>
  <!-- Swirled noodles -->
  <g fill="none" stroke="#F6D587" stroke-width="11" stroke-linecap="round">
    <path d="M295 360 C340 295 455 305 510 365 C555 415 470 505 375 485 C300 470 280 410 325 365"/>
    <path d="M325 385 C375 335 475 340 505 395 C525 435 450 485 385 462"/>
    <path d="M350 415 C405 370 460 390 485 430"/>
  </g>
  <g fill="none" stroke="#E4B85B" stroke-width="3" stroke-linecap="round" opacity="0.65">
    <path d="M300 364 C345 300 455 310 508 369"/>
    <path d="M332 390 C380 342 470 348 500 398"/>
  </g>
  <!-- Nori seaweed sheets -->
  <path d="M510 170 L615 205 L575 300 L485 255 Z" fill="#2A3229" opacity="0.93"/>
  <path d="M545 190 L638 238 L595 322 L515 278 Z" fill="#354033" opacity="0.9"/>
  <!-- Chashu pork slices -->
  <g transform="translate(335,285) rotate(-18)">
    <ellipse cx="0" cy="0" rx="74" ry="52" fill="#D59A73" stroke="#8C5436" stroke-width="7"/>
    <ellipse cx="4" cy="4" rx="52" ry="34" fill="#E8B998"/>
    <path d="M-38 2 Q0 -14 38 6" stroke="#C1815A" stroke-width="5" fill="none" opacity="0.7"/>
  </g>
  <g transform="translate(295,380) rotate(-32)">
    <ellipse cx="0" cy="0" rx="68" ry="46" fill="#D29269" stroke="#854E31" stroke-width="7"/>
    <ellipse cx="4" cy="3" rx="46" ry="29" fill="#E5B28F"/>
  </g>
  <!-- Soft-boiled ajitama egg -->
  <g transform="translate(495,435) rotate(14)">
    <ellipse cx="0" cy="0" rx="58" ry="44" fill="#FFFDF8" stroke="#E0C9A9" stroke-width="5"/>
    <ellipse cx="2" cy="2" rx="30" ry="24" fill="#F2963E"/>
    <ellipse cx="-6" cy="-4" rx="11" ry="7" fill="#FFD186" opacity="0.75"/>
  </g>
  <!-- Narutomaki -->
  <g transform="translate(565,338)">
    <circle cx="0" cy="0" r="42" fill="#FFFDF9" stroke="#E4D8CA" stroke-width="4"/>
    <path d="M0 0 C0 -12 16 -12 16 0 C16 16 -16 16 -16 -2 C-16 -24 24 -24 24 4" stroke="#E08490" stroke-width="7.5" fill="none" stroke-linecap="round"/>
  </g>
  <!-- Fresh chopped scallions -->
  <g fill="#6E9A68" stroke="#4D7448" stroke-width="2.5">
    <circle cx="430" cy="345" r="11"/><circle cx="454" cy="360" r="9"/>
    <circle cx="418" cy="374" r="10"/><circle cx="445" cy="326" r="8"/>
    <circle cx="472" cy="342" r="9"/><circle cx="395" cy="356" r="8"/>
    <circle cx="436" cy="388" r="8"/>
  </g>
  <g fill="#E7F3E2">
    <circle cx="430" cy="345" r="4"/><circle cx="454" cy="360" r="3"/>
    <circle cx="418" cy="374" r="4"/><circle cx="472" cy="342" r="3"/>
  </g>
  <!-- Wooden chopsticks resting right -->
  <line x1="650" y1="590" x2="770" y2="290" stroke="#7E5338" stroke-width="13" stroke-linecap="round"/>
  <line x1="690" y1="600" x2="800" y2="305" stroke="#9B6A49" stroke-width="13" stroke-linecap="round"/>
  <!-- Cute film date stamp (positioned safely inside 16:11 cover crop) -->
  <text x="38" y="644" font-family="monospace" font-size="22" fill="#E47D55" opacity="0.72" letter-spacing="2">'26 03 18</text>
</svg>
`);

const PASTA_ART = svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 720">
  <defs>
    <radialGradient id="cloth2" cx="50%" cy="45%" r="72%">
      <stop offset="0%" stop-color="#FAF6EE"/>
      <stop offset="100%" stop-color="#EAE0D1"/>
    </radialGradient>
    <filter id="sh2" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="16" stdDeviation="18" flood-color="#5B4B3E" flood-opacity="0.18"/>
    </filter>
  </defs>
  <rect width="900" height="720" fill="url(#cloth2)"/>
  <!-- Gingham cafe tablecloth lines -->
  <g stroke="#E3D4C0" stroke-width="26" opacity="0.32">
    <line x1="0" y1="100" x2="900" y2="100"/>
    <line x1="0" y1="300" x2="900" y2="300"/>
    <line x1="0" y1="500" x2="900" y2="500"/>
    <line x1="140" y1="0" x2="140" y2="720"/>
    <line x1="440" y1="0" x2="440" y2="720"/>
    <line x1="740" y1="0" x2="740" y2="720"/>
  </g>
  <!-- Ceramic pasta plate -->
  <g filter="url(#sh2)">
    <circle cx="450" cy="360" r="245" fill="#FFFDF9" stroke="#E5D9C8" stroke-width="6"/>
    <circle cx="450" cy="360" r="178" fill="#F8F1E4" stroke="#EBDDC9" stroke-width="3"/>
  </g>
  <!-- Creamy carbonara sauce pool -->
  <ellipse cx="450" cy="368" rx="154" ry="138" fill="#F8E7B9"/>
  <!-- Twirled spaghetti nest -->
  <g fill="none" stroke="#F1C96B" stroke-width="11" stroke-linecap="round">
    <path d="M330 355 C355 255 535 255 562 352 C585 435 485 495 390 470 C315 448 312 375 362 332"/>
    <path d="M362 375 C390 292 518 298 532 372 C545 438 450 470 392 438"/>
    <path d="M386 356 C420 315 498 326 502 380 C505 422 436 442 402 406"/>
  </g>
  <g fill="none" stroke="#FFF4D0" stroke-width="3.5" opacity="0.8">
    <path d="M342 348 C370 268 525 270 550 350"/>
    <path d="M372 370 C400 308 508 310 520 370"/>
  </g>
  <!-- Crispy bacon pieces -->
  <g fill="#C9654B" stroke="#8C3B28" stroke-width="3">
    <rect x="358" y="302" width="38" height="22" rx="6" transform="rotate(-18 377 313)"/>
    <rect x="498" y="322" width="40" height="22" rx="6" transform="rotate(24 518 333)"/>
    <rect x="485" y="420" width="36" height="22" rx="6" transform="rotate(-14 503 431)"/>
    <rect x="372" y="418" width="36" height="20" rx="6" transform="rotate(15 390 428)"/>
  </g>
  <!-- Onsen egg yolk center -->
  <circle cx="448" cy="362" r="46" fill="#FFFDF8" opacity="0.92"/>
  <circle cx="448" cy="362" r="28" fill="#F29538"/>
  <ellipse cx="439" cy="353" rx="9" ry="5" transform="rotate(-25 439 353)" fill="#FFE0A3" opacity="0.82"/>
  <!-- Basil leaves & cracked black pepper -->
  <path d="M482 332 C504 310 528 318 520 342 C510 360 486 350 482 332 Z" fill="#6F9A69"/>
  <path d="M402 330 C384 306 362 316 372 338 C382 354 398 346 402 330 Z" fill="#7FA878"/>
  <g fill="#4A3C35" opacity="0.72">
    <circle cx="428" cy="340" r="2.8"/><circle cx="468" cy="348" r="2.5"/>
    <circle cx="442" cy="392" r="3"/><circle cx="476" cy="382" r="2.5"/>
    <circle cx="412" cy="378" r="2.8"/><circle cx="456" cy="326" r="2.4"/>
    <circle cx="492" cy="368" r="2.6"/><circle cx="395" cy="355" r="2.5"/>
  </g>
  <!-- Silver fork -->
  <path d="M742 570 L742 355 M730 355 L730 295 M742 355 L742 290 M754 355 L754 295 M730 355 Q742 372 754 355" stroke="#B6AFA8" stroke-width="7" stroke-linecap="round" fill="none"/>
  <text x="38" y="644" font-family="monospace" font-size="22" fill="#E47D55" opacity="0.72" letter-spacing="2">'26 03 24</text>
</svg>
`);

const MIDNIGHT_ART = svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 720">
  <defs>
    <radialGradient id="nightDesk" cx="48%" cy="46%" r="65%">
      <stop offset="0%" stop-color="#4B414D"/>
      <stop offset="100%" stop-color="#2D2630"/>
    </radialGradient>
    <radialGradient id="soup3" cx="50%" cy="45%" r="55%">
      <stop offset="0%" stop-color="#EB6D47"/>
      <stop offset="100%" stop-color="#B93E28"/>
    </radialGradient>
    <filter id="sh3" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="18" stdDeviation="22" flood-color="#140F16" flood-opacity="0.45"/>
    </filter>
  </defs>
  <rect width="900" height="720" fill="url(#nightDesk)"/>
  <!-- Warm lamp glow -->
  <circle cx="450" cy="360" r="330" fill="#F7C27B" opacity="0.14"/>
  <!-- Yellow Korean ramen pot handles -->
  <g filter="url(#sh3)">
    <path d="M180 330 C138 330 138 395 180 395" fill="none" stroke="#E5B74F" stroke-width="18" stroke-linecap="round"/>
    <path d="M720 330 C762 330 762 395 720 395" fill="none" stroke="#E5B74F" stroke-width="18" stroke-linecap="round"/>
    <circle cx="450" cy="362" r="236" fill="#E6BC58"/>
    <circle cx="450" cy="362" r="218" fill="#C99B39"/>
    <circle cx="450" cy="362" r="204" fill="url(#soup3)"/>
  </g>
  <!-- Curly instant noodles -->
  <g fill="none" stroke="#FAD87A" stroke-width="10" stroke-linecap="round">
    <path d="M300 340 Q325 310 350 340 T400 340 T450 340 T500 340 T550 340 T600 340"/>
    <path d="M290 380 Q315 352 340 380 T390 380 T440 380 T490 380 T540 380 T590 380"/>
    <path d="M315 422 Q340 394 365 422 T415 422 T465 422 T515 422 T565 422"/>
    <path d="M345 462 Q370 438 395 462 T445 462 T495 462 T545 462"/>
  </g>
  <!-- Melted cheddar cheese slice -->
  <rect x="438" y="295" width="108" height="104" rx="14" transform="rotate(14 492 347)" fill="#F9CC4F" opacity="0.92"/>
  <!-- Tomato slices -->
  <g transform="translate(348,300)">
    <circle cx="0" cy="0" r="46" fill="#D94534" stroke="#B73223" stroke-width="5"/>
    <circle cx="0" cy="0" r="32" fill="#EC6954"/>
    <circle cx="-11" cy="-8" r="5" fill="#FBE0B4"/><circle cx="11" cy="-8" r="5" fill="#FBE0B4"/>
    <circle cx="0" cy="14" r="5" fill="#FBE0B4"/>
  </g>
  <!-- Poached egg -->
  <g transform="translate(410,432)">
    <ellipse cx="0" cy="0" rx="58" ry="44" fill="#FFFDF6" opacity="0.94"/>
    <circle cx="4" cy="0" r="24" fill="#F49A37"/>
    <ellipse cx="-3" cy="-7" rx="8" ry="4" fill="#FFE0A6" opacity="0.8"/>
  </g>
  <!-- Scallions -->
  <g fill="#7CAE74">
    <circle cx="496" cy="436" r="10"/><circle cx="520" cy="422" r="8"/>
    <circle cx="478" cy="456" r="9"/><circle cx="355" cy="395" r="9"/>
  </g>
  <!-- Soft steam curls -->
  <g fill="none" stroke="#FFF7EA" stroke-width="6" stroke-linecap="round" opacity="0.4">
    <path d="M350 220 C335 190 365 170 350 140"/>
    <path d="M450 200 C435 170 465 150 450 120"/>
    <path d="M545 225 C530 195 560 175 545 145"/>
  </g>
  <text x="38" y="644" font-family="monospace" font-size="22" fill="#F5BA72" opacity="0.78" letter-spacing="2">23:40 PM</text>
</svg>
`);

export function createSeedEntries(): NoodleEntry[] {
  const now = Date.now();
  return [
    {
      id: 'sample-ramen-toride',
      noodleName: '豚骨溏心蛋叉烧拉面',
      shopName: '麺の坊 砦（神泉）',
      isHomemade: false,
      category: 'ramen',
      overallScore: 4.5,
      subScores: {
        noodle: 5,
        soupOrSauce: 5,
        toppings: 4,
        vibe: 5,
      },
      revisit: 'must',
      stamp: 'solo-friendly',
      tags: ['面偏硬', '汤浓挂嘴', '溏心蛋绝了', '老板温柔'],
      price: 58,
      eatenAt: '2026-03-18',
      weather: 'cloudy',
      companion: 'solo',
      note: '汤头第一口就暖到胃里，选了偏硬的细面挂汤超绝！溏心蛋轻轻一戳就流心。吃完心情太好了，差点忘了摘下胸前的纸围裙就走出店门。',
      photos: [RAMEN_ART],
      useFilmFilter: true,
      isSample: true,
      createdAt: now - 1000 * 60 * 60 * 72,
      updatedAt: now - 1000 * 60 * 60 * 72,
    },
    {
      id: 'sample-pasta-carbonara',
      noodleName: '温泉蛋厚切培根奶油意面',
      shopName: '小山坡洋食屋',
      isHomemade: false,
      category: 'pasta',
      overallScore: 5.0,
      subScores: {
        noodle: 5,
        soupOrSauce: 5,
        toppings: 5,
        vibe: 5,
      },
      revisit: 'must',
      stamp: 'soul-hit',
      tags: ['软硬刚好', '清爽不腻', '出片好看', '想再加面'],
      price: 68,
      eatenAt: '2026-03-24',
      weather: 'sunny',
      companion: 'friends',
      note: '把温泉蛋划破和现磨黑胡椒拌匀的那一秒，感觉整个春天的阳光都落在盘子里。酱汁丝滑完全不腻，和闺蜜两个人一边聊电影一边光盘！',
      photos: [PASTA_ART],
      useFilmFilter: true,
      isSample: true,
      createdAt: now - 1000 * 60 * 60 * 24,
      updatedAt: now - 1000 * 60 * 60 * 24,
    },
    {
      id: 'sample-instant-midnight',
      noodleName: '深夜芝士番茄肥牛辛拉面',
      shopName: '自家小厨房',
      isHomemade: true,
      category: 'instant',
      overallScore: 4.0,
      subScores: {
        noodle: 4,
        soupOrSauce: 4,
        toppings: 4,
        vibe: 5,
      },
      revisit: 'must',
      stamp: 'midnight',
      tags: ['微辣过瘾', '分量刚好', '性价比高'],
      price: 16,
      eatenAt: '2026-03-29',
      weather: 'night',
      companion: 'solo',
      note: '加班回家十一点半，切了两片番茄煮出浓汤，铺上一片车打芝士再卧一颗流心蛋。捧着热乎乎的小黄锅看剧，瞬间觉得明天也能加油。',
      photos: [MIDNIGHT_ART],
      useFilmFilter: false,
      isSample: true,
      createdAt: now - 1000 * 60 * 60 * 4,
      updatedAt: now - 1000 * 60 * 60 * 4,
    },
  ];
}

export function createSeedWishes(): WishItem[] {
  const now = Date.now();
  return [
    {
      id: 'sample-wish-1',
      shopName: '麦穗柚子盐拉面',
      recommendedNoodle: '招牌柚子盐鸡白汤拉面 + 糖心蛋',
      area: '安福路附近',
      source: '小红书种草',
      memo: '听说汤底带一点点清香柚子皮，很适合晴天午后一个人去吃！',
      visited: false,
      isSample: true,
      createdAt: now - 1000 * 60 * 60 * 30,
      updatedAt: now - 1000 * 60 * 60 * 30,
    },
    {
      id: 'sample-wish-2',
      shopName: '阿婆葱油拌面馆',
      recommendedNoodle: '开洋葱油拌面 + 荷包蛋',
      area: '愚园路老巷子',
      source: '闺蜜安利',
      memo: '下午两点后人少不用排长队，记得加辣肉浇头。',
      visited: false,
      isSample: true,
      createdAt: now - 1000 * 60 * 60 * 10,
      updatedAt: now - 1000 * 60 * 60 * 10,
    },
  ];
}
