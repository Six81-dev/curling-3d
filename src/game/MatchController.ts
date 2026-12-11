import { chooseAIShot, computeAISweepDecision } from '../ai/CurlingAI';
import { SoundEngine } from '../audio/SoundEngine';
import {
  AIDifficulty,
  AimGuideMode,
  DEFAULT_SPIN_OMEGA,
  DRAW_BUTTON_SPEED,
  FAR_TEE_LINE_Z,
  GameMode,
  GraphicsQuality,
  HACK_Z,
  MAX_AIM_X,
  MAX_SPEED,
  MIN_SPEED,
  RELEASE_Z,
  TEAM_DISPLAY,
  Team,
  TurnDirection,
} from '../constants/curling';
import {
  CollisionEvent,
  createDeliveredStone,
  FIXED_DT,
  isAnyStoneMoving,
  simulateTrajectory,
  stepPhysicsSubstep,
  StoneBody,
  SweepState,
} from '../physics/CurlingPhysics';
import { CameraMode } from '../rendering/CameraDirector';
import { SceneManager } from '../rendering/SceneManager';
import { HogLedStatus } from '../rendering/StoneMesh';
import { MatchSettings, UIActions, UIManager } from '../ui/UIManager';
import {
  determineNextHammer,
  EndScoreResult,
  resolveShotRules,
  scoreEnd,
  snapshotFreeGuardZone,
} from './CurlingRules';

type MatchPhase =
  | 'MENU'
  | 'AIM'
  | 'CHARGING'
  | 'DELIVERING'
  | 'SLIDING'
  | 'SETTLING'
  | 'END_SUMMARY'
  | 'MATCH_OVER';

export class MatchController {
  private sceneMgr: SceneManager;
  private sound: SoundEngine;
  private ui: UIManager;

  private phase: MatchPhase = 'MENU';
  private settings: MatchSettings;

  // Match scoreboard state
  private currentEnd = 1;
  private redTotal = 0;
  private yellowTotal = 0;
  private endScores: Array<{ red: number; yellow: number }> = [];
  private hammer: Team = 'yellow';
  private activeTeam: Team = 'red';
  private redRocksRemaining = 4;
  private yellowRocksRemaining = 4;
  private rockNumberInEnd = 1;

  // Sheet physics state
  private stones: StoneBody[] = [];
  private preShotSnapshot: StoneBody[] = [];
  private activeStoneId: string | null = null;
  private shotCollisions: CollisionEvent[] = [];
  private ledOverrides = new Map<string, HogLedStatus>();

  // Aim & Charge state
  private targetX = -0.95; // Default compensated aim for CW button draw
  private turn: TurnDirection = 'cw';
  private targetSpeed = DRAW_BUTTON_SPEED;
  private chargeRatio = 0;
  private chargeDir = 1;
  private chosenLaunchSpeed = DRAW_BUTTON_SPEED;

  // Delivery & Sliding state
  private deliveryTimer = 0;
  private readonly deliveryDuration = 0.92;
  private settleTimer = 0;
  private aiThinkTimer = 0;
  private aiSweepTimer = 0;
  private aiDesiredSweep = 0;
  private aiPlannedShot: ReturnType<typeof chooseAIShot> | null = null;

  private sweepState: SweepState = { intensity: 0, bias: 0, heat: 1.0 };
  private fastForward = false;
  private scoutCamActive = false;
  private manualCamCycle: CameraMode = 'DELIVERY_FOLLOW';

  // Input flags
  private keys = new Set<string>();
  private pointerSweepHeld = false;
  private pointerAimDragging = false;
  private pointerDragMoved = false;
  private lastPointerX = 0;

  // Loop & caching
  private rafId = 0;
  private nextLoopTimer: number | null = null;
  private lastTime = performance.now();
  private elapsed = 0;
  private physicsAccumulator = 0;
  private ribbonDirty = true;
  private sceneDirty = true;
  private paused = false;

  constructor(canvasContainer: HTMLElement, uiRoot: HTMLElement) {
    this.sceneMgr = new SceneManager(canvasContainer, 'ultra');
    this.sound = new SoundEngine();

    const actions: UIActions = {
      onStartMatch: (s) => this.startMatch(s),
      onSelectTurn: (t) => {
        if (this.phase === 'AIM' && !this.isAIActive()) {
          this.turn = t;
          this.ribbonDirty = true;
          this.markVisualDirty(false);
        }
      },
      onSelectWeightPreset: (spd) => {
        if (this.phase === 'AIM' && !this.isAIActive()) {
          this.targetSpeed = Math.max(MIN_SPEED, Math.min(MAX_SPEED, spd));
          this.ribbonDirty = true;
          this.markVisualDirty(false);
        }
      },
      onStartCharge: () => this.beginCharge(),
      onReleaseCharge: () => this.releaseCharge(),
      onStartSweep: () => {
        this.sound.resume();
        this.pointerSweepHeld = true;
        this.markVisualDirty(true);
      },
      onStopSweep: () => {
        this.pointerSweepHeld = false;
      },
      onToggleFastForward: () => {
        this.fastForward = !this.fastForward;
      },
      onToggleScoutCam: () => this.toggleScoutCam(),
      onCycleCamera: () => this.cycleCamera(),
      onToggleMute: () => {
        this.sound.resume();
        this.sound.setMuted(!this.sound.isMuted());
      },
      onOpenSettings: () => this.togglePauseModal(true),
      onCloseSettings: () => this.togglePauseModal(false),
      onQualityChange: (q: GraphicsQuality) => {
        this.settings.quality = q;
        this.sceneMgr.setQuality(q);
        this.markVisualDirty(true);
      },
      onAimGuideChange: (g: AimGuideMode) => {
        this.settings.aimGuide = g;
        this.ribbonDirty = true;
        this.markVisualDirty(false);
      },
      onVolumeChange: (v: number) => {
        this.sound.resume();
        this.sound.setVolume(v);
      },
      onRestartEnd: () => this.restartCurrentEnd(),
      onReturnToMenu: () => this.returnToMenu(),
      onNextEnd: () => this.advanceFromEndModal(),
      onLoadPracticePreset: (preset) => this.loadPracticePreset(preset),
    };

    this.ui = new UIManager(uiRoot, actions);
    this.settings = this.ui.getSettings();

    this.bindInputListeners(canvasContainer);
  }

  public async init(): Promise<void> {
    await this.sceneMgr.init();
    this.spawnTitleShowcase();
    this.ui.showTitleScreen();
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private spawnTitleShowcase(): void {
    this.stones = [
      this.makeStaticStone('show-r1', 'red', -0.18, FAR_TEE_LINE_Z + 0.12),
      this.makeStaticStone('show-y1', 'yellow', 0.36, FAR_TEE_LINE_Z - 0.34),
      this.makeStaticStone('show-r2', 'red', -0.78, FAR_TEE_LINE_Z + 1.05),
      this.makeStaticStone('show-y2', 'yellow', 0.12, FAR_TEE_LINE_Z + 2.65),
    ];
    this.sceneMgr.syncStones(this.stones);
  }

  private makeStaticStone(id: string, team: Team, x: number, z: number): StoneBody {
    return {
      id,
      team,
      x,
      z,
      vx: 0,
      vz: 0,
      angle: Math.random() * Math.PI * 2,
      omega: 0,
      inPlay: true,
      hasCrossedFarHog: true,
      hasHitStone: false,
      wasInFGZ: false,
    };
  }

  private markVisualDirty(updateShadows: boolean = false): void {
    this.sceneDirty = true;
    if (updateShadows) {
      this.sceneMgr.requestShadowUpdate();
    }
  }

  private isAIActive(): boolean {
    return this.settings.mode === 'ai' && this.activeTeam === 'yellow';
  }

  public startMatch(settings: MatchSettings): void {
    this.sound.resume();
    this.sound.playChime(587.33, 0.18);
    this.settings = { ...settings };
    this.sceneMgr.setQuality(settings.quality);

    this.currentEnd = 1;
    this.redTotal = 0;
    this.yellowTotal = 0;
    this.endScores = [];
    this.hammer = 'yellow';
    this.paused = false;

    this.ui.hideEndModal();
    this.ui.hideSettingsModal();
    this.ui.showGameHUD();

    this.setupEnd(1);
    this.markVisualDirty(true);
  }

  private setupEnd(endNum: number): void {
    this.currentEnd = endNum;
    this.stones = [];
    this.preShotSnapshot = [];
    this.activeStoneId = null;
    this.ledOverrides.clear();
    this.sceneMgr.clearAllStones();
    this.sceneMgr.textures.clearSweepMarks();
    this.sceneMgr.getArena().clearScoringVisuals();

    this.redRocksRemaining = this.settings.rocksPerTeam;
    this.yellowRocksRemaining = this.settings.rocksPerTeam;
    this.rockNumberInEnd = 1;
    this.fastForward = false;
    this.scoutCamActive = false;

    this.prepareNextShot();
    this.markVisualDirty(true);
  }

  private restartCurrentEnd(): void {
    this.setupEnd(this.currentEnd);
  }

  private returnToMenu(): void {
    this.phase = 'MENU';
    this.paused = false;
    this.fastForward = false;
    this.sound.updateContinuousLoops(0, 0, 0.016);
    this.sceneMgr.curlers.hideAll();
    this.sceneMgr.getArena().clearAimRibbon();
    this.sceneMgr.getArena().clearScoringVisuals();
    this.spawnTitleShowcase();
    this.ui.showTitleScreen();
  }

  private prepareNextShot(): void {
    const nonHammer: Team = this.hammer === 'red' ? 'yellow' : 'red';
    if (this.settings.mode === 'practice') {
      this.activeTeam = 'red';
      this.redRocksRemaining = this.settings.rocksPerTeam;
      this.yellowRocksRemaining = this.settings.rocksPerTeam;
    } else {
      this.activeTeam = this.rockNumberInEnd % 2 === 1 ? nonHammer : this.hammer;
    }

    this.phase = 'AIM';
    this.chargeRatio = 0;
    this.chargeDir = 1;
    this.sweepState = { intensity: 0, bias: 0, heat: 1.0 };
    this.fastForward = false;
    this.scoutCamActive = false;
    this.manualCamCycle = 'DELIVERY_FOLLOW';
    this.pointerSweepHeld = false;

    this.targetX = this.turn === 'cw' ? -0.95 : 0.95;
    this.targetSpeed = DRAW_BUTTON_SPEED;
    this.ribbonDirty = true;
    this.markVisualDirty(true);

    this.aiThinkTimer = 0.85;
    this.aiPlannedShot = null;
    this.aiDesiredSweep = 0;

    this.updateJumbotronDisplay(
      this.isAIActive() ? 'TEAM GOLD AI PLANNING' : `${TEAM_DISPLAY[this.activeTeam].name} TO DELIVER`
    );
  }

  private loadPracticePreset(presetId: string): void {
    if (this.phase !== 'AIM') return;
    this.stones = [];
    this.ledOverrides.clear();
    this.sceneMgr.clearAllStones();
    this.sceneMgr.textures.clearSweepMarks();
    this.sceneMgr.getArena().clearScoringVisuals();

    if (presetId === 'guard') {
      this.stones.push(this.makeStaticStone('p-g1', 'yellow', -0.08, -13.6));
      this.targetX = -1.05;
      this.turn = 'cw';
      this.targetSpeed = DRAW_BUTTON_SPEED;
      this.ui.showCallout('PRACTICE: CURL AROUND CENTER GUARD');
    } else if (presetId === 'takeout') {
      this.stones.push(this.makeStaticStone('p-t1', 'yellow', 0.15, FAR_TEE_LINE_Z + 0.1));
      this.targetX = -0.10;
      this.turn = 'cw';
      this.targetSpeed = 7.4;
      this.ui.showCallout('PRACTICE: CLEAN TAKEOUT');
    } else if (presetId === 'double') {
      this.stones.push(this.makeStaticStone('p-d1', 'yellow', -0.22, FAR_TEE_LINE_Z - 0.15));
      this.stones.push(this.makeStaticStone('p-d2', 'yellow', 0.42, FAR_TEE_LINE_Z - 0.45));
      this.targetX = -0.52;
      this.turn = 'cw';
      this.targetSpeed = 7.85;
      this.ui.showCallout('PRACTICE: DOUBLE TAKEOUT');
    } else if (presetId === 'freeze') {
      this.stones.push(this.makeStaticStone('p-f1', 'yellow', 0.0, FAR_TEE_LINE_Z - 0.25));
      this.targetX = -0.95;
      this.turn = 'cw';
      this.targetSpeed = 5.45;
      this.ui.showCallout('PRACTICE: FREEZE TO SHOT ROCK');
    } else {
      this.targetX = -0.95;
      this.turn = 'cw';
      this.targetSpeed = DRAW_BUTTON_SPEED;
      this.ui.showCallout('PRACTICE: OPEN BUTTON DRAW');
    }

    this.ribbonDirty = true;
    this.markVisualDirty(true);
  }

  private beginCharge(): void {
    if (this.phase !== 'AIM' || this.isAIActive() || this.paused) return;
    this.sound.resume();
    this.phase = 'CHARGING';
    this.chargeRatio = 0.04;
    this.chargeDir = 1;
    this.scoutCamActive = false;
    this.sceneMgr.getArena().clearAimRibbon();
    this.markVisualDirty(false);
  }

  private releaseCharge(): void {
    if (this.phase !== 'CHARGING') return;
    const clampedRatio = Math.max(0.06, Math.min(1.0, this.chargeRatio));
    this.chosenLaunchSpeed = MIN_SPEED + clampedRatio * (MAX_SPEED - MIN_SPEED);
    this.startDeliverySlide();
  }

  private startDeliverySlide(): void {
    this.phase = 'DELIVERING';
    this.deliveryTimer = 0;
    this.scoutCamActive = false;
    this.sceneMgr.getArena().clearAimRibbon();
    this.sound.playChime(440, 0.10);
    this.markVisualDirty(true);

    if (this.settings.mode !== 'practice') {
      if (this.activeTeam === 'red') {
        this.redRocksRemaining = Math.max(0, this.redRocksRemaining - 1);
      } else {
        this.yellowRocksRemaining = Math.max(0, this.yellowRocksRemaining - 1);
      }
    }
  }

  private spawnPhysicsStoneAfterSlide(): void {
    this.preShotSnapshot = snapshotFreeGuardZone(this.stones);
    const id = `e${this.currentEnd}-r${this.rockNumberInEnd}-${Date.now()}`;
    const delivered = createDeliveredStone(
      id,
      this.activeTeam,
      0,
      RELEASE_Z,
      this.targetX,
      FAR_TEE_LINE_Z,
      this.chosenLaunchSpeed,
      this.turn,
      DEFAULT_SPIN_OMEGA
    );

    this.stones.push(delivered);
    this.activeStoneId = id;
    this.shotCollisions = [];
    this.ledOverrides.set(id, 'clean');
    this.phase = 'SLIDING';
    this.physicsAccumulator = 0;
    this.aiSweepTimer = 0;
    this.aiDesiredSweep = 0;
    this.markVisualDirty(true);
    this.updateJumbotronDisplay(
      `${TEAM_DISPLAY[this.activeTeam].name} • IN FLIGHT`
    );
  }

  private toggleScoutCam(): void {
    if (this.phase === 'AIM' || this.phase === 'SLIDING') {
      this.scoutCamActive = !this.scoutCamActive;
      this.markVisualDirty(false);
    }
  }

  private cycleCamera(): void {
    const order: CameraMode[] = ['DELIVERY_FOLLOW', 'SIDE_TRACK', 'HOUSE_BROADCAST'];
    const idx = order.indexOf(this.manualCamCycle);
    this.manualCamCycle = order[(idx + 1) % order.length];
    this.scoutCamActive = false;
    this.markVisualDirty(false);
  }

  private togglePauseModal(open: boolean): void {
    if (this.phase === 'MENU' || this.phase === 'END_SUMMARY' || this.phase === 'MATCH_OVER') {
      return;
    }
    this.paused = open;
    if (open) {
      this.sound.updateContinuousLoops(0, 0, 0.016);
      this.ui.showSettingsModal();
    } else {
      this.ui.hideSettingsModal();
      this.markVisualDirty(false);
    }
  }

  private updateJumbotronDisplay(statusText: string): void {
    this.sceneMgr.textures.updateJumbotron({
      redScore: this.redTotal,
      yellowScore: this.yellowTotal,
      currentEnd: this.currentEnd,
      totalEnds: this.settings.totalEnds,
      hammer: this.hammer,
      activeTeam: this.activeTeam,
      rockInEnd: this.rockNumberInEnd,
      totalRocksPerEnd: this.settings.rocksPerTeam * 2,
      shotStatusText: statusText,
    });
  }

  private bindInputListeners(canvasContainer: HTMLElement): void {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') {
        if (this.phase !== 'MENU') {
          this.togglePauseModal(!this.ui.isSettingsOpen());
        }
        return;
      }

      if (this.paused || this.phase === 'MENU') return;
      this.keys.add(e.code);

      if (e.code === 'Space') {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur?.();
        if (!e.repeat && this.phase === 'AIM' && !this.isAIActive()) {
          this.beginCharge();
        } else if (this.phase === 'SLIDING') {
          this.markVisualDirty(true);
        }
      } else if (e.code === 'KeyQ' && this.phase === 'AIM' && !this.isAIActive()) {
        this.turn = 'cw';
        this.ribbonDirty = true;
        this.markVisualDirty(false);
      } else if (e.code === 'KeyE' && this.phase === 'AIM' && !this.isAIActive()) {
        this.turn = 'ccw';
        this.ribbonDirty = true;
        this.markVisualDirty(false);
      } else if ((e.code === 'KeyH' || e.code === 'Tab') && !e.repeat) {
        e.preventDefault();
        this.toggleScoutCam();
      } else if (e.code === 'KeyV' && !e.repeat) {
        this.cycleCamera();
      } else if (e.code === 'KeyF' && !e.repeat && this.phase === 'SLIDING') {
        this.fastForward = !this.fastForward;
      } else if (e.code === 'KeyM' && !e.repeat) {
        this.sound.resume();
        this.sound.setMuted(!this.sound.isMuted());
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'Space' && !this.paused && this.phase !== 'MENU') {
        e.preventDefault();
        if (this.phase === 'CHARGING') {
          this.releaseCharge();
        }
      }
    });

    canvasContainer.addEventListener('pointerdown', (e) => {
      if (this.paused || this.phase === 'MENU') return;
      this.sound.resume();
      (document.activeElement as HTMLElement | null)?.blur?.();

      if (this.phase === 'AIM' && !this.isAIActive()) {
        this.pointerAimDragging = true;
        this.pointerDragMoved = false;
        this.lastPointerX = e.clientX;
        this.markVisualDirty(false);
      } else if (this.phase === 'SLIDING' && !this.isAIActive()) {
        this.pointerSweepHeld = true;
        this.lastPointerX = e.clientX;
        this.markVisualDirty(true);
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (this.paused) return;
      const dx = e.clientX - this.lastPointerX;
      this.lastPointerX = e.clientX;

      if (this.pointerAimDragging && this.phase === 'AIM' && !this.isAIActive()) {
        if (Math.abs(dx) > 1.5) this.pointerDragMoved = true;
        const sens = this.scoutCamActive ? 0.0085 : 0.0055;
        this.targetX = Math.max(-MAX_AIM_X, Math.min(MAX_AIM_X, this.targetX + dx * sens));
        this.ribbonDirty = true;
        this.markVisualDirty(false);
      } else if (this.pointerSweepHeld && this.phase === 'SLIDING') {
        // Lateral scrubbing adds extra glaze heat boost!
        this.sweepState.heat = Math.min(1, this.sweepState.heat + Math.abs(dx) * 0.0025);
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (this.pointerAimDragging) {
        if (!this.pointerDragMoved && this.scoutCamActive && this.phase === 'AIM' && !this.isAIActive()) {
          const hit = this.sceneMgr.raycastIcePlane(e.clientX, e.clientY);
          if (hit) {
            this.targetX = Math.max(-MAX_AIM_X, Math.min(MAX_AIM_X, hit.x));
            this.ribbonDirty = true;
            this.markVisualDirty(false);
          }
        }
        this.pointerAimDragging = false;
      }
      this.pointerSweepHeld = false;
    });
  }

  private scheduleNextLoop(delayMs: number = 0): void {
    if (this.nextLoopTimer !== null) {
      window.clearTimeout(this.nextLoopTimer);
      this.nextLoopTimer = null;
    }
    if (delayMs > 0) {
      this.nextLoopTimer = window.setTimeout(() => {
        this.nextLoopTimer = null;
        this.rafId = requestAnimationFrame(this.loop);
      }, delayMs);
    } else {
      this.rafId = requestAnimationFrame(this.loop);
    }
  }

  private loop = (now: number): void => {
    const rawDt = Math.min(0.15, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    if (this.phase === 'MENU') {
      this.scheduleNextLoop(140);
      return;
    }

    if (!this.paused) {
      this.elapsed += rawDt;
      this.update(rawDt);
    }

    const cam = this.sceneMgr.cameraDirector;
    const lowDuty = this.sceneMgr.isLowDutyMode();

    if (lowDuty) {
      const canIdle =
        !this.paused &&
        this.phase === 'AIM' &&
        !this.isAIActive() &&
        !this.sceneDirty &&
        cam.isConverged() &&
        !this.pointerAimDragging &&
        this.keys.size === 0;

      if (canIdle) {
        this.scheduleNextLoop(220);
        return;
      }

      this.sceneDirty = false;
      this.sceneMgr.render();
      this.scheduleNextLoop(105);
    } else {
      this.sceneDirty = false;
      this.sceneMgr.render();
      this.scheduleNextLoop(0);
    }
  };

  private update(dt: number): void {
    const cam = this.sceneMgr.cameraDirector;
    const arena = this.sceneMgr.getArena();

    // ---------------------------------------------------------------------
    // AIM & CHARGING
    // ---------------------------------------------------------------------
    if (this.phase === 'AIM') {
      if (this.isAIActive()) {
        this.markVisualDirty(false);
        this.aiThinkTimer -= dt;
        if (!this.aiPlannedShot && this.aiThinkTimer <= 0.45) {
          this.aiPlannedShot = chooseAIShot(
            this.stones,
            'yellow',
            this.rockNumberInEnd,
            this.settings.rocksPerTeam * 2,
            this.hammer === 'yellow',
            this.settings.difficulty as AIDifficulty
          );
          this.targetX = this.aiPlannedShot.targetX;
          this.turn = this.aiPlannedShot.turn;
          this.targetSpeed = this.aiPlannedShot.speed;
          this.ribbonDirty = true;
          this.markVisualDirty(true);
        }
        if (this.aiThinkTimer <= 0 && this.aiPlannedShot) {
          this.chosenLaunchSpeed = this.aiPlannedShot.speed;
          this.startDeliverySlide();
        }
      } else {
        // Keyboard lateral aim & speed guide adjustment
        const fine = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
        const moveRate = fine ? 0.45 : 1.35;
        let aimDelta = 0;
        if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) aimDelta -= 1;
        if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) aimDelta += 1;
        if (aimDelta !== 0) {
          this.targetX = Math.max(
            -MAX_AIM_X,
            Math.min(MAX_AIM_X, this.targetX + aimDelta * moveRate * dt)
          );
          this.ribbonDirty = true;
          this.markVisualDirty(false);
        }

        let speedDelta = 0;
        if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) speedDelta += 1;
        if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) speedDelta -= 1;
        if (speedDelta !== 0) {
          this.targetSpeed = Math.max(
            MIN_SPEED,
            Math.min(MAX_SPEED, this.targetSpeed + speedDelta * 1.45 * dt)
          );
          this.ribbonDirty = true;
          this.markVisualDirty(false);
        }

        if (this.ribbonDirty) {
          this.ribbonDirty = false;
          const preview = createDeliveredStone(
            'aim-ribbon-sim',
            this.activeTeam,
            0,
            RELEASE_Z,
            this.targetX,
            FAR_TEE_LINE_Z,
            this.targetSpeed,
            this.turn,
            DEFAULT_SPIN_OMEGA
          );
          const sim = simulateTrajectory(preview, this.stones, 0, 0, 14, 4200);
          arena.updateAimRibbon(sim.points, this.settings.aimGuide === 'assisted');
          this.markVisualDirty(false);
        }
      }

      // Preview stone sitting cleanly in front of crouched Deliverer at Hack
      const hackStoneZ = HACK_Z - 2.35;
      const aimAngle = Math.atan2(-this.targetX, -(FAR_TEE_LINE_Z - RELEASE_Z));
      const previewStone = this.makeStaticStone('preview-hack', this.activeTeam, 0, hackStoneZ);
      previewStone.angle = 0;
      this.sceneMgr.syncStones([...this.stones, previewStone], this.ledOverrides);

      const camPos = cam.camera.position;
      this.sceneMgr.curlers.updateSkip(
        true,
        this.activeTeam,
        this.targetX,
        this.turn,
        null,
        camPos,
        dt
      );
      this.sceneMgr.curlers.updateDeliverer(
        'crouch',
        this.activeTeam,
        0,
        hackStoneZ,
        aimAngle,
        0,
        0,
        camPos
      );
      this.sceneMgr.curlers.updateSweepers(false, this.activeTeam, 0, 0, 0, 0, 0, camPos, dt);

      cam.updateTarget(this.scoutCamActive ? 'HOUSE_SCOUT' : 'HACK_AIM', this.targetX, null, dt);
      cam.step(dt);
      if (!cam.isConverged()) {
        this.markVisualDirty(false);
      }
      this.sound.updateContinuousLoops(0, 0, dt);
    } else if (this.phase === 'CHARGING') {
      this.markVisualDirty(false);
      // Smooth non-linear charge ramp (slow around draw weights for finesse!)
      const rate = 0.72;
      this.chargeRatio += this.chargeDir * rate * dt;
      if (this.chargeRatio >= 1.0) {
        this.chargeRatio = 1.0;
        this.chargeDir = -1;
      } else if (this.chargeRatio <= 0.05) {
        this.chargeRatio = 0.05;
        this.chargeDir = 1;
      }

      const hackStoneZ = HACK_Z - 2.35;
      const aimAngle = Math.atan2(-this.targetX, -(FAR_TEE_LINE_Z - RELEASE_Z));
      const previewStone = this.makeStaticStone('preview-hack', this.activeTeam, 0, hackStoneZ);
      this.sceneMgr.syncStones([...this.stones, previewStone], this.ledOverrides);

      const camPos = cam.camera.position;
      this.sceneMgr.curlers.updateSkip(true, this.activeTeam, this.targetX, this.turn, null, camPos, dt);
      this.sceneMgr.curlers.updateDeliverer(
        'crouch',
        this.activeTeam,
        0,
        hackStoneZ,
        aimAngle,
        0,
        this.chargeRatio,
        camPos
      );

      cam.updateTarget('HACK_AIM', this.targetX, null, dt);
      cam.step(dt);
      this.sound.updateContinuousLoops(0, 0, dt);
    }

    // ---------------------------------------------------------------------
    // DELIVERING (animated lunge slide from Hack to RELEASE_Z)
    // ---------------------------------------------------------------------
    else if (this.phase === 'DELIVERING') {
      this.markVisualDirty(true);
      const speedMult = this.fastForward ? 2 : 1;
      this.deliveryTimer += dt * speedMult;
      const u = Math.min(1, this.deliveryTimer / this.deliveryDuration);
      const ease = u * u * (3 - 2 * u);

      const startZ = HACK_Z - 2.35;
      const stoneZ = startZ + (RELEASE_Z - startZ) * ease;
      const aimAngle = Math.atan2(-this.targetX, -(FAR_TEE_LINE_Z - RELEASE_Z));

      const slidingPreview = this.makeStaticStone('preview-hack', this.activeTeam, 0, stoneZ);
      slidingPreview.angle = (this.turn === 'cw' ? -1 : 1) * ease * 0.45;
      this.sceneMgr.syncStones([...this.stones, slidingPreview], this.ledOverrides);

      const camPos = cam.camera.position;
      this.sceneMgr.curlers.updateSkip(true, this.activeTeam, this.targetX, this.turn, stoneZ, camPos, dt);
      this.sceneMgr.curlers.updateDeliverer(
        'slide',
        this.activeTeam,
        0,
        stoneZ,
        aimAngle,
        u,
        this.chargeRatio,
        camPos
      );

      cam.updateTarget('DELIVERY_FOLLOW', this.targetX, { x: 0, z: stoneZ }, dt);
      cam.step(dt);
      this.sound.updateContinuousLoops(ease * 3.5, 0, dt);

      if (u >= 1) {
        this.spawnPhysicsStoneAfterSlide();
      }
    }

    // ---------------------------------------------------------------------
    // SLIDING (240 Hz Rigid-Body Curling Physics + Live Sweeping)
    // ---------------------------------------------------------------------
    else if (this.phase === 'SLIDING') {
      this.markVisualDirty(true);
      const activeStone = this.stones.find((s) => s.id === this.activeStoneId) || null;
      const simSpeedMult = this.fastForward ? 2 : 1;

      if (this.isAIActive()) {
        this.aiSweepTimer -= dt * simSpeedMult;
        if (this.aiSweepTimer <= 0 && activeStone && activeStone.inPlay) {
          this.aiSweepTimer = 0.20;
          this.aiDesiredSweep = computeAISweepDecision(
            this.stones,
            activeStone.id,
            'yellow',
            this.rockNumberInEnd,
            this.hammer === 'yellow',
            this.settings.difficulty
          );
        }
        this.sweepState.intensity = this.aiDesiredSweep;
        this.sweepState.bias = 0;
      } else {
        const userSweeping = this.keys.has('Space') || this.pointerSweepHeld;
        this.sweepState.intensity = userSweeping ? 1.0 : 0.0;
        let bias = 0;
        if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) bias -= 1;
        if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) bias += 1;
        this.sweepState.bias = bias;
      }

      if (this.sweepState.intensity > 0.05) {
        this.sweepState.heat = Math.max(0.22, this.sweepState.heat - 0.18 * dt * simSpeedMult);
      } else {
        this.sweepState.heat = Math.min(1.0, this.sweepState.heat + 0.30 * dt * simSpeedMult);
      }

      this.physicsAccumulator += dt * simSpeedMult;
      const maxSteps = 80;
      let steps = 0;
      while (this.physicsAccumulator >= FIXED_DT && steps < maxSteps) {
        const cols = stepPhysicsSubstep(
          this.stones,
          this.activeStoneId,
          this.sweepState,
          FIXED_DT
        );
        for (const col of cols) {
          this.shotCollisions.push(col);
          this.sound.playStoneHit(col.impactSpeed);
          this.sceneMgr.particles.emitCollisionBurst(col.x, col.z, col.impactSpeed);
          cam.triggerImpactShake(col.impactSpeed);
        }
        this.physicsAccumulator -= FIXED_DT;
        steps++;
      }

      this.sceneMgr.syncStones(this.stones, this.ledOverrides);

      const camPos = cam.camera.position;
      this.sceneMgr.curlers.updateDeliverer('hidden', this.activeTeam, 0, 0, 0, 1, 0, camPos);
      this.sceneMgr.curlers.updateSkip(
        true,
        this.activeTeam,
        this.targetX,
        this.turn,
        activeStone ? activeStone.z : -15,
        camPos,
        dt
      );

      let maxSpd = 0;
      for (const s of this.stones) {
        if (!s.inPlay) continue;
        const sp = Math.hypot(s.vx, s.vz);
        if (sp > maxSpd) maxSpd = sp;
      }

      if (activeStone && activeStone.inPlay) {
        const activeSpd = Math.hypot(activeStone.vx, activeStone.vz);
        const broomPositions = this.sceneMgr.curlers.updateSweepers(
          activeSpd > 0.08,
          this.activeTeam,
          activeStone.x,
          activeStone.z,
          activeSpd,
          this.sweepState.intensity,
          this.sweepState.bias,
          camPos,
          dt * simSpeedMult
        );

        if (this.sweepState.intensity > 0.05 && broomPositions.length > 0) {
          for (const bp of broomPositions) {
            this.sceneMgr.textures.paintSweepMark(bp.x, bp.z, this.sweepState.intensity);
            this.sceneMgr.particles.emitSweepFrost(bp.x, bp.z, this.sweepState.intensity);
          }
        }
      } else {
        this.sceneMgr.curlers.updateSweepers(false, this.activeTeam, 0, 0, 0, 0, 0, camPos, dt);
      }

      const camTarget: CameraMode = this.scoutCamActive
        ? 'HOUSE_SCOUT'
        : this.manualCamCycle;
      cam.updateTarget(
        camTarget,
        this.targetX,
        activeStone && activeStone.inPlay ? { x: activeStone.x, z: activeStone.z } : null,
        dt
      );
      cam.step(dt);
      this.sound.updateContinuousLoops(maxSpd, this.sweepState.intensity, dt);

      if (!isAnyStoneMoving(this.stones)) {
        this.enterSettling();
      }
    }

    // ---------------------------------------------------------------------
    // SETTLING -> RULE RESOLUTION -> NEXT ROCK OR END SUMMARY
    // ---------------------------------------------------------------------
    else if (this.phase === 'SETTLING') {
      this.markVisualDirty(false);
      this.settleTimer -= dt;
      this.sound.updateContinuousLoops(0, 0, dt);
      cam.updateTarget(
        this.scoutCamActive ? 'HOUSE_SCOUT' : 'HOUSE_BROADCAST',
        this.targetX,
        null,
        dt
      );
      cam.step(dt);

      if (this.settleTimer <= 0) {
        this.finishShotAndAdvance();
      }
    } else if (this.phase === 'END_SUMMARY' || this.phase === 'MATCH_OVER') {
      this.markVisualDirty(false);
      this.sound.updateContinuousLoops(0, 0, dt);
      cam.updateTarget('END_ORBIT', 0, null, dt);
      cam.step(dt);
    }

    arena.updateArenaAnimations(dt, this.elapsed);
    this.sceneMgr.particles.update(dt, this.elapsed);
    this.syncHUD();
  }

  private enterSettling(): void {
    this.phase = 'SETTLING';
    this.settleTimer = 0.65;
    this.sceneMgr.curlers.updateSweepers(
      false,
      this.activeTeam,
      0,
      0,
      0,
      0,
      0,
      this.sceneMgr.cameraDirector.camera.position,
      0.016
    );

    if (this.activeStoneId) {
      const resolution = resolveShotRules(
        this.preShotSnapshot,
        this.stones,
        this.activeStoneId,
        this.rockNumberInEnd,
        this.activeTeam,
        this.shotCollisions
      );

      this.stones = resolution.stones;
      if (resolution.callout === 'HOG_LINE') {
        this.ledOverrides.set(this.activeStoneId, 'violation');
      }
      this.sceneMgr.syncStones(this.stones, this.ledOverrides);
      this.markVisualDirty(true);

      if (
        resolution.callout === 'BUTTON_DRAW' ||
        resolution.callout === 'DOUBLE_TAKEOUT' ||
        resolution.callout === 'TAKEOUT' ||
        resolution.callout === 'FREEZE'
      ) {
        this.sound.playCrowdCheer(
          resolution.callout === 'DOUBLE_TAKEOUT' || resolution.callout === 'BUTTON_DRAW'
            ? 0.95
            : 0.65
        );
        this.sceneMgr.getArena().triggerCrowdCheer(2.6);
      } else if (
        resolution.callout === 'FGZ_VIOLATION' ||
        resolution.callout === 'HOG_LINE'
      ) {
        this.sound.playChime(220, 0.28);
      }

      this.ui.showCallout(resolution.calloutText);
      this.updateJumbotronDisplay(resolution.calloutText);
    }
  }

  private finishShotAndAdvance(): void {
    if (this.settings.mode === 'practice') {
      this.prepareNextShot();
      return;
    }

    const totalRocks = this.settings.rocksPerTeam * 2;
    if (this.rockNumberInEnd >= totalRocks) {
      this.completeEnd();
    } else {
      this.rockNumberInEnd++;
      this.prepareNextShot();
    }
  }

  private completeEnd(): void {
    const result = scoreEnd(this.stones);
    const endRec = {
      red: result.winner === 'red' ? result.points : 0,
      yellow: result.winner === 'yellow' ? result.points : 0,
    };
    this.endScores.push(endRec);
    this.redTotal += endRec.red;
    this.yellowTotal += endRec.yellow;

    const nextHammer = determineNextHammer(this.hammer, result.winner);
    this.hammer = nextHammer;

    // Highlight scoring stones & draw distance caliper on 3D ice
    const scoringCoords = result.scoringStoneIds
      .map((id) => this.stones.find((s) => s.id === id))
      .filter((s): s is StoneBody => Boolean(s))
      .map((s) => ({ x: s.x, z: s.z, team: s.team }));

    const closest =
      result.orderedHouseStones.length > 0
        ? this.stones.find((s) => s.id === result.orderedHouseStones[0].id) || null
        : null;

    this.sceneMgr
      .getArena()
      .updateScoringVisuals(
        scoringCoords,
        closest ? { x: closest.x, z: closest.z } : null
      );

    if (result.points > 0) {
      this.sound.playCrowdCheer(1.0);
      this.sceneMgr.getArena().triggerCrowdCheer(3.2);
    }

    const isTie = this.redTotal === this.yellowTotal;
    const isMatchOver = this.currentEnd >= this.settings.totalEnds && !isTie;
    this.phase = isMatchOver ? 'MATCH_OVER' : 'END_SUMMARY';
    this.sceneMgr.curlers.hideAll();
    this.updateJumbotronDisplay(
      result.winner
        ? `${TEAM_DISPLAY[result.winner].name} +${result.points}`
        : 'BLANK END'
    );

    this.ui.showEndModal(
      isMatchOver,
      result,
      nextHammer,
      this.endScores,
      this.redTotal,
      this.yellowTotal,
      this.settings.totalEnds
    );
  }

  private advanceFromEndModal(): void {
    this.ui.hideEndModal();
    if (this.phase === 'MATCH_OVER') {
      this.startMatch(this.settings);
    } else {
      this.setupEnd(this.currentEnd + 1);
    }
  }

  private syncHUD(): void {
    const activeStone = this.stones.find((s) => s.id === this.activeStoneId);
    const stoneSpeed =
      activeStone && activeStone.inPlay ? Math.hypot(activeStone.vx, activeStone.vz) : 0;
    const endScorePreview: EndScoreResult = scoreEnd(this.stones);

    this.ui.updateHUD({
      phase: this.phase,
      mode: this.settings.mode,
      activeTeam: this.activeTeam,
      isAIActive: this.isAIActive(),
      redScore: this.redTotal,
      yellowScore: this.yellowTotal,
      hammer: this.hammer,
      currentEnd: this.currentEnd,
      totalEnds: this.settings.totalEnds,
      redRocksRemaining: this.redRocksRemaining,
      yellowRocksRemaining: this.yellowRocksRemaining,
      rocksPerTeam: this.settings.rocksPerTeam,
      rockNumberInEnd: this.rockNumberInEnd,
      turn: this.turn,
      targetSpeed: this.targetSpeed,
      chargeRatio: this.chargeRatio,
      chargingActive: this.phase === 'CHARGING',
      stoneSpeed,
      sweepIntensity: this.sweepState.intensity,
      sweepHeat: this.sweepState.heat,
      sweepBias: this.sweepState.bias,
      fastForward: this.fastForward,
      scoutCamActive: this.scoutCamActive,
      muted: this.sound.isMuted(),
      stones: this.stones,
      endScorePreview,
      targetX: this.phase === 'AIM' || this.phase === 'CHARGING' ? this.targetX : null,
    });
  }

  public dispose(): void {
    if (this.nextLoopTimer !== null) {
      window.clearTimeout(this.nextLoopTimer);
      this.nextLoopTimer = null;
    }
    cancelAnimationFrame(this.rafId);
    this.sound.dispose();
    this.sceneMgr.dispose();
  }
}
