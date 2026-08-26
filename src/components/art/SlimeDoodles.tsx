import React, { useId } from 'react';

/**
 * Chibi slime doodle art set.
 *
 * Hand-authored SVG doodles (no raster assets) drawn in the Cybernetic
 * Bio-Vault palette: Bio-Green #22c55e, Cyber-Cyan #06b6d4, tinted slate
 * neutrals. Each variant depicts a state the product actually renders:
 * error, empty, milestone, loading — art in service of UX, not decoration.
 *
 * Flat shapes, rounded chibi proportions (big blob, stubby arms, blush),
 * consistent 2px stroke so the family reads as one artist's pen.
 */

export type SlimeDoodleVariant = 'wave' | 'glitch' | 'sleep' | 'party' | 'think' | 'vault';

export interface SlimeDoodleProps {
  variant: SlimeDoodleVariant;
  /** Rendered width/height in px (SVG stays square). */
  size?: number;
  className?: string;
  title?: string;
}

const STROKE = 'rgba(2, 6, 23, 0.55)'; // Deep Bio-Slate ink
const BODY = '#22c55e'; // Bio-Green
const BODY_DEEP = '#16a34a';
const BODY_DARK = '#15803d';
const CYAN = '#06b6d4'; // Cyber-Cyan
const SLATE = '#334155';
const SLATE_LIGHT = '#94a3b8';
const GLOSS = 'rgba(226, 232, 240, 0.38)'; // Active Slate gloss (no pure white)
const BLUSH = 'rgba(2, 6, 23, 0.16)';
const RED = '#f87171';
const AMBER = '#fbbf24';

/* ------------------------------- wave ------------------------------- */
/* Hatchling greeting: one nub-arm raised, happy closed eyes, orbit sparks. */
const WaveDoodle: React.FC = () => (
  <svg viewBox="0 0 120 120" role="presentation">
    {/* orbit sparks */}
    <circle cx="24" cy="34" r="2.4" fill={CYAN} opacity="0.7" />
    <circle cx="98" cy="26" r="1.8" fill={CYAN} opacity="0.55" />
    <path d="M17 55 l3 4 M20 55 l-3 4" stroke={CYAN} strokeWidth="1.6" strokeLinecap="round" opacity="0.7" />
    <path d="M101 60 l3 4 M104 60 l-3 4" stroke={BODY} strokeWidth="1.6" strokeLinecap="round" opacity="0.8" />
    {/* body */}
    <path
      d="M60 26c20 0 32 15 32 34 0 20-13 32-32 32S28 80 28 60c0-19 12-34 32-34z"
      fill={BODY}
      stroke={STROKE}
      strokeWidth="2"
    />
    {/* waving arm */}
    <path d="M88 44c6-4 12-9 14-16" fill="none" stroke={BODY} strokeWidth="7" strokeLinecap="round" />
    <path d="M88 44c6-4 12-9 14-16" fill="none" stroke={STROKE} strokeWidth="9" strokeLinecap="round" opacity="0.18" />
    {/* resting arm */}
    <path d="M31 66c-5 2-9 6-10 11" fill="none" stroke={BODY} strokeWidth="7" strokeLinecap="round" />
    {/* drip crown */}
    <path d="M50 27c1-5 4-7 6-7 1 4 2 5 4 6 2-4 5-6 8-5 0 4 1 6 2 7" fill={BODY_DEEP} stroke={STROKE} strokeWidth="1.6" />
    {/* gloss */}
    <ellipse cx="46" cy="44" rx="7" ry="10" fill={GLOSS} transform="rotate(-18 46 44)" />
    {/* happy closed eyes */}
    <path d="M44 60q5-6 10 0" fill="none" stroke={STROKE} strokeWidth="2.4" strokeLinecap="round" />
    <path d="M68 60q5-6 10 0" fill="none" stroke={STROKE} strokeWidth="2.4" strokeLinecap="round" />
    {/* open smile */}
    <path d="M55 71q6 6 12 0" fill="none" stroke={STROKE} strokeWidth="2.4" strokeLinecap="round" />
    {/* blush */}
    <ellipse cx="40" cy="70" rx="4.4" ry="2.6" fill={BLUSH} />
    <ellipse cx="82" cy="70" rx="4.4" ry="2.6" fill={BLUSH} />
  </svg>
);

/* ------------------------------- glitch ------------------------------ */
/* Corrupted slime for failed responses: sliced body, X eyes, static bars. */
const GlitchDoodle: React.FC = () => {
  // Unique per instance: several error bubbles can render at once and
  // duplicate SVG ids would cross-link their clip paths.
  const bandId = `slime-glitch-band-${useId()}`;
  return (
  <svg viewBox="0 0 120 120" role="presentation">
    {/* static bars */}
    <rect x="10" y="40" width="10" height="3" rx="1.5" fill={RED} opacity="0.75" />
    <rect x="6" y="50" width="14" height="3" rx="1.5" fill={CYAN} opacity="0.6" />
    <rect x="100" y="62" width="12" height="3" rx="1.5" fill={RED} opacity="0.6" />
    <rect x="104" y="72" width="8" height="3" rx="1.5" fill={CYAN} opacity="0.75" />
    {/* body — sickly tint */}
    <path
      d="M60 26c20 0 32 15 32 34 0 20-13 32-32 32S28 80 28 60c0-19 12-34 32-34z"
      fill={BODY_DEEP}
      stroke={STROKE}
      strokeWidth="2"
    />
    {/* glitch slice: mid band shifted, duplicated edges */}
    <g>
      <clipPath id={bandId}>
        <rect x="24" y="56" width="72" height="12" />
      </clipPath>
      <g clipPath={`url(#${bandId})`}>
        <path
          d="M66 26c20 0 32 15 32 34 0 20-13 32-32 32S34 80 34 60c0-19 12-34 32-34z"
          fill={CYAN}
          opacity="0.5"
        />
        <rect x="24" y="57" width="72" height="2" fill={RED} opacity="0.5" />
      </g>
    </g>
    {/* drooping arms */}
    <path d="M30 74c-5 3-8 8-8 13" fill="none" stroke={BODY_DEEP} strokeWidth="7" strokeLinecap="round" />
    <path d="M90 74c5 3 8 8 8 13" fill="none" stroke={BODY_DEEP} strokeWidth="7" strokeLinecap="round" />
    {/* X X eyes */}
    <g stroke={STROKE} strokeWidth="2.4" strokeLinecap="round">
      <path d="M42 56l8 8M50 56l-8 8" />
      <path d="M70 56l8 8M78 56l-8 8" />
    </g>
    {/* wobbly sad mouth */}
    <path d="M53 76q4-4 7 0q4 4 7 0" fill="none" stroke={STROKE} strokeWidth="2.2" strokeLinecap="round" />
    {/* sweat drop */}
    <path d="M88 38c0 3-2 4-3.4 4-1.6 0-3.2-1.4-3.2-3.2 0-1.8 3-5.4 3.4-6 .4.8 3.2 3.4 3.2 5.2z" fill={CYAN} opacity="0.85" />
  </svg>
  );
};

/* ------------------------------- sleep ------------------------------- */
/* Low-power bio-stasis: melted puddle, closed eyes, drifting z's. */
const SleepDoodle: React.FC = () => (
  <svg viewBox="0 0 120 120" role="presentation">
    {/* z's */}
    <text x="86" y="34" fontSize="13" fontWeight="700" fill={CYAN} fontFamily="ui-monospace, monospace" opacity="0.9">z</text>
    <text x="96" y="22" fontSize="10" fontWeight="700" fill={CYAN} fontFamily="ui-monospace, monospace" opacity="0.6">z</text>
    {/* puddle base */}
    <ellipse cx="60" cy="90" rx="38" ry="8" fill={BODY_DARK} opacity="0.35" />
    {/* melted body */}
    <path
      d="M32 82c-4-18 4-40 28-40s32 22 28 40c-2 6-10 8-28 8s-26-2-28-8z"
      fill={BODY}
      stroke={STROKE}
      strokeWidth="2"
    />
    {/* gloss */}
    <ellipse cx="47" cy="56" rx="6" ry="8" fill={GLOSS} transform="rotate(-15 47 56)" />
    {/* peacefully closed eyes */}
    <path d="M44 66q5 5 10 0" fill="none" stroke={STROKE} strokeWidth="2.4" strokeLinecap="round" />
    <path d="M68 66q5 5 10 0" fill="none" stroke={STROKE} strokeWidth="2.4" strokeLinecap="round" />
    {/* tiny snooze mouth */}
    <circle cx="61" cy="76" r="2.2" fill={STROKE} />
    {/* nub feet poking out of puddle */}
    <path d="M48 90c0 3-1 5-3 6" fill="none" stroke={BODY_DARK} strokeWidth="6" strokeLinecap="round" />
    <path d="M74 90c0 3 1 5 3 6" fill="none" stroke={BODY_DARK} strokeWidth="6" strokeLinecap="round" />
  </svg>
);

/* ------------------------------- party ------------------------------- */
/* Evolution milestone: crowned slime mid-confetti burst. */
const PartyDoodle: React.FC = () => (
  <svg viewBox="0 0 120 120" role="presentation">
    {/* confetti */}
    <rect x="20" y="26" width="6" height="3" rx="1.5" fill={AMBER} transform="rotate(-24 23 27)" />
    <rect x="94" y="20" width="6" height="3" rx="1.5" fill={CYAN} transform="rotate(30 97 21)" />
    <rect x="14" y="60" width="6" height="3" rx="1.5" fill={CYAN} transform="rotate(58 17 61)" />
    <circle cx="32" cy="16" r="2.2" fill={AMBER} />
    <circle cx="90" cy="42" r="2" fill={BODY} />
    <circle cx="104" cy="66" r="2.4" fill={AMBER} opacity="0.8" />
    <path d="M6 40l3 3M9 40l-3 3" stroke={AMBER} strokeWidth="1.6" strokeLinecap="round" />
    {/* body (slight excited squash) */}
    <path
      d="M60 28c21 0 33 14 33 32 0 20-14 32-33 32S27 80 27 60c0-18 12-32 33-32z"
      fill={BODY}
      stroke={STROKE}
      strokeWidth="2"
    />
    {/* raised both arms */}
    <path d="M30 50c-6-3-10-8-11-14" fill="none" stroke={BODY} strokeWidth="7" strokeLinecap="round" />
    <path d="M90 50c6-3 10-8 11-14" fill="none" stroke={BODY} strokeWidth="7" strokeLinecap="round" />
    {/* crown */}
    <path d="M46 28l3-13 8 8 6-12 6 12 8-8 3 13z" fill={AMBER} stroke={STROKE} strokeWidth="1.8" strokeLinejoin="round" />
    <circle cx="60" cy="20" r="2" fill={BODY_DEEP} />
    {/* gloss */}
    <ellipse cx="46" cy="46" rx="6.6" ry="9" fill={GLOSS} transform="rotate(-16 46 46)" />
    {/* sparkly open eyes */}
    <circle cx="49" cy="62" r="4" fill={STROKE} />
    <circle cx="71" cy="62" r="4" fill={STROKE} />
    <circle cx="50.4" cy="60.6" r="1.2" fill={GLOSS} />
    <circle cx="72.4" cy="60.6" r="1.2" fill={GLOSS} />
    {/* big open joyful mouth */}
    <path d="M52 72q8 10 16 0z" fill={STROKE} />
    {/* blush */}
    <ellipse cx="40" cy="71" rx="4.4" ry="2.6" fill={BLUSH} />
    <ellipse cx="80" cy="71" rx="4.4" ry="2.6" fill={BLUSH} />
  </svg>
);

/* ------------------------------- think ------------------------------- */
/* Compact turn-thinking doodle: thought trail rising to a dot bubble. */
const ThinkDoodle: React.FC = () => (
  <svg viewBox="0 0 120 120" role="presentation">
    {/* thought trail */}
    <circle cx="86" cy="34" r="3" fill={SLATE} opacity="0.7" />
    <circle cx="96" cy="24" r="4.6" fill={SLATE} opacity="0.8" />
    {/* body slightly leaning */}
    <path
      d="M58 32c20 0 33 14 33 33 0 19-14 31-33 31S25 84 25 65c0-19 13-33 33-33z"
      fill={BODY}
      stroke={STROKE}
      strokeWidth="2"
    />
    {/* chin rest arm */}
    <path d="M34 62c-5 2-8 6-9 11" fill="none" stroke={BODY} strokeWidth="7" strokeLinecap="round" />
    {/* gloss */}
    <ellipse cx="44" cy="48" rx="6" ry="9" fill={GLOSS} transform="rotate(-14 44 48)" />
    {/* looking-up eyes */}
    <circle cx="48" cy="62" r="3.6" fill={STROKE} />
    <circle cx="70" cy="62" r="3.6" fill={STROKE} />
    <circle cx="49.2" cy="60.6" r="1.2" fill={GLOSS} />
    <circle cx="71.2" cy="60.6" r="1.2" fill={GLOSS} />
    {/* small o mouth */}
    <circle cx="60" cy="73" r="2.6" fill="none" stroke={STROKE} strokeWidth="2.2" />
    {/* blush */}
    <ellipse cx="38" cy="70" rx="4" ry="2.4" fill={BLUSH} />
    <ellipse cx="80" cy="70" rx="4" ry="2.4" fill={BLUSH} />
  </svg>
);

/* ------------------------------- vault ------------------------------- */
/* Memory-vault keeper: slime guarding a sealed data vault. */
const VaultDoodle: React.FC = () => (
  <svg viewBox="0 0 120 120" role="presentation">
    {/* vault cube */}
    <rect x="62" y="52" width="40" height="36" rx="7" fill={SLATE} stroke={STROKE} strokeWidth="2" />
    <rect x="68" y="58" width="28" height="24" rx="4" fill="none" stroke={SLATE_LIGHT} strokeWidth="1.6" opacity="0.6" />
    {/* keyhole */}
    <circle cx="82" cy="67" r="3.4" fill={CYAN} />
    <rect x="80.8" y="68" width="2.4" height="7" rx="1.2" fill={CYAN} />
    {/* status dot on vault */}
    <circle cx="95" cy="57" r="1.8" fill={BODY} />
    {/* hugging arm over vault */}
    <path d="M66 62c-3 6-3 12 0 17" fill="none" stroke={BODY} strokeWidth="7" strokeLinecap="round" />
    {/* body peeking from left */}
    <path
      d="M42 34c18 0 29 13 29 30 0 18-12 30-30 30S12 82 12 64c0-17 12-30 30-30z"
      fill={BODY}
      stroke={STROKE}
      strokeWidth="2"
    />
    {/* second arm braced on vault edge */}
    <path d="M58 58c4 0 8 1 11 3" fill="none" stroke={BODY} strokeWidth="7" strokeLinecap="round" />
    {/* gloss */}
    <ellipse cx="28" cy="50" rx="5.6" ry="8" fill={GLOSS} transform="rotate(-14 28 50)" />
    {/* content closed eyes */}
    <path d="M26 64q4-5 8 0" fill="none" stroke={STROKE} strokeWidth="2.2" strokeLinecap="round" />
    <path d="M44 64q4-5 8 0" fill="none" stroke={STROKE} strokeWidth="2.2" strokeLinecap="round" />
    {/* gentle smile */}
    <path d="M34 74q4 4 8 0" fill="none" stroke={STROKE} strokeWidth="2.2" strokeLinecap="round" />
    {/* blush */}
    <ellipse cx="22" cy="72" rx="3.6" ry="2.2" fill={BLUSH} />
  </svg>
);

const VARIANTS: Record<SlimeDoodleVariant, React.FC> = {
  wave: WaveDoodle,
  glitch: GlitchDoodle,
  sleep: SleepDoodle,
  party: PartyDoodle,
  think: ThinkDoodle,
  vault: VaultDoodle,
};

export const SlimeDoodle: React.FC<SlimeDoodleProps> = ({ variant, size = 64, className = '', title }) => {
  const Art = VARIANTS[variant] || VARIANTS.wave;
  return (
    <div
      className={`shrink-0 select-none pointer-events-none ${className}`}
      style={{ width: size, height: size }}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      {...(title ? { title } : {})}
    >
      <Art />
    </div>
  );
};

export default SlimeDoodle;
