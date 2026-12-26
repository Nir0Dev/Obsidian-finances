"use client";

type AssistantLogoProps = {
  size?: number;
  className?: string;
};

/**
 * Obsidian Finances Assistant logo — Orbit.
 * Selects a pixel-grid-aligned simplified drawing for small sizes (<= 28 px)
 * and a detailed faceted octahedron with a subtle chat-tail orbital arc for larger sizes (> 28 px).
 */
export function AssistantLogo({ size = 20, className = "" }: AssistantLogoProps) {
  if (size <= 28) {
    // Dedicated 20x20 grid-aligned small mark: bold simple octahedron (no inner lines),
    // wide-clearance orbital arc, and larger optically balanced dot.
    return (
      <svg
        aria-hidden="true"
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        className={className}
      >
        <path
          d="M10.4 4.2 14.4 10.2 10.4 16.2 6.4 10.2 10.4 4.2Z"
          fill="currentColor"
          fillOpacity="0.22"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        <g className="assistant-logo-orbit">
          <path
            d="M2.6 13.4A8.3 8.3 0 0 1 11 1.9"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <circle cx="16.4" cy="4.8" r="2.1" fill="currentColor" />
        </g>
      </svg>
    );
  }

  // Large version (> 28 px): faceted octahedron with two-tone contrast + orbital arc
  // terminating in a subtle chat-bubble tail at the bottom-left, optically centered.
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
    >
      {/* Orbital arc sweeping into a subtle chat-bubble tail */}
      <path
        d="M14.2 3.1A9.1 9.1 0 0 0 4.2 15.7L3.1 19.6 7.3 18.4"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Left-top lit facet */}
      <path
        d="M12.4 5.4 8 12.2 12.4 12.2V5.4Z"
        fill="currentColor"
        fillOpacity="0.3"
      />
      {/* Right-bottom shaded facet */}
      <path
        d="M12.4 12.2 16.8 12.2 12.4 19V12.2Z"
        fill="currentColor"
        fillOpacity="0.14"
      />
      {/* Octahedron outer outline */}
      <path
        d="M12.4 5.4 16.8 12.2 12.4 19 8 12.2 12.4 5.4Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      {/* Crisp inner facet ridges */}
      <path
        d="M8 12.2h8.8M12.4 5.4v13.6"
        stroke="currentColor"
        strokeWidth="1.15"
        strokeOpacity="0.6"
        strokeLinecap="round"
      />
      {/* Optically balanced orbital dot */}
      <circle cx="18.8" cy="6.2" r="2" fill="currentColor" />
    </svg>
  );
}
