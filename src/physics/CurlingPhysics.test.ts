import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SPIN_OMEGA,
  DRAW_BUTTON_SPEED,
  FAR_TEE_LINE_Z,
  RELEASE_Z,
} from '../constants/curling';
import {
  createDeliveredStone,
  simulateTrajectory,
} from './CurlingPhysics';

describe('CurlingPhysics', () => {
  it('draws cleanly to the far tee line at calibrated DRAW_BUTTON_SPEED', () => {
    const stone = createDeliveredStone(
      'test-draw',
      'red',
      0,
      RELEASE_Z,
      0,
      FAR_TEE_LINE_Z,
      DRAW_BUTTON_SPEED,
      'cw',
      0 // no spin so pure longitudinal calibration is verified
    );
    const result = simulateTrajectory(stone, [], 0, 0);
    const final = result.finalStones.find((s) => s.id === 'test-draw')!;
    expect(final.inPlay).toBe(true);
    expect(Math.abs(final.z - FAR_TEE_LINE_Z)).toBeLessThan(0.35);
  });

  it('curls clockwise (In-Turn) toward +X and counter-clockwise (Out-Turn) toward -X', () => {
    const cwStone = createDeliveredStone(
      'cw-stone',
      'red',
      0,
      RELEASE_Z,
      0,
      FAR_TEE_LINE_Z,
      DRAW_BUTTON_SPEED,
      'cw',
      DEFAULT_SPIN_OMEGA
    );
    const ccwStone = createDeliveredStone(
      'ccw-stone',
      'yellow',
      0,
      RELEASE_Z,
      0,
      FAR_TEE_LINE_Z,
      DRAW_BUTTON_SPEED,
      'ccw',
      DEFAULT_SPIN_OMEGA
    );

    const cwFinal = simulateTrajectory(cwStone, [], 0).finalStones[0];
    const ccwFinal = simulateTrajectory(ccwStone, [], 0).finalStones[0];

    expect(cwFinal.inPlay).toBe(true);
    expect(ccwFinal.inPlay).toBe(true);
    expect(cwFinal.x).toBeGreaterThan(0.6);
    expect(ccwFinal.x).toBeLessThan(-0.6);
    expect(cwFinal.x).toBeCloseTo(-ccwFinal.x, 3);
  });

  it('sweeping carries stones significantly farther and straightens lateral curl', () => {
    const baseStone = () =>
      createDeliveredStone(
        'sweep-stone',
        'red',
        0,
        RELEASE_Z,
        0,
        FAR_TEE_LINE_Z,
        5.0,
        'cw',
        DEFAULT_SPIN_OMEGA
      );

    const unswept = simulateTrajectory(baseStone(), [], 0, 0).finalStones[0];
    const swept = simulateTrajectory(baseStone(), [], 1.0, 0).finalStones[0];

    const extraCarryMeters = unswept.z - swept.z; // more negative Z = farther down-sheet
    expect(extraCarryMeters).toBeGreaterThan(2.5);
    expect(Math.abs(swept.x)).toBeLessThan(Math.abs(unswept.x) * 0.65);
  });

  it('transfers momentum cleanly in head-on granite-on-granite collision', () => {
    const target = {
      id: 'target',
      team: 'yellow' as const,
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
    };

    const shooter = createDeliveredStone(
      'shooter',
      'red',
      0,
      RELEASE_Z,
      0,
      FAR_TEE_LINE_Z,
      7.4,
      'cw',
      0 // straight shot for clean head-on test
    );

    const result = simulateTrajectory(shooter, [target], 0);
    expect(result.collisions.length).toBeGreaterThanOrEqual(1);
    const afterTarget = result.finalStones.find((s) => s.id === 'target')!;
    const afterShooter = result.finalStones.find((s) => s.id === 'shooter')!;

    // Target should be blasted out through the back line; shooter sticks near tee
    expect(afterTarget.inPlay).toBe(false);
    expect(afterTarget.outReason).toBe('backline');
    expect(afterShooter.inPlay).toBe(true);
    expect(afterShooter.hasHitStone).toBe(true);
    expect(Math.abs(afterShooter.z - FAR_TEE_LINE_Z)).toBeLessThan(1.5);
  });
});
