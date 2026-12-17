export function EngineCubeIcon() {
  return (
    <svg
      className="studio-3d-icon"
      viewBox="0 0 64 64"
      width="56"
      height="56"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="ec-top" x1="12" y1="8" x2="52" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FAF9F6" />
          <stop offset="100%" stopColor="#DDDAD2" />
        </linearGradient>
        <linearGradient id="ec-left" x1="10" y1="24" x2="32" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#272624" />
          <stop offset="100%" stopColor="#121210" />
        </linearGradient>
        <linearGradient id="ec-right" x1="32" y1="24" x2="54" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1A1917" />
          <stop offset="100%" stopColor="#0B0B0A" />
        </linearGradient>
        <linearGradient id="ec-em" x1="22" y1="16" x2="42" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#DC2626" />
          <stop offset="100%" stopColor="#991B1B" />
        </linearGradient>
      </defs>
      {/* Sculpted Isometric Obsidian & Porcelain Cube */}
      <path d="M32 7L54 19.5V44.5L32 57L10 44.5V19.5L32 7Z" fill="url(#ec-left)" />
      <path d="M32 7L54 19.5L32 32L10 19.5L32 7Z" fill="url(#ec-top)" />
      <path d="M32 32L54 19.5V44.5L32 57V32Z" fill="url(#ec-right)" />
      {/* Precision Emerald Core Ring */}
      <ellipse cx="32" cy="19.5" rx="9" ry="5.2" fill="url(#ec-em)" />
      <ellipse cx="32" cy="19.5" rx="4.5" ry="2.6" fill="#0B0D11" />
      {/* Subtle Specular Edge */}
      <path d="M10.5 19.8L32 32L53.5 19.8" stroke="rgba(255,255,255,0.45)" strokeWidth="1" />
      <path d="M32 32V56.5" stroke="rgba(255,255,255,0.16)" strokeWidth="1" />
    </svg>
  );
}

export function MarketPrismIcon() {
  return (
    <svg
      className="studio-3d-icon"
      viewBox="0 0 64 64"
      width="56"
      height="56"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="mp-dark" x1="8" y1="20" x2="54" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2A2F3A" />
          <stop offset="100%" stopColor="#0B0D11" />
        </linearGradient>
        <linearGradient id="mp-light" x1="14" y1="10" x2="50" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D6DBE2" />
        </linearGradient>
        <linearGradient id="mp-red" x1="36" y1="10" x2="54" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F43F5E" />
          <stop offset="100%" stopColor="#BE123C" />
        </linearGradient>
      </defs>
      {/* Ascending 3D Sculpted Architectural Market Bars */}
      <rect x="9" y="34" width="12" height="22" rx="4" fill="url(#mp-light)" stroke="rgba(11,13,17,0.12)" />
      <rect x="26" y="23" width="12" height="33" rx="4" fill="url(#mp-dark)" />
      <rect x="43" y="12" width="12" height="44" rx="4" fill="url(#mp-dark)" />
      {/* Tactile Top Bevel Caps */}
      <rect x="27" y="24" width="10" height="4" rx="2" fill="rgba(255,255,255,0.22)" />
      <rect x="44" y="13" width="10" height="5" rx="2" fill="url(#mp-red)" />
      {/* Base Ground Line */}
      <rect x="7" y="55" width="50" height="2" rx="1" fill="rgba(11,13,17,0.18)" />
    </svg>
  );
}

export function PlaybookCoreIcon() {
  return (
    <svg
      className="studio-3d-icon"
      viewBox="0 0 64 64"
      width="56"
      height="56"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="pc-body" x1="10" y1="10" x2="54" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#262A34" />
          <stop offset="100%" stopColor="#090B0F" />
        </linearGradient>
        <linearGradient id="pc-plate" x1="16" y1="14" x2="48" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#E1E4EA" />
        </linearGradient>
      </defs>
      {/* Layered 3D Strategy Slab */}
      <rect x="14" y="14" width="40" height="40" rx="12" fill="url(#pc-body)" />
      <rect
        x="10"
        y="10"
        width="40"
        height="40"
        rx="12"
        fill="url(#pc-plate)"
        stroke="rgba(11,13,17,0.12)"
      />
      {/* Sculpted Minimal Chess Crown Glyph */}
      <path
        d="M21 37H39L41 25L34.5 29.5L30 22L25.5 29.5L19 25L21 37Z"
        fill="#0B0D11"
      />
      <rect x="21" y="39" width="18" height="3" rx="1.5" fill="#DC2626" />
    </svg>
  );
}
