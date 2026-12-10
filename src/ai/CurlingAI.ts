import {
  AIDifficulty,
  DEFAULT_SPIN_OMEGA,
  DRAW_BUTTON_SPEED,
  FAR_TEE_LINE_Z,
  MAX_SPEED,
  MIN_SPEED,
  RELEASE_Z,
  Team,
  TurnDirection,
} from '../constants/curling';
import {
  distanceToButton,
  isInFreeGuardZone,
  isInHouse,
  resolveShotRules,
  scoreEnd,
  snapshotFreeGuardZone,
} from '../game/CurlingRules';
import {
  cloneStones,
  createDeliveredStone,
  simulateTrajectory,
  StoneBody,
} from '../physics/CurlingPhysics';

export interface PlannedShot {
  targetX: number;
  speed: number;
  turn: TurnDirection;
  expectedScore: number;
  intendedGoal: 'draw' | 'guard' | 'takeout';
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function gaussianRandom(): number {
  const u1 = Math.max(1e-6, Math.random());
  const u2 = Math.random();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function evaluateBoard(
  stones: StoneBody[],
  aiTeam: Team,
  rockNumberInEnd: number,
  hasHammer: boolean
): number {
  const oppTeam: Team = aiTeam === 'red' ? 'yellow' : 'red';
  const endScore = scoreEnd(stones);

  let value = 0;
  if (endScore.winner === aiTeam) {
    value += 24 * endScore.points + 8;
  } else if (endScore.winner === oppTeam) {
    value -= 26 * endScore.points + 8;
  }

  for (const s of stones) {
    if (!s.inPlay) continue;
    const dist = distanceToButton(s);
    if (isInHouse(s)) {
      const proxScore = Math.max(0, 2.2 - dist) * 5.2;
      value += s.team === aiTeam ? proxScore : -proxScore * 1.08;
    } else if (isInFreeGuardZone(s)) {
      // Guards are valuable early when without hammer or protecting a shot stone
      const guardBonus = rockNumberInEnd <= 5 && !hasHammer ? 3.5 : 1.5;
      value += s.team === aiTeam ? guardBonus : -guardBonus * 0.65;
    }
  }

  return value;
}

export function chooseAIShot(
  stones: StoneBody[],
  aiTeam: Team,
  rockNumberInEnd: number,
  totalRocksPerEnd: number,
  hasHammer: boolean,
  difficulty: AIDifficulty
): PlannedShot {
  const oppTeam: Team = aiTeam === 'red' ? 'yellow' : 'red';
  const snapshot = snapshotFreeGuardZone(stones);

  interface Candidate {
    targetX: number;
    speed: number;
    turn: TurnDirection;
    goal: 'draw' | 'guard' | 'takeout';
  }

  const candidates: Candidate[] = [];

  // 1. Draws into button / 4-foot / wings across both curls
  const drawTargetsX = [0, -0.55, 0.55, -1.05, 1.05, -1.55, 1.55];
  for (const tx of drawTargetsX) {
    for (const turn of ['cw', 'ccw'] as TurnDirection[]) {
      // Compensate aim slightly for natural curl (~1.1m) so candidates explore curling around guards
      const compX = clamp(tx + (turn === 'cw' ? -0.95 : 0.95), -2.02, 2.02);
      candidates.push({ targetX: compX, speed: DRAW_BUTTON_SPEED, turn, goal: 'draw' });
      candidates.push({ targetX: compX, speed: 5.26, turn, goal: 'draw' });
    }
  }

  // 2. Strategic Guards (early in end)
  if (rockNumberInEnd <= Math.max(4, totalRocksPerEnd - 3)) {
    for (const gx of [-0.95, 0, 0.95]) {
      for (const turn of ['cw', 'ccw'] as TurnDirection[]) {
        candidates.push({ targetX: gx, speed: 4.92, turn, goal: 'guard' });
      }
    }
  }

  // 3. Direct Takeouts & Freeze shots on opponent rocks in play
  const oppStones = snapshot
    .filter((s) => s.inPlay && s.team === oppTeam)
    .sort((a, b) => distanceToButton(a) - distanceToButton(b));

  for (const opp of oppStones.slice(0, 4)) {
    // Skip direct takeouts on protected FGZ rocks during first 5 rocks
    if (rockNumberInEnd <= 5 && opp.wasInFGZ) continue;

    // Linear aim projection toward opponent rock from RELEASE_Z
    const tRatio = (FAR_TEE_LINE_Z - RELEASE_Z) / (opp.z - RELEASE_Z || -1);
    const baseProjX = clamp(opp.x * tRatio, -2.02, 2.02);

    for (const turn of ['cw', 'ccw'] as TurnDirection[]) {
      const curlComp = turn === 'cw' ? -0.24 : 0.24;
      candidates.push({
        targetX: clamp(baseProjX + curlComp, -2.02, 2.02),
        speed: 7.45,
        turn,
        goal: 'takeout',
      });
      candidates.push({
        targetX: clamp(baseProjX + curlComp * 0.7, -2.02, 2.02),
        speed: 8.15,
        turn,
        goal: 'takeout',
      });
      // Freeze / tap onto button stone
      candidates.push({
        targetX: clamp(baseProjX + (turn === 'cw' ? -0.78 : 0.78), -2.02, 2.02),
        speed: 5.72,
        turn,
        goal: 'draw',
      });
    }
  }

  let bestShot: PlannedShot = {
    targetX: -0.95,
    speed: DRAW_BUTTON_SPEED,
    turn: 'cw',
    expectedScore: -Infinity,
    intendedGoal: 'draw',
  };

  for (const c of candidates) {
    const testStone = createDeliveredStone(
      'ai-sim',
      aiTeam,
      0,
      RELEASE_Z,
      c.targetX,
      FAR_TEE_LINE_Z,
      c.speed,
      c.turn,
      DEFAULT_SPIN_OMEGA
    );

    const sim = simulateTrajectory(testStone, snapshot, 0.15, 0, 24, 3600);
    const resolved = resolveShotRules(
      snapshot,
      sim.finalStones,
      'ai-sim',
      rockNumberInEnd,
      aiTeam,
      sim.collisions
    );

    if (resolved.callout === 'FGZ_VIOLATION' || resolved.callout === 'HOG_LINE') {
      continue;
    }

    let score = evaluateBoard(resolved.stones, aiTeam, rockNumberInEnd, hasHammer);

    // Subtle preference for clean button draws on last rock if trailing/tied
    if (rockNumberInEnd === totalRocksPerEnd && c.goal === 'draw') {
      score += 0.5;
    }

    if (score > bestShot.expectedScore) {
      bestShot = {
        targetX: c.targetX,
        speed: c.speed,
        turn: c.turn,
        expectedScore: score,
        intendedGoal: c.goal,
      };
    }
  }

  // Apply difficulty execution spread
  const aimSpread =
    difficulty === 'easy' ? 0.24 : difficulty === 'pro' ? 0.095 : 0.032;
  const speedSpread =
    difficulty === 'easy' ? 0.22 : difficulty === 'pro' ? 0.085 : 0.028;

  bestShot.targetX = clamp(bestShot.targetX + gaussianRandom() * aimSpread, -2.02, 2.02);
  bestShot.speed = clamp(
    bestShot.speed + gaussianRandom() * speedSpread,
    MIN_SPEED,
    MAX_SPEED
  );

  return bestShot;
}

/**
 * Evaluates in real time during the AI's SLIDING phase whether vigorous sweeping
 * produces a better final board state than letting the stone glide naturally.
 */
export function computeAISweepDecision(
  currentStones: StoneBody[],
  activeStoneId: string,
  aiTeam: Team,
  rockNumberInEnd: number,
  hasHammer: boolean,
  difficulty: AIDifficulty
): number {
  const active = currentStones.find((s) => s.id === activeStoneId);
  if (!active || !active.inPlay) return 0;

  const others = cloneStones(currentStones.filter((s) => s.id !== activeStoneId));
  const noSweep = simulateTrajectory({ ...active }, others, 0, 0, 24, 2400);
  const fullSweep = simulateTrajectory({ ...active }, others, 1.0, 0, 24, 2400);

  const scoreNoSweep = evaluateBoard(noSweep.finalStones, aiTeam, rockNumberInEnd, hasHammer);
  const scoreFullSweep = evaluateBoard(
    fullSweep.finalStones,
    aiTeam,
    rockNumberInEnd,
    hasHammer
  );

  // Easy AI rarely sweeps; Pro & Olympic AI sweep decisively whenever it improves EV
  if (difficulty === 'easy') {
    return scoreFullSweep - scoreNoSweep > 4.5 ? 0.55 : 0;
  }

  const threshold = difficulty === 'pro' ? 0.9 : 0.25;
  if (scoreFullSweep - scoreNoSweep > threshold) {
    return difficulty === 'olympic' ? 1.0 : 0.85;
  }
  return 0;
}
