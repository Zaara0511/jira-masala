"use client";

/**
 * Scrapbook Archive artwork: original inline SVGs, drawn as one set.
 *
 * Style: cut paper. Flat colour shapes with a thin cream edge (the white core
 * of torn or scissor-cut paper) and a small, soft drop shadow, as if each
 * piece lies on a dark desk. Edges are slightly irregular; nothing is a
 * perfect circle.
 */

import { useId } from "react";

import type { ArtSlot } from "../theme-art";

const CREAM = "#F3EAD7";
const TOMATO = "#E8705A";
const MUSTARD = "#F0D77B";
const DUSTY = "#8FA7D6";
const PINK = "#F2A7B5";
const KRAFT = "#C9A57A";
const MOSS = "#8DBB7F";
const INKDARK = "#2A211C";

interface DoodleProps {
  className?: string;
}

/** Each piece gets its own shadow filter id (several can be on one page). */
function useShadow() {
  const id = `jm-paper-${useId().replace(/:/g, "")}`;
  const def = (
    <defs>
      <filter id={id} x="-20%" y="-20%" width="140%" height="150%">
        <feDropShadow dx="1.2" dy="2" stdDeviation="1.1" floodColor="#000" floodOpacity="0.5" />
      </filter>
    </defs>
  );
  return { def, filter: `url(#${id})` };
}

const Svg = ({ className, children, viewBox = "0 0 64 64" }: { className?: string; children: React.ReactNode; viewBox?: string }) => {
  const [, , w, h] = viewBox.split(" ");
  return (
    <svg viewBox={viewBox} width={w} height={h} className={className} aria-hidden focusable="false">
      {children}
    </svg>
  );
};

/** A cut-paper shape: colour fill with a cream edge. */
const Paper = ({ d, fill, edge = 1.4 }: { d: string; fill: string; edge?: number }) => (
  <path d={d} fill={fill} stroke={CREAM} strokeWidth={edge} strokeLinejoin="round" />
);

export const PostageStamp = ({ className }: DoodleProps) => {
  const { def, filter } = useShadow();
  // Perforations: small bites along each edge, slightly uneven.
  const bites: string[] = [];
  for (let i = 0; i < 7; i++) {
    const x = 14.6 + i * 5.6;
    bites.push(`M${x} 11.4a1.5 1.5 0 0 0 3 0`, `M${x + 0.3} 52.6a1.5 1.5 0 0 1 3 0`);
  }
  for (let i = 0; i < 7; i++) {
    const y = 14.6 + i * 5.6;
    bites.push(`M11.4 ${y}a1.5 1.5 0 0 1 0 3`, `M52.6 ${y + 0.4}a1.5 1.5 0 0 0 0 3`);
  }
  return (
    <Svg className={className}>
      {def}
      <g filter={filter} transform="rotate(-5 32 32)">
        <path d="M11.4 11.4h41.2v41.2H11.4z" fill={CREAM} />
        <path d={bites.join("")} fill={INKDARK} />
        <path d="M16.2 16.4h31.6v31.2H16.2z" fill={DUSTY} />
        <path d="M16.2 41.4c5-6.4 9-9.2 13-8.4 3.4.8 5.4 3.6 8.6 3.2 3.2-.4 5.6-3 10-6.6v18H16.2z" fill={MOSS} />
        <path d="M35.4 24.6c.2-2.6 2.4-4.4 4.8-4.2 2.6.2 4.2 2.4 4 4.8-.2 2.4-2.4 4.2-4.8 4-2.4-.2-4.2-2.2-4-4.6z" fill={MUSTARD} />
      </g>
    </Svg>
  );
};

export const TapeStrip = ({ className }: DoodleProps) => (
  <Svg className={className}>
    <g transform="rotate(-24 32 32)">
      <path
        d="M8 24.4l2.2-1.6 1.8 1.4 2-1.6 1.6 1.4 1.8-1.2h30.8l1.8 1.4 2-1.6 1.6 1.6 2-1.4 2.4 1.2v15.2l-2.2 1.6-1.8-1.4-2 1.6-1.6-1.4-1.8 1.2H17.4l-1.8-1.4-2 1.6-1.6-1.6-2 1.4L8 39.6z"
        fill="#F1E2AE"
        opacity={0.88}
      />
      <path d="M14 28.6h36M14 34.8h36" stroke={CREAM} strokeOpacity={0.35} strokeWidth={0.8} />
    </g>
  </Svg>
);

export const TicketStub = ({ className }: DoodleProps) => {
  const { def, filter } = useShadow();
  return (
    <Svg className={className}>
      {def}
      <g filter={filter} transform="rotate(8 32 32)">
        <Paper
          fill={TOMATO}
          d="M9.6 19.4h44.8v8.2c-2.6.2-4.4 2-4.4 4.4s1.8 4.2 4.4 4.4v8.2H9.6v-8.2c2.6-.2 4.4-2 4.4-4.4s-1.8-4.2-4.4-4.4z"
        />
        <path d="M40.4 21.4v21.2" stroke={CREAM} strokeWidth={1.2} strokeDasharray="1.6 2" />
        <path d="M16.4 27.6h17.8M16.4 32h12.6M16.4 36.4h15.4" stroke={INKDARK} strokeWidth={1.6} strokeLinecap="round" />
        <path d="M47 29l.9 2 2.2.2-1.7 1.4.6 2.2-2-1.2-1.9 1.2.5-2.2-1.7-1.4 2.2-.2z" fill={MUSTARD} />
      </g>
    </Svg>
  );
};

export const PaperStar = ({ className }: DoodleProps) => {
  const { def, filter } = useShadow();
  return (
    <Svg className={className}>
      {def}
      <g filter={filter}>
        <Paper
          fill={MUSTARD}
          edge={1.6}
          d="M32.6 8.6l6.2 14.6 15.8 1.2-12.2 10.4 4 15.6-13.8-8.6-13.4 8.8 3.6-15.8-12-10.2 15.8-1.4z"
        />
        <path d="M32.6 8.6l-.4 23.4 22.4-7.6M32.2 32l13.8 17.4M32.2 32l-13.6 17.8M32.2 32L9.8 24.6" stroke={KRAFT} strokeWidth={0.8} strokeOpacity={0.7} fill="none" />
      </g>
    </Svg>
  );
};

export const Envelope = ({ className }: DoodleProps) => {
  const { def, filter } = useShadow();
  return (
    <Svg className={className}>
      {def}
      <g filter={filter} transform="rotate(-4 32 32)">
        <Paper fill={PINK} d="M8.4 18.6l47.4-.8.6 29.8-47.6.8z" />
        <path d="M8.6 19l23.8 17.2 23.4-18" fill="none" stroke={CREAM} strokeWidth={1.4} strokeLinejoin="round" />
        <path d="M8.8 47.8l17.4-14.4M56.2 47.4L38.6 33.2" fill="none" stroke={CREAM} strokeOpacity={0.7} strokeWidth={1} />
        <path d="M28.6 36.2c.2-2.2 2-3.6 4-3.4 2 .2 3.4 2 3.2 4-.2 2-2 3.4-4 3.2-2-.2-3.4-1.8-3.2-3.8z" fill={TOMATO} />
      </g>
    </Svg>
  );
};

export const SewingButton = ({ className }: DoodleProps) => {
  const { def, filter } = useShadow();
  return (
    <Svg className={className}>
      {def}
      <g filter={filter}>
        <Paper fill={DUSTY} edge={1.6} d="M14.4 32.6c-.4-10 7.4-18.2 17.6-18.4 10-.2 17.8 7.4 17.8 17.2 0 10.2-7.8 18.2-17.8 18.4-9.8.2-17.2-7.4-17.6-17.2z" />
        <path d="M19.6 32.4c-.2-7 5.4-12.8 12.4-12.8 7 0 12.6 5.4 12.6 12.2 0 7-5.6 12.6-12.6 12.8-6.8 0-12.2-5.4-12.4-12.2z" fill="none" stroke={CREAM} strokeOpacity={0.45} strokeWidth={1} />
        <g fill={INKDARK}>
          <path d="M26.6 27.4a2.1 2.1 0 1 0 4.2.1 2.1 2.1 0 0 0-4.2-.1z" />
          <path d="M33.8 27.2a2.1 2.1 0 1 0 4.2.1 2.1 2.1 0 0 0-4.2-.1z" />
          <path d="M26.8 34.8a2.1 2.1 0 1 0 4.2.1 2.1 2.1 0 0 0-4.2-.1z" />
          <path d="M34 34.6a2.1 2.1 0 1 0 4.2.1 2.1 2.1 0 0 0-4.2-.1z" />
        </g>
        <path d="M28.8 27.6l7.2 7M36 27.4l-7.2 7.6" stroke={TOMATO} strokeWidth={1.6} strokeLinecap="round" />
      </g>
    </Svg>
  );
};

export const Polaroid = ({ className }: DoodleProps) => {
  const { def, filter } = useShadow();
  return (
    <Svg className={className}>
      {def}
      <g filter={filter} transform="rotate(6 32 32)">
        <path d="M13.6 9.6l37.2.4-.6 45.2-37.2-.4z" fill={CREAM} />
        <path d="M17.4 13.6l29.4.2-.2 29.2-29.4-.2z" fill="#3A4A66" />
        <path d="M17.4 34.8c6-4.6 10.6-6.2 15.2-4.4 4.6 1.6 8.6 1 14-2.6v15.2l-29.4-.2z" fill={KRAFT} />
        <path d="M34.6 22c.2-2.2 2-3.8 4.2-3.6 2.2.2 3.8 2 3.6 4.2-.2 2.2-2 3.8-4.2 3.6-2.2-.2-3.8-2-3.6-4.2z" fill={MUSTARD} />
        <path d="M21 49.4c3.4-1.4 7.6-1.8 11.4-1" stroke={INKDARK} strokeOpacity={0.5} strokeWidth={1.2} strokeLinecap="round" fill="none" />
      </g>
    </Svg>
  );
};

/** Empty state: an open envelope; a ticket stub slides into it. */
export const EnvelopeScene = ({ className }: DoodleProps) => {
  const { def, filter } = useShadow();
  return (
    <Svg className={className} viewBox="0 0 220 170">
      {def}
      {/* back of the envelope and the open flap */}
      <g filter={filter}>
        <path d="M54.6 72.4l110.8-1.6 1.2 72.4-111.4 1.8z" fill="#C98E9A" stroke={CREAM} strokeWidth={1.4} strokeLinejoin="round" />
        <path d="M54.6 72.4l55.8-42.8 55 41.2" fill="#B97D8A" stroke={CREAM} strokeWidth={1.4} strokeLinejoin="round" />
      </g>
      {/* the ticket that slides in (animated in CSS) */}
      <g className="jm-scene-drop">
        <g transform="translate(78 44) rotate(-6 32 32)">
          <path
            d="M2 19.4h60v8.2c-2.6.2-4.4 2-4.4 4.4s1.8 4.2 4.4 4.4v8.2H2v-8.2c2.6-.2 4.4-2 4.4-4.4S4.6 27.8 2 27.6z"
            fill={TOMATO}
            stroke={CREAM}
            strokeWidth={1.4}
          />
          <path d="M46 21.4v21.2" stroke={CREAM} strokeWidth={1.2} strokeDasharray="1.6 2" />
          <path d="M10 28h26M10 33h18" stroke={INKDARK} strokeWidth={1.8} strokeLinecap="round" />
        </g>
      </g>
      {/* front pocket of the envelope */}
      <g filter={filter}>
        <path d="M55.2 98.6l55.6 22.2 55.6-23.4 .2 45.8-111.2 1.8z" fill={PINK} stroke={CREAM} strokeWidth={1.4} strokeLinejoin="round" />
      </g>
      {/* a paper star and a strip of tape on the desk */}
      <g transform="translate(160 106) scale(.62)">
        <PaperStar />
      </g>
      <g transform="translate(18 112) scale(.7)">
        <TapeStrip />
      </g>
    </Svg>
  );
};

const PIECES: Record<Exclude<ArtSlot, "empty">, React.ComponentType<DoodleProps>> = {
  header: PostageStamp,
  "sidebar-foot": TicketStub,
  login: Polaroid,
  celebrate: PostageStamp,
};

export default function ScrapbookArchiveArt({ slot, className }: { slot: ArtSlot; className?: string }) {
  if (slot === "empty") {
    return (
      <span className="mb-1 flex flex-col items-center">
        <EnvelopeScene className={className} />
        <span className="jm-aside" aria-hidden>nothing kept here yet</span>
      </span>
    );
  }
  const Piece = PIECES[slot];
  return <Piece className={className} />;
}

export const SCRAPBOOK_ARCHIVE_SET = { PostageStamp, TapeStrip, TicketStub, PaperStar, Envelope, SewingButton, Polaroid, EnvelopeScene };
