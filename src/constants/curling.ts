export type Team = 'red' | 'yellow';
export type TurnDirection = 'cw' | 'ccw';
export type GameMode = 'ai' | 'local2p' | 'practice';
export type AIDifficulty = 'easy' | 'pro' | 'olympic';
export type GraphicsQuality = 'ultra' | 'high' | 'performance';
export type AimGuideMode = 'standard' | 'assisted';

export const SHEET_LENGTH = 45.72; // z in [-22.86, +22.86]
export const HALF_SHEET_LENGTH = SHEET_LENGTH / 2; // 22.86
export const SHEET_WIDTH = 4.75; // x in [-2.375, +2.375]
export const HALF_SHEET_WIDTH = SHEET_WIDTH / 2; // 2.375

// Official WCF coordinate anchors (delivering toward -Z)
export const HACK_Z = 21.03;
export const FAR_HACK_Z = -21.03;
export const BACK_LINE_Z = 19.20;
export const FAR_BACK_LINE_Z = -19.20;
export const TEE_LINE_Z = 17.37;
export const FAR_TEE_LINE_Z = -17.37;
export const HOG_LINE_Z = 10.97;
export const FAR_HOG_LINE_Z = -10.97;
export const RELEASE_Z = 11.45; // Clean release just ahead of near hog line

// House ring radii (meters)
export const HOUSE_R_12FT = 1.829;
export const HOUSE_R_8FT = 1.219;
export const HOUSE_R_4FT = 0.610;
export const HOUSE_R_BUTTON = 0.152;

// Official WCF curling stone specs
export const STONE_RADIUS = 0.1455;
export const STONE_HEIGHT = 0.114;
export const STONE_MASS = 19.1;

// Calibrated delivery speed bounds (m/s)
export const MIN_SPEED = 4.45;
export const DRAW_BUTTON_SPEED = 5.48;
export const MAX_SPEED = 8.60;

// Spin magnitude (rad/s) applied cleanly at release
export const DEFAULT_SPIN_OMEGA = 2.25;

// Max lateral aim offset at the far tee line
export const MAX_AIM_X = 2.05;

export interface WeightZone {
  id: string;
  label: string;
  speed: number;
  shortLabel: string;
}

export const WEIGHT_ZONES: WeightZone[] = [
  { id: 'guard', label: 'Guard', shortLabel: 'GRD', speed: 4.92 },
  { id: 'draw', label: 'Button Draw', shortLabel: 'DRAW', speed: DRAW_BUTTON_SPEED },
  { id: 'back', label: 'Back House', shortLabel: 'BACK', speed: 5.78 },
  { id: 'hack', label: 'Hack Weight', shortLabel: 'HACK', speed: 6.32 },
  { id: 'takeout', label: 'Takeout', shortLabel: 'TAKE', speed: 7.35 },
  { id: 'peel', label: 'Peel', shortLabel: 'PEEL', speed: 8.35 },
];

export const TEAM_DISPLAY: Record<
  Team,
  { name: string; primaryHex: string; accentHex: string; badgeText: string }
> = {
  red: {
    name: 'TEAM RED',
    primaryHex: '#c81d25',
    accentHex: '#ff5260',
    badgeText: 'RED',
  },
  yellow: {
    name: 'TEAM GOLD',
    primaryHex: '#e5a912',
    accentHex: '#ffd147',
    badgeText: 'GOLD',
  },
};
