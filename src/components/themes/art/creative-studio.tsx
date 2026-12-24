"use client";

/**
 * Creative Studio artwork: original inline SVGs, drawn as one set.
 *
 * Style: flat geometric shapes with no outline, in a few solid inks, like
 * screen-printed studio graphics. Here (and only here) clean circles and
 * symmetry are allowed.
 */

import type { ArtSlot } from "../theme-art";

const BLUE = "#4A5A8C";
const BUTTER = "#F5D97A";
const RUST = "#B5461F";
const INK = "#1F2747";
const SKY = "#A9B8E0";

interface DoodleProps {
  className?: string;
}

const Svg = ({ className, children, viewBox = "0 0 64 64" }: { className?: string; children: React.ReactNode; viewBox?: string }) => {
  const [, , w, h] = viewBox.split(" ");
  return (
    <svg viewBox={viewBox} width={w} height={h} className={className} aria-hidden focusable="false">
      {children}
    </svg>
  );
};

export const Asterisk = ({ className, color = RUST }: DoodleProps & { color?: string }) => (
  <Svg className={className}>
    <g fill={color}>
      {[0, 60, 120].map((a) => (
        <rect key={a} x="28.5" y="8" width="7" height="48" rx="3.5" transform={`rotate(${a} 32 32)`} />
      ))}
    </g>
  </Svg>
);

export const Arc = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <path d="M8 44a24 24 0 0 1 48 0z" fill={BLUE} />
    <path d="M18 44a14 14 0 0 1 28 0z" fill={BUTTER} />
    <path d="M26 44a6 6 0 0 1 12 0z" fill={RUST} />
    <rect x="8" y="47" width="48" height="5" fill={INK} />
  </Svg>
);

export const DashedArrow = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <path d="M8 48C14 24 30 14 48 16" fill="none" stroke={INK} strokeWidth={4} strokeDasharray="6 5" strokeLinecap="butt" />
    <path d="M44 6l14 10-15 9z" fill={INK} />
  </Svg>
);

export const RegistrationMark = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <path d="M32 14a18 18 0 1 0 0 36 18 18 0 0 0 0-36zm0 5a13 13 0 1 1 0 26 13 13 0 0 1 0-26z" fill={INK} fillRule="evenodd" />
    <rect x="30" y="4" width="4" height="56" fill={INK} />
    <rect x="4" y="30" width="56" height="4" fill={INK} />
    <path d="M32 24a8 8 0 0 1 0 16z" fill={RUST} />
  </Svg>
);

export const Scissors = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <path d="M17 38a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm0 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8z" fill={BLUE} fillRule="evenodd" />
    <path d="M17 10a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm0 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8z" fill={BLUE} fillRule="evenodd" />
    <path d="M23 40L58 20l-2-3-37 18z" fill={INK} />
    <path d="M23 24l35 20-2 3-37-18z" fill={INK} />
    <circle cx="31.5" cy="32" r="2.5" fill={BUTTER} />
  </Svg>
);

export const Zigzag = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <path d="M4 40l10-14 10 14 10-14 10 14 10-14 6 8v7l-6-8-10 14-10-14-10 14-10-14-10 14z" fill={BLUE} />
    <rect x="4" y="16" width="20" height="5" fill={BUTTER} />
    <rect x="28" y="16" width="8" height="5" fill={RUST} />
  </Svg>
);

export const HalftoneDot = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <circle cx="32" cy="32" r="22" fill={BUTTER} />
    <g fill={BLUE}>
      {[0, 1, 2, 3, 4].flatMap((r) =>
        [0, 1, 2, 3, 4].map((c) => <circle key={`${r}-${c}`} cx={16 + c * 8} cy={16 + r * 8} r={0.6 + (c + r) * 0.35} />),
      )}
    </g>
  </Svg>
);

/** Empty state: an empty frame on the wall; the arrow points at it and the asterisk turns in. */
export const PinboardScene = ({ className }: DoodleProps) => (
  <Svg className={className} viewBox="0 0 220 170">
    <circle cx="62" cy="96" r="48" fill={BUTTER} />
    <path d="M118 150a44 44 0 0 1 88 0z" fill={BLUE} />
    <path d="M140 150a22 22 0 0 1 44 0z" fill={SKY} />
    <rect x="70" y="40" width="80" height="60" fill="none" stroke={INK} strokeWidth={4} strokeDasharray="10 7" />
    <rect x="10" y="150" width="200" height="6" fill={INK} />
    <path d="M22 60C30 40 44 34 62 38" fill="none" stroke={INK} strokeWidth={4} strokeDasharray="7 6" />
    <path d="M60 28l14 11-15 8z" fill={INK} />
    <g className="jm-scene-drop">
      <g transform="translate(150 14) scale(.7)">
        <Asterisk />
      </g>
    </g>
  </Svg>
);

const PIECES: Record<Exclude<ArtSlot, "empty">, React.ComponentType<DoodleProps>> = {
  header: Asterisk,
  "sidebar-foot": HalftoneDot,
  login: RegistrationMark,
  celebrate: Asterisk,
};

export default function CreativeStudioArt({ slot, className }: { slot: ArtSlot; className?: string }) {
  if (slot === "empty") {
    return (
      <span className="mb-1 flex flex-col items-center">
        <PinboardScene className={className} />
        <span className="jm-aside" aria-hidden>Nothing pinned yet</span>
      </span>
    );
  }
  const Piece = PIECES[slot];
  return <Piece className={className} />;
}

export const CREATIVE_STUDIO_SET = { Asterisk, Arc, DashedArrow, RegistrationMark, Scissors, Zigzag, HalftoneDot, PinboardScene };
