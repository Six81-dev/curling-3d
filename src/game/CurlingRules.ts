import {
  FAR_HOG_LINE_Z,
  FAR_TEE_LINE_Z,
  HOUSE_R_12FT,
  HOUSE_R_BUTTON,
  STONE_RADIUS,
  Team,
} from '../constants/curling';
import { cloneStones, CollisionEvent, StoneBody } from '../physics/CurlingPhysics';

export type ShotCalloutType =
  | 'BUTTON_DRAW'
  | 'IN_HOUSE'
  | 'GUARD'
  | 'DOUBLE_TAKEOUT'
  | 'TAKEOUT'
  | 'FREEZE'
  | 'HOG_LINE'
  | 'FGZ_VIOLATION'
  | 'OUT_OF_BOUNDS';

export interface ShotResolution {
  stones: StoneBody[];
  callout: ShotCalloutType;
  calloutText: string;
  removedStoneIds: string[];
  restoredFromFGZ: boolean;
}

export interface HouseStoneDistance {
  id: string;
  team: Team;
  dist: number;
}

export interface EndScoreResult {
  winner: Team | null;
  points: number;
  scoringStoneIds: string[];
  closestMarginMeters: number | null;
  orderedHouseStones: HouseStoneDistance[];
}

export function distanceToButton(stone: Pick<StoneBody, 'x' | 'z'>): number {
  return Math.hypot(stone.x, stone.z - FAR_TEE_LINE_Z);
}

export function isInHouse(stone: Pick<StoneBody, 'x' | 'z'>): boolean {
  return distanceToButton(stone) <= HOUSE_R_12FT + STONE_RADIUS;
}

export function isInFreeGuardZone(stone: Pick<StoneBody, 'x' | 'z' | 'inPlay'>): boolean {
  if (!stone.inPlay) return false;
  // Strictly between far hog line and far tee line, outside the 12-foot house
  return (
    stone.z < FAR_HOG_LINE_Z - STONE_RADIUS &&
    stone.z >= FAR_TEE_LINE_Z &&
    !isInHouse(stone)
  );
}

/**
 * Snapshot all stones before a delivery begins, tagging those currently in the
 * Free Guard Zone (WCF 5-Rock Rule).
 */
export function snapshotFreeGuardZone(stones: StoneBody[]): StoneBody[] {
  const snapshot = cloneStones(stones);
  for (let i = 0; i < snapshot.length; i++) {
    snapshot[i].wasInFGZ = isInFreeGuardZone(snapshot[i]);
  }
  return snapshot;
}

/**
 * Applies official WCF Hog-Line and 5-Rock Free Guard Zone rules after all stones
 * come to rest, returning the canonical post-shot stone state and broadcast callout.
 */
export function resolveShotRules(
  preShotSnapshot: StoneBody[],
  postShotStones: StoneBody[],
  deliveredStoneId: string,
  rockNumberInEnd: number,
  throwingTeam: Team,
  collisions: CollisionEvent[] = []
): ShotResolution {
  const working = cloneStones(postShotStones);
  const delivered = working.find((s) => s.id === deliveredStoneId);

  // 1. Check Hog-Line Violation: short rock that did not cross far hog and hit nothing
  if (delivered && delivered.inPlay && !delivered.hasCrossedFarHog && !delivered.hasHitStone) {
    delivered.inPlay = false;
    delivered.vx = 0;
    delivered.vz = 0;
    delivered.omega = 0;
    delivered.outReason = 'hogline';
    return {
      stones: working,
      callout: 'HOG_LINE',
      calloutText: 'HOG LINE VIOLATION — STONE REMOVED',
      removedStoneIds: [deliveredStoneId],
      restoredFromFGZ: false,
    };
  }

  // 2. Check 5-Rock Free Guard Zone (rocks 1..5 in an end cannot knock opponent FGZ stones out of play)
  const opponentTeam: Team = throwingTeam === 'red' ? 'yellow' : 'red';
  if (rockNumberInEnd <= 5) {
    const fgzOpponentsBefore = preShotSnapshot.filter(
      (s) => s.inPlay && s.wasInFGZ && s.team === opponentTeam
    );

    let fgzViolated = false;
    for (const prev of fgzOpponentsBefore) {
      const after = working.find((s) => s.id === prev.id);
      if (!after || !after.inPlay) {
        fgzViolated = true;
        break;
      }
    }

    if (fgzViolated) {
      // Restore pre-shot positions of all existing stones and remove the offending shooter
      const restored = cloneStones(preShotSnapshot);
      const removedIds: string[] = [];
      if (delivered) {
        restored.push({
          ...delivered,
          inPlay: false,
          vx: 0,
          vz: 0,
          omega: 0,
          outReason: 'fgz',
        });
        removedIds.push(delivered.id);
      }
      return {
        stones: restored,
        callout: 'FGZ_VIOLATION',
        calloutText: 'FREE GUARD ZONE VIOLATION — STONES RESTORED',
        removedStoneIds: removedIds,
        restoredFromFGZ: true,
      };
    }
  }

  // 3. Classify notable play for broadcast banner
  const removedOpponents = preShotSnapshot.filter((prev) => {
    if (!prev.inPlay || prev.team !== opponentTeam) return false;
    const after = working.find((s) => s.id === prev.id);
    return after && !after.inPlay;
  });
  const allRemoved = working
    .filter((s) => !s.inPlay && (s.id === deliveredStoneId || preShotSnapshot.some((p) => p.id === s.id && p.inPlay)))
    .map((s) => s.id);

  if (removedOpponents.length >= 2) {
    return {
      stones: working,
      callout: 'DOUBLE_TAKEOUT',
      calloutText: removedOpponents.length > 2 ? 'TRIPLE TAKEOUT!' : 'DOUBLE TAKEOUT!',
      removedStoneIds: allRemoved,
      restoredFromFGZ: false,
    };
  }

  if (removedOpponents.length === 1) {
    return {
      stones: working,
      callout: 'TAKEOUT',
      calloutText: delivered?.inPlay ? 'HIT AND STAY!' : 'CLEAN TAKEOUT!',
      removedStoneIds: allRemoved,
      restoredFromFGZ: false,
    };
  }

  if (delivered && !delivered.inPlay) {
    return {
      stones: working,
      callout: 'OUT_OF_BOUNDS',
      calloutText:
        delivered.outReason === 'backline' ? 'THROUGH THE HOUSE' : 'OUT OF PLAY',
      removedStoneIds: allRemoved,
      restoredFromFGZ: false,
    };
  }

  if (delivered && delivered.inPlay) {
    const dist = distanceToButton(delivered);
    if (dist <= HOUSE_R_BUTTON + 0.14) {
      return {
        stones: working,
        callout: 'BUTTON_DRAW',
        calloutText: 'DRAWN TO THE BUTTON!',
        removedStoneIds: allRemoved,
        restoredFromFGZ: false,
      };
    }
    if (isInHouse(delivered)) {
      if (collisions.length > 0) {
        return {
          stones: working,
          callout: 'FREEZE',
          calloutText: 'PERFECT FREEZE!',
          removedStoneIds: allRemoved,
          restoredFromFGZ: false,
        };
      }
      return {
        stones: working,
        callout: 'IN_HOUSE',
        calloutText: 'IN THE HOUSE',
        removedStoneIds: allRemoved,
        restoredFromFGZ: false,
      };
    }
    if (isInFreeGuardZone(delivered)) {
      return {
        stones: working,
        callout: 'GUARD',
        calloutText: 'GUARD PLACED',
        removedStoneIds: allRemoved,
        restoredFromFGZ: false,
      };
    }
  }

  return {
    stones: working,
    callout: 'IN_HOUSE',
    calloutText: 'STONE SETTLED',
    removedStoneIds: allRemoved,
    restoredFromFGZ: false,
  };
}

/**
 * Computes official curling end score: only the team with the single closest stone
 * to the button scores, receiving 1 point for each of its stones inside the house
 * closer than the opponent's closest stone.
 */
export function scoreEnd(stones: StoneBody[]): EndScoreResult {
  const houseStones: HouseStoneDistance[] = [];
  for (let i = 0; i < stones.length; i++) {
    const s = stones[i];
    if (!s.inPlay || !isInHouse(s)) continue;
    houseStones.push({
      id: s.id,
      team: s.team,
      dist: distanceToButton(s),
    });
  }

  houseStones.sort((a, b) => a.dist - b.dist);

  if (houseStones.length === 0) {
    return {
      winner: null,
      points: 0,
      scoringStoneIds: [],
      closestMarginMeters: null,
      orderedHouseStones: [],
    };
  }

  const winner = houseStones[0].team;
  const scoringStoneIds: string[] = [];
  let closestOpponentDist: number | null = null;

  for (let i = 0; i < houseStones.length; i++) {
    if (houseStones[i].team === winner) {
      scoringStoneIds.push(houseStones[i].id);
    } else {
      closestOpponentDist = houseStones[i].dist;
      break;
    }
  }

  const closestMarginMeters =
    closestOpponentDist !== null ? closestOpponentDist - houseStones[0].dist : null;

  return {
    winner,
    points: scoringStoneIds.length,
    scoringStoneIds,
    closestMarginMeters,
    orderedHouseStones: houseStones,
  };
}

export function determineNextHammer(currentHammer: Team, endWinner: Team | null): Team {
  if (endWinner === null) return currentHammer;
  return endWinner === 'red' ? 'yellow' : 'red';
}
