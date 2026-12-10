import { describe, expect, it } from 'vitest';
import {
  FAR_HOG_LINE_Z,
  FAR_TEE_LINE_Z,
  HOUSE_R_8FT,
} from '../constants/curling';
import { StoneBody } from '../physics/CurlingPhysics';
import {
  determineNextHammer,
  isInFreeGuardZone,
  resolveShotRules,
  scoreEnd,
  snapshotFreeGuardZone,
} from './CurlingRules';

function makeStone(overrides: Partial<StoneBody>): StoneBody {
  return {
    id: 's1',
    team: 'red',
    x: 0,
    z: FAR_TEE_LINE_Z,
    vx: 0,
    vz: 0,
    angle: 0,
    omega: 0,
    inPlay: true,
    hasCrossedFarHog: true,
    hasHitStone: false,
    wasInFGZ: false,
    ...overrides,
  };
}

describe('CurlingRules', () => {
  it('removes stones that fail to cross the far hog line without hitting another stone', () => {
    const shortStone = makeStone({
      id: 'short',
      z: FAR_HOG_LINE_Z + 0.5,
      hasCrossedFarHog: false,
      hasHitStone: false,
    });
    const res = resolveShotRules([], [shortStone], 'short', 1, 'red');
    expect(res.callout).toBe('HOG_LINE');
    expect(res.stones[0].inPlay).toBe(false);
    expect(res.stones[0].outReason).toBe('hogline');
  });

  it('keeps short stone in play if it legally struck another stone before hog line', () => {
    const shortBump = makeStone({
      id: 'bump',
      z: FAR_HOG_LINE_Z + 0.4,
      hasCrossedFarHog: false,
      hasHitStone: true,
    });
    const res = resolveShotRules([], [shortBump], 'bump', 2, 'red');
    expect(res.callout).not.toBe('HOG_LINE');
    expect(res.stones[0].inPlay).toBe(true);
  });

  it('enforces the 5-Rock Free Guard Zone on rocks 1..5 and allows clearing on rock 6', () => {
    const yellowGuard = makeStone({
      id: 'yg1',
      team: 'yellow',
      x: 0.25,
      z: -14.2, // Between far hog (-10.97) and tee (-17.37), outside 12ft house
    });
    expect(isInFreeGuardZone(yellowGuard)).toBe(true);

    const preShot = snapshotFreeGuardZone([yellowGuard]);
    const postShot = [
      { ...yellowGuard, inPlay: false, outReason: 'backline' as const },
      makeStone({ id: 'red-shooter', team: 'red', x: 0.2, z: -15.0, hasHitStone: true }),
    ];

    // Rock #4 -> illegal FGZ removal: guard restored, shooter removed
    const violation = resolveShotRules(preShot, postShot, 'red-shooter', 4, 'red');
    expect(violation.callout).toBe('FGZ_VIOLATION');
    expect(violation.restoredFromFGZ).toBe(true);
    const restoredGuard = violation.stones.find((s) => s.id === 'yg1')!;
    const removedShooter = violation.stones.find((s) => s.id === 'red-shooter')!;
    expect(restoredGuard.inPlay).toBe(true);
    expect(restoredGuard.z).toBeCloseTo(-14.2);
    expect(removedShooter.inPlay).toBe(false);

    // Rock #6 -> legal takeout
    const legal = resolveShotRules(preShot, postShot, 'red-shooter', 6, 'red');
    expect(legal.callout).toBe('TAKEOUT');
    expect(legal.restoredFromFGZ).toBe(false);
    expect(legal.stones.find((s) => s.id === 'yg1')!.inPlay).toBe(false);
  });

  it('scores end points accurately and assigns next hammer properly', () => {
    const stones: StoneBody[] = [
      makeStone({ id: 'r1', team: 'red', x: 0.1, z: FAR_TEE_LINE_Z }),
      makeStone({ id: 'r2', team: 'red', x: -0.4, z: FAR_TEE_LINE_Z + 0.1 }),
      makeStone({ id: 'y1', team: 'yellow', x: 0.85, z: FAR_TEE_LINE_Z }),
      makeStone({ id: 'r3', team: 'red', x: HOUSE_R_8FT, z: FAR_TEE_LINE_Z }),
    ];

    const score = scoreEnd(stones);
    expect(score.winner).toBe('red');
    expect(score.points).toBe(2); // r1 and r2 are closer than y1; r3 is behind y1
    expect(score.scoringStoneIds).toEqual(['r1', 'r2']);
    expect(score.closestMarginMeters).toBeCloseTo(0.85 - 0.1, 4);

    expect(determineNextHammer('red', 'red')).toBe('yellow');
    expect(determineNextHammer('yellow', null)).toBe('yellow'); // Blank end keeps hammer
  });
});
