/**
 * Ilustração do topo da landing, no estilo das referências (impressão granulada, céu cobalto, morros
 * verdes): a casa com a janela acesa e o sinal da pulseira saindo dela. Feita em SVG para não
 * depender de imagem gerada; dá para trocar por uma arte do Midjourney sem mudar o resto da página.
 */
export function HeroArt({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Uma casa no alto de um morro verde, sob um céu azul, com a janela acesa">
      <defs>
        <linearGradient id="ew-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0a26a3" />
          <stop offset="0.5" stopColor="#1d4ee6" />
          <stop offset="0.72" stopColor="#5f88ff" />
          <stop offset="0.82" stopColor="#ffd2a8" />
        </linearGradient>
        <radialGradient id="ew-sun" cx="0.38" cy="0.35" r="0.7">
          <stop offset="0" stopColor="#ffb36b" />
          <stop offset="0.55" stopColor="#ff6a3d" />
          <stop offset="1" stopColor="#f04a2a" />
        </radialGradient>
        <radialGradient id="ew-sun-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ff8a4c" stopOpacity="0.55" />
          <stop offset="1" stopColor="#ff8a4c" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ew-far" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3a7bd1" />
          <stop offset="1" stopColor="#24539e" />
        </linearGradient>
        <linearGradient id="ew-mid" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#38a95a" />
          <stop offset="1" stopColor="#1c6f37" />
        </linearGradient>
        <linearGradient id="ew-field" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#f6d24f" />
          <stop offset="1" stopColor="#e9a92b" />
        </linearGradient>
        <linearGradient id="ew-near" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4cc068" />
          <stop offset="1" stopColor="#17733a" />
        </linearGradient>
        <linearGradient id="ew-road" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#fff1dc" />
          <stop offset="1" stopColor="#f2c58f" />
        </linearGradient>
        <radialGradient id="ew-window-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffd27a" stopOpacity="0.9" />
          <stop offset="1" stopColor="#ffd27a" stopOpacity="0" />
        </radialGradient>
        <filter id="ew-soft" x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="1.4" />
        </filter>
        <filter id="ew-grain" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
      </defs>

      <rect width="1600" height="1000" fill="url(#ew-sky)" />

      <circle cx="1215" cy="235" r="190" fill="url(#ew-sun-glow)" />
      <circle cx="1215" cy="235" r="66" fill="url(#ew-sun)" />

      {/* faixa de nuvens no horizonte */}
      <g filter="url(#ew-soft)" fill="#fff4e6">
        <ellipse cx="160" cy="590" rx="140" ry="34" />
        <circle cx="120" cy="560" r="42" />
        <circle cx="190" cy="548" r="52" />
        <circle cx="262" cy="566" r="36" />
        <ellipse cx="610" cy="600" rx="190" ry="30" />
        <circle cx="530" cy="572" r="40" />
        <circle cx="600" cy="552" r="56" />
        <circle cx="680" cy="566" r="44" />
        <circle cx="740" cy="582" r="30" />
        <ellipse cx="1120" cy="594" rx="230" ry="32" />
        <circle cx="1010" cy="566" r="38" />
        <circle cx="1080" cy="546" r="58" />
        <circle cx="1160" cy="540" r="62" />
        <circle cx="1240" cy="560" r="44" />
        <circle cx="1310" cy="578" r="30" />
        <ellipse cx="1520" cy="596" rx="120" ry="28" />
        <circle cx="1500" cy="570" r="40" />
        <circle cx="1560" cy="562" r="34" />
      </g>
      <rect x="0" y="596" width="1600" height="30" fill="#ffe2c4" opacity="0.55" />

      <path d="M0 640 C 180 600, 330 610, 470 632 C 640 660, 760 618, 930 612 C 1110 606, 1250 640, 1400 628 C 1490 620, 1550 614, 1600 616 L1600 1000 L0 1000 Z" fill="url(#ew-far)" />

      <path d="M0 724 C 160 668, 330 650, 520 662 C 700 674, 820 712, 1010 706 C 1200 700, 1360 664, 1600 676 L1600 1000 L0 1000 Z" fill="url(#ew-mid)" />

      <path d="M640 742 C 800 716, 980 720, 1180 730 C 1330 738, 1470 724, 1600 718 L1600 778 C 1430 790, 1260 788, 1080 780 C 900 772, 760 770, 640 742 Z" fill="url(#ew-field)" opacity="0.95" />

      {/* sinal da pulseira saindo da casa */}
      <g fill="none" stroke="#ffffff" strokeWidth="3">
        <circle cx="520" cy="610" r="92" opacity="0.5" />
        <circle cx="520" cy="610" r="150" opacity="0.3" />
        <circle cx="520" cy="610" r="214" opacity="0.14" />
      </g>

      <circle cx="532" cy="632" r="80" fill="url(#ew-window-glow)" />

      {/* casa */}
      <g>
        <rect x="474" y="616" width="92" height="56" fill="#fbf4e6" />
        <path d="M462 620 L520 572 L578 620 Z" fill="#e2552f" />
        <rect x="532" y="634" width="20" height="18" fill="#ffcf6b" />
        <rect x="488" y="642" width="16" height="30" fill="#8b4a2b" />
        <rect x="566" y="626" width="40" height="46" fill="#f1e6d2" />
        <path d="M560 630 L586 606 L612 630 Z" fill="#c9462a" />
      </g>

      {/* árvores */}
      <g fill="#145a2c">
        <circle cx="414" cy="652" r="22" />
        <circle cx="436" cy="640" r="18" />
        <rect x="422" y="660" width="5" height="18" fill="#0f4220" />
        <circle cx="640" cy="664" r="16" />
        <rect x="638" y="672" width="4" height="12" fill="#0f4220" />
      </g>

      <path d="M0 860 C 220 790, 420 768, 640 780 C 860 792, 1040 840, 1260 832 C 1400 828, 1510 806, 1600 796 L1600 1000 L0 1000 Z" fill="url(#ew-near)" />

      {/* estrada até a casa */}
      <path d="M690 1000 C 700 930, 640 880, 600 840 C 572 812, 560 760, 548 690 L 560 690 C 576 758, 600 808, 636 836 C 700 884, 790 930, 830 1000 Z" fill="url(#ew-road)" />

      <rect width="1600" height="1000" filter="url(#ew-grain)" opacity="0.32" style={{ mixBlendMode: 'overlay' }} />
    </svg>
  );
}
