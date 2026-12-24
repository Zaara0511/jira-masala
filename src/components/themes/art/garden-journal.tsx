"use client";

/**
 * Garden Journal artwork: original inline SVGs, drawn as one set.
 *
 * Style: fine ink lines (about 1.4 units) over soft watercolour washes. The
 * washes are lighter, a little larger than the lines and slightly offset, as
 * if painted first and inked after. Curves are uneven; stems (class
 * "jm-draw", pathLength 1) draw themselves once in CSS.
 */

import type { ArtSlot } from "../theme-art";

const INK = "#33402E";
const SAGE = "#9DB58A";
const LEAF = "#7E9C6A";
const ROSE = "#D98C9F";
const OCHRE = "#E3C276";
const SKY = "#A9C3D1";
const CLAY = "#C98A6B";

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

/** Watercolour wash: soft, translucent, slightly shifted. */
const Wash = ({ children }: { children: React.ReactNode }) => (
  <g transform="translate(-1 0.8)" opacity={0.55} stroke="none">{children}</g>
);

/** Fine ink. */
const Ink = ({ children }: { children: React.ReactNode }) => (
  <g fill="none" stroke={INK} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round">{children}</g>
);

/** A stem that draws itself once. */
const Stem = ({ d }: { d: string }) => <path className="jm-draw" pathLength={1} d={d} />;

export const Sprig = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <Wash>
      <path fill={SAGE} d="M31.6 46.4c-6.6 1.4-12-1.6-14-7.4 5.8-1.4 11.2 1 14 7.4z" />
      <path fill={LEAF} d="M32.8 37.6c5.4-.2 10.2-3.6 11.4-8.8-5.4.2-10 3.2-11.4 8.8z" />
      <path fill={SAGE} d="M32.2 29c-5.8.2-9.8-3.6-10.8-8.8 5.4.4 9.4 3.8 10.8 8.8z" />
      <path fill={LEAF} d="M31.6 19.2c4.6-1.6 7.4-5.4 7.4-10-4.6 1.4-7.4 5-7.4 10z" />
    </Wash>
    <Ink>
      <Stem d="M30.4 58.6c1.2-10.4 3.2-22.4 2-34.6-.6-6.8-2.2-11.8-4.4-16.4" />
      <path d="M31 46c-6.2 1.2-11.2-1.8-13-7.2 5.4-1.2 10.4 1.2 13 7.2z" />
      <path d="M22.4 40.4c2.8 1.6 5.4 3.4 8.2 5.4" />
      <path d="M32.6 37c5-.4 9.6-3.4 10.8-8.4-5 .2-9.4 3-10.8 8.4z" />
      <path d="M41.2 30.4c-2.8 2-5.6 4-8.4 6.4" />
      <path d="M32 28.4c-5.4 0-9.2-3.6-10.2-8.4 5 .4 8.8 3.6 10.2 8.4z" />
      <path d="M31.4 18.8c4.2-1.4 7-5 7-9.4-4.4 1.2-7 4.6-7 9.4z" />
      <path d="M27.8 8.2c-1.4-2.2-.6-4.6 1.4-5.6 1 2.2.4 4.6-1.4 5.6z" />
    </Ink>
  </Svg>
);

export const Tulip = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <Wash>
      <path fill={ROSE} d="M22.6 21.4c-1 7 3 12.4 10.2 12.6 7.2.2 11.6-5 10.8-12.8-2.4 1.6-4.6 2.6-6.6 2.2-.8-5.2-2.6-9.6-5-12.4-2.2 3-3.6 7.2-3.8 12-2.2.4-4-.4-5.6-1.6z" />
      <path fill={LEAF} d="M34.4 53.6c-7.4-2-11.6-8.4-12.4-16.6 6.2 3 10.6 8.4 12.4 16.6z" />
    </Wash>
    <Ink>
      <path d="M23.2 21.6c-1 6.8 3 12 9.8 12.2 7 .2 11.2-4.8 10.4-12.4" />
      <path d="M23.2 21.6c2.2 1.6 4.4 2.4 6.6 2" />
      <path d="M29.6 23.8c.2-5 1.6-9.4 4-12.6 2.6 3 4.2 7.6 4.8 12.8" />
      <path d="M38.4 24c2.2.2 3.8-.8 5-2.6" />
      <Stem d="M33.4 34c-.6 8.4-.2 16.2 1.2 24.2" />
      <path d="M34.2 53.2c-7-2-11-8-11.8-16 6 2.8 10.2 8 11.8 16z" />
      <path d="M25 40.4c3.4 3.4 6 7.2 8.4 11.4" />
    </Ink>
  </Svg>
);

export const SeedPacket = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <Wash>
      <path fill={OCHRE} d="M15.6 15.4l30.6-2.2 2.8 39.6-31 2.6z" />
      <path fill={ROSE} d="M26.4 27.6c-.4-4 2.4-6.8 6-7 3.8-.2 6.6 2.4 6.6 6.2 0 3.8-2.8 6.6-6.4 6.8-3.4.2-5.8-2.4-6.2-6z" />
    </Wash>
    <Ink>
      <path d="M15.4 15.8l30.4-2.4 2.8 39.4-30.8 2.8z" />
      <path d="M15.4 15.8l1.8-4.8 27.8-2.2.8 4.6" />
      <path d="M17.6 21.2l28.6-2" strokeDasharray="1.6 2.4" />
      <path d="M26.8 27.4c-.2-3.6 2.4-6.2 5.8-6.4 3.4-.2 6 2.4 6 5.8 0 3.4-2.6 6.2-6 6.4-3.2.2-5.6-2.2-5.8-5.8z" />
      <path d="M32.6 33.2c.4 4 .6 7.8.4 11.4" />
      <path d="M33 39.8c-2.6-.4-4.4-2-5-4.4 2.6.2 4.4 1.8 5 4.4z" />
      <path d="M22.4 48.4l2.6-.2M28.4 48l6.4-.4M38 47.6l3.4-.2" />
    </Ink>
  </Svg>
);

export const WateringCan = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <Wash>
      <path fill={SKY} d="M17.4 26.4c5.2-1.6 15.4-1.8 21-.4l1.6 23.6c-6.6 1.8-17 1.6-23.4-.2z" />
    </Wash>
    <Ink>
      <path d="M17.8 26.6c5-1.6 15.2-1.8 20.8-.4l1.4 23.4c-6.4 1.8-16.8 1.6-23 0z" />
      <path d="M17.8 26.6c-.4-2.4 1-3.8 4-4.4 4.6-.8 10.6-.6 14.6.4 2 .6 2.6 2 2.2 3.6" />
      <path d="M38.8 31.6c4.6 0 9.2-3.4 12.8-9.8" />
      <path d="M39.6 39.6c5.2-2 9.6-7.4 12.8-15.2" />
      <path d="M50.4 21.4c1.4-1.8 4-2.2 5.4-.6 1.2 1.6.6 3.8-1.4 5" />
      <path d="M18 31.4c-4.8-.4-8 2.4-8.4 7-.4 4.4 2.6 7.6 7.4 8" />
      <path d="M57.4 27.6l1.6 1.8M58.6 24.4l2.2.8M56.2 30.6l.8 2.2" strokeWidth={1.1} />
    </Ink>
  </Svg>
);

export const Snail = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <Wash>
      <path fill={CLAY} d="M18.4 38.6c-1.4-9.4 4.6-16.6 13-17 8.6-.4 14.4 6 13.8 13.8-.6 6.4-5.8 10.4-12 10-5-.4-8.2-4-7.8-8.2.4-3.6 3.4-5.8 6.6-5.4" />
      <path fill={SAGE} d="M8.6 47.2c9.2-.2 26.8-.6 41.6-.8 3.6 0 6.2-2.4 6.6-6.2l.2-2.8c-3.8 2-6.4 4.4-9.8 4.8z" />
    </Wash>
    <Ink>
      <path d="M18.6 38.8c-1.2-9.2 4.6-16.2 12.8-16.6 8.4-.4 14.2 5.8 13.6 13.6-.6 6.2-5.6 10.2-11.8 9.8-4.8-.4-8-3.8-7.6-8 .4-3.4 3.2-5.6 6.4-5.2 2.6.4 4.2 2.4 3.8 4.6" />
      <path d="M8.4 47.4c10.4-.2 27.6-.6 41.8-.8 3.8 0 6.4-2.6 6.8-6.4l.2-3" />
      <path d="M8.4 47.4c1.2-2.2 3.4-3.6 6.2-4.4l4.2-1.6" />
      <path d="M53.6 40.2c-.4-4.4-.4-8.2.6-11.6M56.8 38.4c.6-3.8 1.8-7 3.6-9.4" />
      <path d="M54.2 28.2h.1M60.4 28.6h.1" strokeWidth={2.4} />
    </Ink>
  </Svg>
);

export const PressedFlower = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <Wash>
      <path fill={ROSE} d="M31.4 30.6c-4.6-4.4-5.6-10.2-2-13.6 3.8 2.6 4.4 8.4 2 13.6zM33.8 31c3.2-5.4 8.6-7.6 12.4-4.8-1.8 4.2-7.4 6-12.4 4.8zM33.4 33.6c5.6 2.4 8.4 7.4 6.2 11.4-4.4-1-6.8-6.2-6.2-11.4zM30.8 33.8c-1.2 6-5.8 9.6-10.2 8.2.4-4.6 5.2-8 10.2-8.2zM30.2 31.8c-5.8-1.8-12.2-.4-13.6 3.8 4.4 1.8 10.2.2 13.6-3.8z" />
      <path fill={OCHRE} d="M30 32.4c.2-1.8 1.8-3 3.4-2.8 1.6.2 2.6 1.6 2.4 3.2-.2 1.6-1.8 2.6-3.4 2.4-1.6-.2-2.6-1.2-2.4-2.8z" />
    </Wash>
    <Ink>
      <path d="M31.6 30.2c-4.4-4.2-5.2-9.8-1.8-13 3.6 2.6 4.2 8 1.8 13z" />
      <path d="M33.8 30.8c3-5.2 8.2-7.2 11.8-4.6-1.8 4-7 5.8-11.8 4.6z" />
      <path d="M33.6 33.4c5.4 2.2 8 7 6 10.8-4.2-1-6.6-6-6-10.8z" />
      <path d="M31 33.8c-1.2 5.6-5.6 9-9.8 7.8.4-4.4 5-7.6 9.8-7.8z" />
      <path d="M30.2 31.6c-5.4-1.6-11.6-.4-12.8 3.6 4.2 1.6 9.6.2 12.8-3.6z" />
      <path d="M30.4 32.6c.2-1.6 1.6-2.6 3-2.4 1.4.2 2.4 1.4 2.2 2.8-.2 1.4-1.6 2.4-3 2.2-1.4-.2-2.4-1.2-2.2-2.6z" />
      <Stem d="M33.4 35.4c1.6 6.8 3.4 12.6 6.8 18.6" />
      <path d="M37.4 47.2c3.4-2.6 7.4-3 10.4-1.4-2.8 2.8-6.8 3.2-10.4 1.4z" />
    </Ink>
  </Svg>
);

export const Fern = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <Wash>
      <path fill={LEAF} d="M14.4 54.6c8-6.6 15.6-16.6 20.4-27.4 2.6-6 4.8-12.4 6-18.6 3.6 6.4 4 14.6.6 23.4-4.4 11.2-13.8 19.4-27 22.6z" />
    </Wash>
    <Ink>
      <Stem d="M14 55.4c10.8-8.2 19.6-20 24.4-33.2 1.4-4.2 2.4-8.4 3-12.6" />
      <path d="M19.6 50.4c-2.6-1.2-4.2-3.4-4.4-6M24 46c-2.4-1.6-3.6-4-3.4-6.6M28 41.2c-2-1.8-3-4.2-2.6-6.8M31.4 35.6c-1.8-2-2.4-4.4-1.8-6.8M34.6 29.4c-1.4-1.8-1.8-4-1.2-6.2M37 23c-1-1.6-1.2-3.4-.6-5.2" />
      <path d="M21.4 50.6c2.2 1.6 4.8 2 7.4 1.4M25.6 46.4c2.4 1.2 4.8 1.4 7.4.6M29.6 41.6c2.2 1 4.6 1 7-.2M33.2 36c2 .6 4.2.4 6.2-.8M36.2 29.8c1.8.4 3.6 0 5.2-1.2M38.6 23.6c1.4.2 2.8-.2 4-1.2" />
    </Ink>
  </Svg>
);

/** Empty state: an empty pot; the watering can tips and one sprout grows. */
export const PottingScene = ({ className }: DoodleProps) => (
  <Svg className={className} viewBox="0 0 220 170">
    <Ink>
      <path d="M12 151c40-1.6 80 1.2 118-.4 34-1.4 58 1 78-.2" />
    </Ink>
    {/* the pot */}
    <Wash>
      <path fill={CLAY} d="M78 104.6c18-2.4 46-2.6 64 .2l-6.6 44.4c-14.8 2.2-36.4 2.2-50.6-.2z" />
      <path fill="#8A6A50" d="M84 106c14-1.6 38-1.8 52 .2-1 3.6-2 4.8-26 5-22 .2-25-1.4-26-5.2z" />
    </Wash>
    <Ink>
      <path d="M78.4 104.4c18-2.4 46.2-2.6 64.2.2l-6.8 44.6c-14.6 2.2-36.6 2.2-50.6-.2z" />
      <path d="M75.6 96.6c22-2.6 47.6-2.8 70 .2l-.4 7.8c-22.6-2.8-46.8-2.6-69.4.2z" />
      <path d="M90 128.4c8-1 22-1.2 30 0" strokeDasharray="2 3" />
    </Ink>
    {/* the sprout (grows in CSS) */}
    <g className="jm-scene-drop">
      <Wash>
        <path fill={SAGE} d="M109.6 84c-7.4.6-12.8-3.4-14-9.4 6.6-.6 11.8 3.4 14 9.4z" />
        <path fill={LEAF} d="M111.6 80.6c5.6-2.8 11.4-2 14.6 2.6-5.4 2.6-11.2 1.6-14.6-2.6z" />
      </Wash>
      <Ink>
        <Stem d="M110.6 104.4c-.8-8.6-.6-16.4.4-24.6" />
        <path d="M110 84c-7 .6-12.2-3.2-13.4-9 6.2-.6 11.2 3.2 13.4 9z" />
        <path d="M111.4 80.4c5.4-2.6 11-1.8 14 2.6-5.2 2.4-10.8 1.6-14-2.6z" />
      </Ink>
    </g>
    {/* the watering can, tipped */}
    <g transform="translate(140 30) rotate(-18 30 30) scale(1.05)">
      <WateringCan />
    </g>
    <Ink>
      <path d="M138.4 62.4l-3 6.4M134 66.4l-3.6 5.8M141.8 66l-2.4 6.2" strokeWidth={1.1} />
    </Ink>
    {/* a pressed flower in the corner */}
    <g transform="translate(18 104) scale(.7)">
      <PressedFlower />
    </g>
  </Svg>
);

const PIECES: Record<Exclude<ArtSlot, "empty">, React.ComponentType<DoodleProps>> = {
  header: PressedFlower,
  "sidebar-foot": Sprig,
  login: Tulip,
  celebrate: PressedFlower,
};

export default function GardenJournalArt({ slot, className }: { slot: ArtSlot; className?: string }) {
  if (slot === "empty") {
    return (
      <span className="mb-1 flex flex-col items-center">
        <PottingScene className={className} />
        <span className="jm-aside" aria-hidden>nothing planted yet</span>
      </span>
    );
  }
  const Piece = PIECES[slot];
  return <Piece className={className} />;
}

export const GARDEN_JOURNAL_SET = { Sprig, Tulip, SeedPacket, WateringCan, Snail, PressedFlower, Fern, PottingScene };
