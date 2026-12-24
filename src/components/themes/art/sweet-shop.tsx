"use client";

/**
 * Sweet Shop artwork: original inline SVGs, drawn as one set.
 *
 * Style: a thick, slightly wobbly ink outline, with the colour fill printed
 * off-register (shifted down and right, and a little simpler than the
 * outline), like a cheap two-colour shop print. Curves are uneven on purpose;
 * nothing is a perfect circle or a mirrored half.
 */

import type { ArtSlot } from "../theme-art";

const INK = "#4A0E1C";
const CREAM = "#FFF8EE";
const CHERRY = "#D2364C";
const PINK = "#F59AB0";
const BLUSH = "#FFE4EB";
const BUTTER = "#FFD86B";
const LAVENDER = "#B9BEF5";
const MINT = "#A8DCC8";
const LEAF = "#6FA35F";

/** The fill layer: shifted off-register. */
const Fill = ({ children }: { children: React.ReactNode }) => (
  <g transform="translate(1.8 1.4)" stroke="none">{children}</g>
);

/** The ink layer: thick, rounded, slightly uneven. */
const Ink = ({ children, width = 2.6 }: { children: React.ReactNode; width?: number }) => (
  <g fill="none" stroke={INK} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round">
    {children}
  </g>
);

interface DoodleProps {
  className?: string;
  title?: string;
}

/**
 * Explicit width/height matter when a doodle is nested inside a scene (an
 * inner <svg> otherwise fills its parent); a className size still wins.
 */
const Svg = ({ className, children, viewBox = "0 0 64 64" }: { className?: string; children: React.ReactNode; viewBox?: string }) => {
  const [, , w, h] = viewBox.split(" ");
  return (
    <svg viewBox={viewBox} width={w} height={h} className={className} aria-hidden focusable="false">
      {children}
    </svg>
  );
};

export const Cherries = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <Fill>
      <path fill={CHERRY} d="M12.4 45.2c-.2-6 4.4-10.6 10.2-10.4 5.9.2 10 4.7 9.7 10.5-.4 6.1-5.2 10-10.8 9.6-5.4-.4-8.9-4.2-9.1-9.7z" />
      <path fill={CHERRY} d="M32.8 42.3c.3-5.7 4.7-9.6 10.1-9.3 5.8.5 9.4 5 8.9 10.6-.6 5.4-4.9 9.1-10.2 8.7-5.4-.5-9-4.5-8.8-10z" />
      <path fill={LEAF} d="M34.4 10.6c5.7-4.2 13.8-3.6 18 .6-5.1 5.2-12.6 5.6-18-.6z" />
    </Fill>
    <Ink>
      <path d="M12 45.4c.1-6.3 4.6-10.9 10.7-10.6 6 .3 9.9 4.9 9.5 10.8-.5 5.8-5 9.8-10.6 9.5C15.9 54.8 11.9 51 12 45.4z" />
      <path d="M32.2 42.1c.4-6 4.9-9.8 10.5-9.5 5.9.5 9.6 5.1 9 10.9-.5 5.5-5 9.2-10.5 8.8-5.6-.6-9.3-4.6-9-10.2z" />
      <path d="M22.3 34.9c.6-9.4 4.9-17.3 11.9-24.1" />
      <path d="M42.4 32.7c-.8-8.3-3.4-15.6-8.1-21.8" />
      <path d="M34 10.4c5.9-4.6 14.3-4 18.6.4-5.3 5.4-13.1 5.8-18.6-.4z" />
      <path d="M37.2 10.6c4.6-.4 8.6 0 12.3 1.1" strokeWidth={1.8} />
    </Ink>
    <g fill="none" stroke={CREAM} strokeWidth={2.2} strokeLinecap="round">
      <path d="M16.6 42.4c.7-2.2 2.2-3.6 4.3-4.1" />
      <path d="M36.6 39.6c.6-1.8 1.9-3 3.7-3.4" />
    </g>
  </Svg>
);

export const RibbonBow = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <Fill>
      <path fill={PINK} d="M30.6 30.2C23.4 20.6 12.8 17.8 9.6 23.4c-2.9 5.6 4 12.4 21 6.8z" />
      <path fill={PINK} d="M33.4 29.6c6.4-10.6 16.8-14.4 20.6-9.6 3.6 4.9-2.6 12.6-20.6 9.6z" />
      <path fill={PINK} d="M29.8 33.2c-2.9 7.2-6.6 12.7-10.9 16.9l5 .6 2.6 3.8c3-6.2 5-12.8 5.4-20.4z" />
      <path fill={PINK} d="M34.6 33.4c1.9 6.1 5 11 9.4 15.2l-4.9 1.4-1.4 4.1c-3.1-5.4-4.7-11.9-4.2-19.9z" />
      <path fill={CHERRY} d="M28.4 27.4c2.2-2 6-2 8 .4.9 2.3-.1 5-2.6 5.5-2.4.5-5.2 0-5.9-2-.5-1.4-.3-2.8.5-3.9z" />
    </Fill>
    <Ink>
      <path d="M30.9 30.5C23.8 20.2 12.4 17 9.1 23c-3.2 6.1 4.2 13.2 21.8 7.5z" />
      <path d="M33.1 30c6.7-11.1 17.2-15 21.1-10.1 3.9 5.1-2.5 13.2-21.1 10.1z" />
      <path d="M28.2 27.3c2.3-2.2 6.4-2.3 8.4.2 1 2.4 0 5.2-2.6 5.8-2.5.6-5.5 0-6.2-2.1-.5-1.5-.3-2.9.4-3.9z" />
      <path d="M29.4 33.3c-3 7.3-7 13.1-11.2 17.2l5.2.4 2.4 4c3.2-6.1 5.1-13 5.6-20.6" />
      <path d="M34.8 33.2c2 6.3 5 11.3 9.6 15.6l-4.9 1.2-1.5 4.4c-3-5.6-4.8-12.1-4.3-20.4" />
      <path d="M14.2 23.3c4.2 1.1 9.1 3.6 14 6.7" strokeWidth={1.8} />
      <path d="M49.6 21.4c-4.1 2-8.8 5-13.5 8" strokeWidth={1.8} />
    </Ink>
  </Svg>
);

export const WrappedSweet = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <Fill>
      <path fill={PINK} d="M21.6 30.4L8.2 22.6c-1.3 3-1.2 5.6.4 7.8-1.8 2.6-1.9 5.3-.4 8.1l13.4-4.3z" />
      <path fill={PINK} d="M42.6 30.6l13.1-8.7c1.4 2.9 1.5 5.6.1 8.3 1.9 2.4 2.1 5.1.7 8l-14-4.4z" />
      <path fill={BUTTER} d="M21.2 32.2c-.1-6.4 4.9-10.8 11.3-10.6 6.4.2 10.8 4.7 10.5 11-.4 6-5.3 10-11.4 9.8-6-.2-10.3-4.2-10.4-10.2z" />
    </Fill>
    <g fill="none" stroke={CHERRY} strokeWidth={2.4} strokeLinecap="round">
      <path d="M27.4 23.8c-1.6 5.1-1.2 11.8 1 17.6" />
      <path d="M35.2 22.4c1.5 6 1.3 12.9-.9 20.1" />
    </g>
    <Ink>
      <path d="M21 32.1c0-6.6 5.1-11.1 11.6-10.8 6.6.2 11 4.8 10.6 11.3-.4 6.1-5.5 10.2-11.7 10C25 42.4 21 38.3 21 32.1z" />
      <path d="M21.4 30.2L7.8 22.3c-1.4 3.1-1.2 5.7.4 8-1.9 2.6-2 5.4-.4 8.3l13.6-4.4" />
      <path d="M42.9 30.5l13.3-9c1.5 2.9 1.6 5.8.1 8.5 2 2.4 2.3 5.2.8 8.2l-14.1-4.5" />
      <path d="M11.4 26.6l5.1 3" strokeWidth={1.6} />
      <path d="M52.6 26.1l-5 3.3" strokeWidth={1.6} />
    </Ink>
  </Svg>
);

export const SweetJar = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <Fill>
      <path fill={BLUSH} d="M19.2 21.2c-4.2 4.1-5.6 10.2-5.1 18 .4 8 2.1 12.8 5.5 15.4 7 2 19 2.1 25.4-.3 3.5-2.9 4.9-8.5 4.9-15.8 0-7.4-1.7-13.3-5.6-17.3z" />
      <path fill={CHERRY} d="M20.2 14.8c4.2-1.3 19.9-1.5 23.9.1l.6 6c-8 1.3-17 1.2-25.1-.2z" />
      <path fill={BUTTER} d="M20.6 47.4c.4-3.6 3.6-5.4 6.6-4.6 3 .9 4 3.9 2.6 6.4-1.3 2.3-4.5 3-6.8 1.8-1.6-.8-2.5-2.1-2.4-3.6z" />
      <path fill={LAVENDER} d="M30.8 48.6c.2-3.4 3.4-5.6 6.6-4.6 3 1 3.8 4.2 2.2 6.6-1.5 2.1-4.5 2.6-6.7 1.4-1.4-.8-2.2-2-2.1-3.4z" />
      <path fill={MINT} d="M38.6 44.2c.8-3 3.6-4.2 6-3.2 2.4 1.2 2.7 4 1.2 5.8-1.6 1.8-4.6 1.9-6.2.4-.9-.8-1.2-1.9-1-3z" />
      <path fill={PINK} d="M25.4 40.4c.6-2.8 3.4-3.9 5.6-2.8 2.2 1.2 2.4 3.8.9 5.4-1.5 1.5-4.1 1.5-5.6.2-.8-.7-1.1-1.7-.9-2.8z" />
    </Fill>
    <Ink>
      <path d="M19.3 20.9c-4.1 4.2-5.6 10.3-5 18.2.4 8.1 2.1 13 5.6 15.6 7.2 2 19.3 2.2 25.8-.3 3.6-3 5-8.7 5-16 0-7.6-1.8-13.5-5.8-17.5" />
      <path d="M19.8 14.6c4.2-1.4 20.2-1.7 24.3 0l.5 6.1c-8 1.4-17.3 1.3-25.4-.2z" />
      <path d="M20.4 47.3c.4-3.8 3.7-5.6 6.8-4.7 3 .9 4 4 2.6 6.6-1.4 2.3-4.6 3-7 1.8-1.6-.9-2.5-2.2-2.4-3.7z" strokeWidth={2} />
      <path d="M30.6 48.4c.3-3.5 3.5-5.7 6.8-4.7 3 1 3.9 4.3 2.2 6.7-1.5 2.1-4.6 2.7-6.9 1.4-1.4-.8-2.2-2-2.1-3.4z" strokeWidth={2} />
      <path d="M38.4 44c.8-3.1 3.7-4.3 6.2-3.2 2.4 1.2 2.7 4.1 1.1 5.9-1.6 1.8-4.6 1.9-6.3.4-.9-.8-1.2-2-1-3.1z" strokeWidth={2} />
      <path d="M25.2 40.2c.6-2.9 3.5-4 5.8-2.8 2.2 1.2 2.4 3.9.8 5.5-1.6 1.5-4.2 1.5-5.7.2-.8-.8-1.1-1.8-.9-2.9z" strokeWidth={2} />
    </Ink>
    <path d="M19.8 28.6c-1.3 5.3-1.2 11.2.4 16.8" fill="none" stroke={CREAM} strokeWidth={2.4} strokeLinecap="round" />
  </Svg>
);

export const PriceTag = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <Fill>
      <path fill={BUTTER} d="M12.4 30.4L28.2 14.4c1-.9 2.2-1.4 3.5-1.3l17.4 1.4c1.6.2 2.7 1.4 2.8 3l1 17.1c.1 1.4-.5 2.7-1.5 3.7L35.6 54.2c-1.4 1.4-3.5 1.4-4.9.1L12.6 35.8c-1.5-1.5-1.6-3.9-.2-5.4z" />
    </Fill>
    <Ink>
      <path d="M12 30.6L28 14.2c1-.9 2.3-1.4 3.6-1.3l17.6 1.4c1.6.2 2.8 1.4 2.9 3l1.1 17.3c.1 1.4-.5 2.8-1.5 3.8L35.4 54.6c-1.4 1.4-3.6 1.4-5 .1L12.3 36.1c-1.6-1.5-1.7-4-.3-5.5z" />
      <path d="M43.1 21.4c1.8-.2 3.1 1 2.9 2.7-.2 1.6-1.7 2.6-3.2 2.3-1.5-.3-2.3-1.7-2-3.1.3-1.1 1.1-1.8 2.3-1.9z" strokeWidth={2.2} />
      <path d="M44.6 22.6c3.4-6.3 8.2-10.6 13.9-12.1" strokeWidth={2} />
      <path d="M22.4 33.6l9.4-9.2" strokeWidth={2} />
      <path d="M26.8 37.8l7.6-7.4" strokeWidth={2} />
      <path d="M31 41.6l4.4-4.2" strokeWidth={2} />
    </Ink>
  </Svg>
);

/** A peppermint swirl: four curved stripes, none the same shape. */
export const Humbug = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <Fill>
      <path fill={CREAM} d="M15.4 33.2c-.5-9.4 7-17.4 16.8-17.6 9.7-.3 17.3 7 17.2 16.4-.1 9.8-7.9 17.5-17.4 17.2-9.3-.3-16.1-7-16.6-16z" />
      <path fill={CHERRY} d="M32.4 31.6C33 24 37.6 18.6 44.6 17.4c1.6 6-3.6 11.8-12.2 14.2z" />
      <path fill={CHERRY} d="M32.8 32.4c6.8.4 11 3.8 12.2 9.2-5.4 1.8-10.2-2.4-12.2-9.2z" />
      <path fill={CHERRY} d="M31.6 32.8c-.2 7.4-4.4 13-11 14.6-1.6-6.2 3-12 11-14.6z" />
      <path fill={CHERRY} d="M31.2 31.6c-7.2-.6-12.4-4.8-13.6-11 6-1.2 11.6 3.4 13.6 11z" />
    </Fill>
    <Ink>
      <path d="M15 33c-.6-9.6 7-17.7 17-17.9 9.8-.3 17.6 7.1 17.5 16.7-.1 10-8 17.9-17.7 17.6-9.5-.3-16.3-7-16.8-16.4z" />
      <path d="M31.4 30.6c.9.1 1.7.8 1.7 1.7-.1.9-.9 1.6-1.8 1.5" strokeWidth={2} />
    </Ink>
  </Svg>
);

export const Gumdrop = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <Fill>
      <path fill={MINT} d="M17.2 47.6c-1.4-.8-1.7-2.5-1.1-4.3 2.4-9 5.9-20.8 16.2-22.2 9.8-1.4 14.3 9.8 16.5 21.3.4 2.1-.3 4.4-2.1 5.1-8.9 2-20.3 2.3-29.5.1z" />
    </Fill>
    <Ink>
      <path d="M17 48c-1.5-.8-1.8-2.6-1.2-4.5 2.5-9 6-21 16.5-22.5 10-1.4 14.6 10 16.8 21.6.4 2.2-.3 4.6-2.2 5.3-9 2-20.5 2.3-29.9.1z" />
    </Ink>
    <g fill="none" stroke={CREAM} strokeWidth={2.6} strokeLinecap="round">
      <path d="M24.2 36.4h.1" />
      <path d="M31.2 29.8h.1" />
      <path d="M38.4 38.2h.1" />
      <path d="M28.2 43.2h.1" />
      <path d="M41.2 31.4h.1" />
      <path d="M34.6 42.4h.1" />
    </g>
  </Svg>
);

/** Empty state: an open sweet jar on the counter; one sweet drops in. */
export const CandyJarScene = ({ className }: DoodleProps) => (
  <Svg className={className} viewBox="0 0 220 170">
    {/* counter */}
    <Ink>
      <path d="M10 150.4c38-2.2 79 1.6 119-.6 40-2 61 1.8 81 .4" />
    </Ink>
    {/* the lid, set down on the counter */}
    <Fill>
      <path fill={CHERRY} d="M151 147.4c.8-6 3-9.8 6.2-10.8 11-2 30.6-1.4 39.6.8 3 2 4 6 4.4 10.4z" />
    </Fill>
    <Ink>
      <path d="M150.6 147.6c.9-6.2 3.1-10.1 6.4-11.1 11.2-2.1 31.2-1.5 40.4.8 3.1 2.1 4.1 6.2 4.5 10.6" />
      <path d="M171.2 135.8c.4-3.6 5.8-4.4 7.2-.6" strokeWidth={2.2} />
    </Ink>
    {/* the jar */}
    <Fill>
      <path fill={BLUSH} d="M70.4 62.4c-12.2 10-16 26-15 46 1 20 5 32.6 13 37.6 18 5 50 5.4 67-.6 8-6 11.8-18.8 11.8-37.6 0-19-4-34.6-15-44.8z" />
      <path fill={PINK} d="M72.2 56.4c12-3 46-3.4 58 0l.4 7c-13 2.4-43.8 2.4-58.8 0z" />
      <path fill={BUTTER} d="M66.2 128.4c3.8-8 13.8-9 18.8-3 4 6-1 13-9 13-6 0-10.8-4-9.8-10z" />
      <path fill={LAVENDER} d="M88.4 133.2c2-9 13-11 19-5 5 5 2 13-6 14-7 1-14-3-13-9z" />
      <path fill={MINT} d="M110.6 126.4c3-7 12-8 17-3s3 12-4 13c-7 2-14-3-13-10z" />
      <path fill={PINK} d="M80.4 113.2c3-6 11-7 15-2 4 4 1 11-5 12-6 .5-11-4-10-10z" />
      <path fill={BUTTER} d="M101.2 110.4c2-6 10-8 15-3 4 5 1 11-6 11-6 .4-10-3-9-8z" />
      <path fill={LAVENDER} d="M121.4 112.6c2.6-5 9.4-5.6 12.4-1.6 3 4.2.4 9.4-5 9.8-5 .4-8.8-3.4-7.4-8.2z" />
    </Fill>
    <Ink>
      <path d="M70.2 62c-12 10-16.2 26.2-15.2 46.2 1 20 5.1 32.9 13.1 37.9 18.1 5 50.3 5.5 67.3-.6 8-6 12-19 12-38s-4-35-15.2-45" />
      <path d="M71.8 56.2c12.1-3.1 46.4-3.6 58.4 0l.5 7.2c-13.1 2.5-44.2 2.5-59.4 0z" />
      <path d="M66 128c4-8 14-9 19-3 4 6-1 13-9 13-6 0-11-4-10-10z" strokeWidth={2.2} />
      <path d="M88 133c2-9 13-11 19-5 5 5 2 13-6 14-7 1-14-3-13-9z" strokeWidth={2.2} />
      <path d="M110 126c3-7 12-8 17-3s3 12-4 13c-7 2-14-3-13-10z" strokeWidth={2.2} />
      <path d="M80 113c3-6 11-7 15-2 4 4 1 11-5 12-6 .5-11-4-10-10z" strokeWidth={2.2} />
      <path d="M101 110c2-6 10-8 15-3 4 5 1 11-6 11-6 .4-10-3-9-8z" strokeWidth={2.2} />
      <path d="M121 112.4c2.7-5.2 9.7-5.8 12.7-1.6 3.1 4.3.4 9.7-5.1 10.1-5.1.4-9-3.5-7.6-8.5z" strokeWidth={2.2} />
    </Ink>
    <path d="M66.4 80c-3 10-3.4 24-1 38" fill="none" stroke={CREAM} strokeWidth={3} strokeLinecap="round" />
    {/* a few cherries on the counter */}
    <g transform="translate(14 104) scale(.72)">
      <Cherries />
    </g>
    {/* the sweet that drops into the jar (animated in CSS) */}
    <g className="jm-scene-drop">
      <g transform="translate(84 6) scale(.62)">
        <WrappedSweet />
      </g>
    </g>
  </Svg>
);

const PIECES: Record<Exclude<ArtSlot, "empty">, React.ComponentType<DoodleProps>> = {
  header: Cherries,
  "sidebar-foot": WrappedSweet,
  login: RibbonBow,
  celebrate: WrappedSweet,
};

/** One placement of Sweet Shop art. */
export default function SweetShopArt({ slot, className }: { slot: ArtSlot; className?: string }) {
  if (slot === "empty") {
    return (
      <span className="mb-1 flex flex-col items-center">
        <CandyJarScene className={className} />
        <span className="jm-aside" aria-hidden>nothing in the jar yet</span>
      </span>
    );
  }
  const Piece = PIECES[slot];
  return <Piece className={className} />;
}

/** The full set, for the picker preview and visual review. */
export const SWEET_SHOP_SET = { Cherries, RibbonBow, WrappedSweet, SweetJar, PriceTag, Humbug, Gumdrop, CandyJarScene };
