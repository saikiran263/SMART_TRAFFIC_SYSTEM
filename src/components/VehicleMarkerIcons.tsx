import React from 'react';

export type VehicleIconKind = 'bus' | 'ambulance' | 'fire_unit' | 'rescue_unit' | 'car';

interface VehicleSvgProps {
  kind: VehicleIconKind;
  color: string;
  size?: number;
  selected?: boolean;
  activePulse?: boolean;
}

/**
 * Crisp, minimal, top-down directional SVG vector vehicle silhouettes (facing North = 0 deg).
 * Designed to rotate smoothly around their center anchor without rotating upright labels.
 */
export function VehicleTopDownSvg({
  kind,
  color,
  size = 28,
  selected = false,
  activePulse = false,
}: VehicleSvgProps) {
  const stroke = selected ? '#FFFFFF' : '#0B1018';
  const strokeW = selected ? 2.1 : 1.25;

  if (kind === 'bus') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        className="block drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)]"
        aria-hidden="true"
      >
        {/* Outer shadow body */}
        <rect x="9" y="3" width="14" height="26" rx="4" fill={color} stroke={stroke} strokeWidth={strokeW} />
        {/* Front windshield (top = North) */}
        <path d="M11 7.2C11 6 12 5.2 13.2 5.2H18.8C20 5.2 21 6 21 7.2V10.2H11V7.2Z" fill="#0F172A" fillOpacity="0.88" />
        {/* Roof AC units & ribs */}
        <rect x="12.5" y="13" width="7" height="4.5" rx="1" fill="#F8FAFC" fillOpacity="0.72" />
        <rect x="12.5" y="19.5" width="7" height="4" rx="1" fill="#0F172A" fillOpacity="0.35" />
        {/* Rear window */}
        <rect x="11.5" y="25.2" width="9" height="2" rx="0.8" fill="#0F172A" fillOpacity="0.75" />
        {/* Headlights */}
        <rect x="10.8" y="3.5" width="2.4" height="1.2" rx="0.5" fill="#FEF08A" />
        <rect x="18.8" y="3.5" width="2.4" height="1.2" rx="0.5" fill="#FEF08A" />
      </svg>
    );
  }

  if (kind === 'ambulance') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        className="block drop-shadow-[0_2px_6px_rgba(0,0,0,0.7)]"
        aria-hidden="true"
      >
        {activePulse && (
          <circle
            cx="16"
            cy="16"
            r="14.5"
            stroke="#3B82F6"
            strokeWidth="1.5"
            strokeOpacity="0.55"
            fill="#3B82F6"
            fillOpacity="0.12"
          />
        )}
        {/* White van chassis */}
        <rect x="9.5" y="4" width="13" height="24" rx="3.5" fill="#F8FAFC" stroke={stroke} strokeWidth={strokeW} />
        {/* Cab windshield */}
        <path d="M11 8.5C11 7.2 12 6.5 13 6.5H19C20 6.5 21 7.2 21 8.5V11H11V8.5Z" fill="#0F172A" />
        {/* Emergency light bar */}
        <rect x="11" y="11.6" width="5" height="1.7" rx="0.7" fill="#EF4444" />
        <rect x="16" y="11.6" width="5" height="1.7" rx="0.7" fill="#3B82F6" />
        {/* Subtle medical cross */}
        <rect x="14.7" y="16" width="2.6" height="7" rx="0.5" fill={color} />
        <rect x="12.5" y="18.2" width="7" height="2.6" rx="0.5" fill={color} />
        {/* Rear brake lights */}
        <rect x="11" y="26.3" width="2.5" height="1.1" rx="0.4" fill="#EF4444" />
        <rect x="18.5" y="26.3" width="2.5" height="1.1" rx="0.4" fill="#EF4444" />
      </svg>
    );
  }

  if (kind === 'fire_unit' || kind === 'rescue_unit') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        className="block drop-shadow-[0_2px_6px_rgba(0,0,0,0.7)]"
        aria-hidden="true"
      >
        <rect x="9" y="3.5" width="14" height="25" rx="3" fill={color} stroke={stroke} strokeWidth={strokeW} />
        <rect x="11" y="6.2" width="10" height="3.8" rx="1" fill="#0F172A" />
        <rect x="11.5" y="11.2" width="9" height="1.6" rx="0.6" fill="#FDE047" />
        <rect x="13" y="14.5" width="6" height="10" rx="1" fill="#E2E8F0" fillOpacity="0.85" />
        <line x1="16" y1="14.5" x2="16" y2="24.5" stroke="#334155" strokeWidth="1" />
      </svg>
    );
  }

  // General car silhouette
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className="block drop-shadow-[0_2px_4px_rgba(0,0,0,0.6)]"
      aria-hidden="true"
    >
      <rect x="10.5" y="5" width="11" height="22" rx="4.5" fill={color} stroke={stroke} strokeWidth={strokeW} />
      <path d="M12 10.5C12 9 13.5 8.5 16 8.5C18.5 8.5 20 9 20 10.5V13.5H12V10.5Z" fill="#0F172A" fillOpacity="0.88" />
      <rect x="12.5" y="20" width="7" height="2.4" rx="1" fill="#0F172A" fillOpacity="0.72" />
    </svg>
  );
}

/**
 * Raw SVG markup builder for imperative zero-recreation Google Maps AdvancedMarkerElement nodes.
 */
export function buildVehicleSvgMarkup(
  kind: VehicleIconKind,
  color: string,
  size = 28,
  selected = false,
  activePulse = false
): string {
  const stroke = selected ? '#FFFFFF' : '#0B1018';
  const strokeW = selected ? 2.1 : 1.25;

  if (kind === 'bus') {
    return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" style="display:block;filter:drop-shadow(0 2px 5px rgba(0,0,0,0.65))">
      <rect x="9" y="3" width="14" height="26" rx="4" fill="${color}" stroke="${stroke}" stroke-width="${strokeW}"/>
      <path d="M11 7.2C11 6 12 5.2 13.2 5.2H18.8C20 5.2 21 6 21 7.2V10.2H11V7.2Z" fill="#0F172A" fill-opacity="0.88"/>
      <rect x="12.5" y="13" width="7" height="4.5" rx="1" fill="#F8FAFC" fill-opacity="0.72"/>
      <rect x="12.5" y="19.5" width="7" height="4" rx="1" fill="#0F172A" fill-opacity="0.35"/>
      <rect x="11.5" y="25.2" width="9" height="2" rx="0.8" fill="#0F172A" fill-opacity="0.75"/>
      <rect x="10.8" y="3.5" width="2.4" height="1.2" rx="0.5" fill="#FEF08A"/>
      <rect x="18.8" y="3.5" width="2.4" height="1.2" rx="0.5" fill="#FEF08A"/>
    </svg>`;
  }

  if (kind === 'ambulance') {
    const ring = activePulse
      ? `<circle cx="16" cy="16" r="14.5" stroke="#3B82F6" stroke-width="1.5" stroke-opacity="0.6" fill="#3B82F6" fill-opacity="0.14"/>`
      : '';
    return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" style="display:block;filter:drop-shadow(0 2px 5px rgba(0,0,0,0.7))">
      ${ring}
      <rect x="9.5" y="4" width="13" height="24" rx="3.5" fill="#F8FAFC" stroke="${stroke}" stroke-width="${strokeW}"/>
      <path d="M11 8.5C11 7.2 12 6.5 13 6.5H19C20 6.5 21 7.2 21 8.5V11H11V8.5Z" fill="#0F172A"/>
      <rect x="11" y="11.6" width="5" height="1.7" rx="0.7" fill="#EF4444"/>
      <rect x="16" y="11.6" width="5" height="1.7" rx="0.7" fill="#3B82F6"/>
      <rect x="14.7" y="16" width="2.6" height="7" rx="0.5" fill="${color}"/>
      <rect x="12.5" y="18.2" width="7" height="2.6" rx="0.5" fill="${color}"/>
      <rect x="11" y="26.3" width="2.5" height="1.1" rx="0.4" fill="#EF4444"/>
      <rect x="18.5" y="26.3" width="2.5" height="1.1" rx="0.4" fill="#EF4444"/>
    </svg>`;
  }

  return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" style="display:block;filter:drop-shadow(0 2px 5px rgba(0,0,0,0.7))">
    <rect x="9" y="3.5" width="14" height="25" rx="3" fill="${color}" stroke="${stroke}" stroke-width="${strokeW}"/>
    <rect x="11" y="6.2" width="10" height="3.8" rx="1" fill="#0F172A"/>
    <rect x="11.5" y="11.2" width="9" height="1.6" rx="0.6" fill="#FDE047"/>
    <rect x="13" y="14.5" width="6" height="10" rx="1" fill="#E2E8F0" fill-opacity="0.85"/>
  </svg>`;
}
