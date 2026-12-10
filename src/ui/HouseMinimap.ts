import {
  FAR_BACK_LINE_Z,
  FAR_HOG_LINE_Z,
  FAR_TEE_LINE_Z,
  HALF_SHEET_WIDTH,
  HOUSE_R_12FT,
  HOUSE_R_4FT,
  HOUSE_R_8FT,
  HOUSE_R_BUTTON,
  STONE_RADIUS,
} from '../constants/curling';
import { StoneBody } from '../physics/CurlingPhysics';

export class HouseMinimap {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;

  // World region mapped: x in [-2.375, +2.375], z in [-19.65, -10.85]
  private readonly minX = -HALF_SHEET_WIDTH;
  private readonly maxX = HALF_SHEET_WIDTH;
  private readonly minZ = FAR_BACK_LINE_Z - 0.55;
  private readonly maxZ = FAR_HOG_LINE_Z + 0.15;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = 146;
    const h = 196;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    this.ctx = canvas.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
  }

  public render(
    stones: StoneBody[],
    scoringStoneIds: string[],
    targetX: number | null
  ): void {
    const W = 146;
    const H = 196;
    const ctx = this.ctx;

    const toPxX = (x: number) => ((x - this.minX) / (this.maxX - this.minX)) * W;
    const toPxY = (z: number) => ((z - this.minZ) / (this.maxZ - this.minZ)) * H;
    const scaleR = W / (this.maxX - this.minX);

    // Glacial ice canvas base
    ctx.fillStyle = '#e7f0f8';
    ctx.fillRect(0, 0, W, H);

    const cx = toPxX(0);
    const cy = toPxY(FAR_TEE_LINE_Z);

    // House rings
    const drawCircle = (rMeters: number, fill: string) => {
      ctx.beginPath();
      ctx.arc(cx, cy, rMeters * scaleR, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    };
    drawCircle(HOUSE_R_12FT, '#164b9a');
    drawCircle(HOUSE_R_8FT, '#f1f7fc');
    drawCircle(HOUSE_R_4FT, '#c81d25');
    drawCircle(HOUSE_R_BUTTON, '#ffffff');

    // Lines
    ctx.strokeStyle = 'rgba(20, 36, 58, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    // Center line
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, H);
    // Tee line
    ctx.moveTo(0, cy);
    ctx.lineTo(W, cy);
    // Back line
    const backY = toPxY(FAR_BACK_LINE_Z);
    ctx.moveTo(0, backY);
    ctx.lineTo(W, backY);
    ctx.stroke();

    // Hog line
    const hogY = toPxY(FAR_HOG_LINE_Z);
    ctx.fillStyle = '#c81d25';
    ctx.fillRect(0, hogY - 1.5, W, 3);

    // Target aim crosshairs
    if (targetX !== null) {
      const tx = toPxX(targetX);
      ctx.strokeStyle = '#0ea5e9';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(tx - 5, cy - 5);
      ctx.lineTo(tx + 5, cy + 5);
      ctx.moveTo(tx + 5, cy - 5);
      ctx.lineTo(tx - 5, cy + 5);
      ctx.stroke();
    }

    // Stones in play
    const scoringSet = new Set(scoringStoneIds);
    const rPx = Math.max(4, STONE_RADIUS * scaleR);

    for (const s of stones) {
      if (!s.inPlay) continue;
      if (s.z > this.maxZ + 0.5 || s.z < this.minZ - 0.5) continue;

      const sx = toPxX(s.x);
      const sy = toPxY(s.z);

      if (scoringSet.has(s.id)) {
        ctx.beginPath();
        ctx.arc(sx, sy, rPx + 2.4, 0, Math.PI * 2);
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      // Granite rim
      ctx.beginPath();
      ctx.arc(sx, sy, rPx, 0, Math.PI * 2);
      ctx.fillStyle = '#475569';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Team handle color center
      ctx.beginPath();
      ctx.arc(sx, sy, rPx * 0.62, 0, Math.PI * 2);
      ctx.fillStyle = s.team === 'red' ? '#dc2626' : '#eab308';
      ctx.fill();
    }
  }
}
