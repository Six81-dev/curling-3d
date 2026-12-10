import {
  DEFAULT_SPIN_OMEGA,
  FAR_BACK_LINE_Z,
  FAR_HOG_LINE_Z,
  HALF_SHEET_WIDTH,
  STONE_RADIUS,
  TurnDirection,
} from '../constants/curling';

export type OutOfPlayReason = 'sideboard' | 'backline' | 'hogline' | 'fgz';

export interface StoneBody {
  id: string;
  team: 'red' | 'yellow';
  x: number;
  z: number;
  vx: number;
  vz: number;
  angle: number;
  omega: number; // < 0 is CW (curls +X), > 0 is CCW (curls -X)
  inPlay: boolean;
  hasCrossedFarHog: boolean;
  hasHitStone: boolean;
  wasInFGZ: boolean;
  outReason?: OutOfPlayReason;
}

export interface SweepState {
  intensity: number; // 0..1
  bias: number; // -1 (enhance curl) .. +1 (hold line / carve)
  heat: number; // 0..1 ice glaze / stamina efficiency factor
}

export interface CollisionEvent {
  stoneAId: string;
  stoneBId: string;
  x: number;
  z: number;
  impactSpeed: number;
}

export interface TrajectoryPoint {
  x: number;
  z: number;
}

export interface SimulationResult {
  points: TrajectoryPoint[];
  finalStones: StoneBody[];
  collisions: CollisionEvent[];
}

export const FIXED_DT = 1 / 240;

// Calibrated ice friction & curl coefficients
const BASE_FRICTION = 0.498;
const LOW_SPEED_FRICTION_BOOST = 0.082;
const LOW_SPEED_REF = 0.85;
const SWEEP_FRICTION_REDUCTION = 0.29;

const K_CURL = 0.060;
const OMEGA_DAMPING = 0.075;
const STOP_SPEED_EPS = 0.015;

// Granite collision parameters
const RESTITUTION = 0.88;
const GRANITE_MU = 0.085;
const DIAMETER = STONE_RADIUS * 2;
const DIAMETER_SQ = DIAMETER * DIAMETER;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function cloneStones(stones: StoneBody[]): StoneBody[] {
  return stones.map((s) => ({ ...s }));
}

export function createDeliveredStone(
  id: string,
  team: 'red' | 'yellow',
  startX: number,
  startZ: number,
  aimTargetX: number,
  aimTargetZ: number,
  speed: number,
  turn: TurnDirection,
  spinOmega: number = DEFAULT_SPIN_OMEGA
): StoneBody {
  const dx = aimTargetX - startX;
  const dz = aimTargetZ - startZ;
  const dist = Math.hypot(dx, dz) || 1;
  const vx = (dx / dist) * speed;
  const vz = (dz / dist) * speed;
  const omega = turn === 'cw' ? -Math.abs(spinOmega) : Math.abs(spinOmega);

  return {
    id,
    team,
    x: startX,
    z: startZ,
    vx,
    vz,
    angle: 0,
    omega,
    inPlay: true,
    hasCrossedFarHog: startZ < FAR_HOG_LINE_Z - STONE_RADIUS,
    hasHitStone: false,
    wasInFGZ: false,
  };
}

export function isAnyStoneMoving(stones: StoneBody[]): boolean {
  for (let i = 0; i < stones.length; i++) {
    const s = stones[i];
    if (!s.inPlay) continue;
    if (s.vx * s.vx + s.vz * s.vz > STOP_SPEED_EPS * STOP_SPEED_EPS) {
      return true;
    }
  }
  return false;
}

/**
 * Advances all active curling stones by one fixed physics substep (FIXED_DT).
 * Returns collision events generated during this substep.
 */
export function stepPhysicsSubstep(
  stones: StoneBody[],
  activeStoneId: string | null,
  sweep: SweepState,
  dt: number = FIXED_DT
): CollisionEvent[] {
  const collisions: CollisionEvent[] = [];
  const sweepEfficiency = 0.75 + 0.25 * clamp(sweep.heat, 0, 1);
  const sweepFactor = clamp(sweep.intensity, 0, 1) * sweepEfficiency;
  const sweepBias = clamp(sweep.bias, -1, 1);

  // 1. Integrate linear & angular velocities + curl + ice friction
  for (let i = 0; i < stones.length; i++) {
    const s = stones[i];
    if (!s.inPlay) continue;

    const speed = Math.hypot(s.vx, s.vz);
    if (speed > STOP_SPEED_EPS) {
      const ux = s.vx / speed;
      const uz = s.vz / speed;
      // Right-hand perpendicular vector in XZ when looking down from +Y
      const rightX = -uz;
      const rightZ = ux;

      // Curl direction: omega < 0 (CW) curls Right (+1), omega > 0 (CCW) curls Left (-1)
      let curlAccel = 0;
      if (Math.abs(s.omega) > 0.02) {
        const curlSign = s.omega < 0 ? 1 : -1;
        const spinFactor = Math.min(1.25, Math.pow(Math.abs(s.omega) / 2.2, 0.45));
        const speedFactor = 0.45 + 0.95 / (1 + Math.pow(speed / 2.4, 2));

        let sweepCurlMult = 1;
        if (s.id === activeStoneId && sweepFactor > 0.001) {
          // Sweeping straightens path; bias -1 keeps extra curl, +1 carves straighter
          sweepCurlMult = clamp(1 - 0.52 * sweepFactor - 0.22 * sweepFactor * sweepBias, 0.25, 1.15);
        }

        curlAccel = curlSign * K_CURL * spinFactor * speedFactor * sweepCurlMult;
      }

      // Apply pure lateral curl without inflating speed
      let nextVx = s.vx + rightX * curlAccel * dt;
      let nextVz = s.vz + rightZ * curlAccel * dt;
      const curledSpeed = Math.hypot(nextVx, nextVz) || 1;
      nextVx = (nextVx / curledSpeed) * speed;
      nextVz = (nextVz / curledSpeed) * speed;

      // Stribeck-like velocity-weakening ice friction
      let decel = BASE_FRICTION + LOW_SPEED_FRICTION_BOOST / (1 + speed / LOW_SPEED_REF);
      if (s.id === activeStoneId && sweepFactor > 0.001) {
        decel *= 1 - SWEEP_FRICTION_REDUCTION * sweepFactor;
      }

      const nextSpeed = Math.max(0, speed - decel * dt);
      if (nextSpeed <= STOP_SPEED_EPS) {
        s.vx = 0;
        s.vz = 0;
        s.omega = 0;
      } else {
        const scale = nextSpeed / speed;
        s.vx = nextVx * scale;
        s.vz = nextVz * scale;
        s.omega *= Math.max(0, 1 - OMEGA_DAMPING * dt);
      }

      s.x += s.vx * dt;
      s.z += s.vz * dt;
      s.angle += s.omega * dt;
    } else {
      s.vx = 0;
      s.vz = 0;
      s.omega = 0;
    }

    // Check far hog line crossing
    if (!s.hasCrossedFarHog && s.z < FAR_HOG_LINE_Z - STONE_RADIUS) {
      s.hasCrossedFarHog = true;
    }

    // Immediate out-of-play boundary checks
    if (Math.abs(s.x) + STONE_RADIUS >= HALF_SHEET_WIDTH) {
      s.inPlay = false;
      s.vx = 0;
      s.vz = 0;
      s.omega = 0;
      s.outReason = 'sideboard';
    } else if (s.z < FAR_BACK_LINE_Z - STONE_RADIUS) {
      s.inPlay = false;
      s.vx = 0;
      s.vz = 0;
      s.omega = 0;
      s.outReason = 'backline';
    }
  }

  // 2. Pairwise granite-on-granite rigid body collisions
  for (let i = 0; i < stones.length; i++) {
    const a = stones[i];
    if (!a.inPlay) continue;

    for (let j = i + 1; j < stones.length; j++) {
      const b = stones[j];
      if (!b.inPlay) continue;

      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const distSq = dx * dx + dz * dz;

      if (distSq >= DIAMETER_SQ || distSq < 1e-10) continue;

      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;

      // Separate overlap cleanly
      const overlap = DIAMETER - dist;
      const halfSep = overlap * 0.501;
      a.x -= nx * halfSep;
      a.z -= nz * halfSep;
      b.x += nx * halfSep;
      b.z += nz * halfSep;

      // Relative velocity along contact normal
      const rvx = b.vx - a.vx;
      const rvz = b.vz - a.vz;
      const velAlongNormal = rvx * nx + rvz * nz;

      if (velAlongNormal < 0) {
        const jNormal = (-(1 + RESTITUTION) * velAlongNormal) * 0.5;
        a.vx -= jNormal * nx;
        a.vz -= jNormal * nz;
        b.vx += jNormal * nx;
        b.vz += jNormal * nz;

        // Tangential impulse + subtle granite gear effect
        const tx = -nz;
        const tz = nx;
        const surfaceRelTan =
          rvx * tx + rvz * tz + (a.omega + b.omega) * STONE_RADIUS * 0.35;
        const maxFrictionImpulse = Math.abs(jNormal) * GRANITE_MU;
        const jTan = clamp(-surfaceRelTan * 0.25, -maxFrictionImpulse, maxFrictionImpulse);

        a.vx -= jTan * tx;
        a.vz -= jTan * tz;
        b.vx += jTan * tx;
        b.vz += jTan * tz;

        const spinTransfer = (jTan / STONE_RADIUS) * 0.35;
        a.omega -= spinTransfer;
        b.omega -= spinTransfer;

        a.hasHitStone = true;
        b.hasHitStone = true;

        collisions.push({
          stoneAId: a.id,
          stoneBId: b.id,
          x: (a.x + b.x) * 0.5,
          z: (a.z + b.z) * 0.5,
          impactSpeed: -velAlongNormal,
        });
      }
    }
  }

  return collisions;
}

/**
 * Headless deterministic rollout of the exact curling physics for Trajectory Preview,
 * AI shot evaluation, and real-time sweeping projections.
 */
export function simulateTrajectory(
  deliveredStone: StoneBody,
  existingStones: StoneBody[],
  sweepIntensity: number = 0,
  sweepBias: number = 0,
  sampleIntervalSteps: number = 12,
  maxSteps: number = 5000
): SimulationResult {
  const simStones = cloneStones(existingStones);
  const tracked: StoneBody = { ...deliveredStone };
  simStones.push(tracked);

  const points: TrajectoryPoint[] = [{ x: tracked.x, z: tracked.z }];
  const allCollisions: CollisionEvent[] = [];
  const sweep: SweepState = {
    intensity: clamp(sweepIntensity, 0, 1),
    bias: clamp(sweepBias, -1, 1),
    heat: 0.9,
  };

  for (let step = 1; step <= maxSteps; step++) {
    const cols = stepPhysicsSubstep(simStones, tracked.id, sweep, FIXED_DT);
    if (cols.length > 0) {
      allCollisions.push(...cols);
    }

    if (step % sampleIntervalSteps === 0 && tracked.inPlay) {
      points.push({ x: tracked.x, z: tracked.z });
    }

    if (!isAnyStoneMoving(simStones)) {
      break;
    }
  }

  if (tracked.inPlay) {
    const last = points[points.length - 1];
    if (!last || Math.hypot(last.x - tracked.x, last.z - tracked.z) > 0.03) {
      points.push({ x: tracked.x, z: tracked.z });
    }
  }

  return {
    points,
    finalStones: simStones,
    collisions: allCollisions,
  };
}
