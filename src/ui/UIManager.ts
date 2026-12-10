import {
  AIDifficulty,
  AimGuideMode,
  GameMode,
  GraphicsQuality,
  MAX_SPEED,
  MIN_SPEED,
  TEAM_DISPLAY,
  Team,
  TurnDirection,
  WEIGHT_ZONES,
} from '../constants/curling';
import { EndScoreResult } from '../game/CurlingRules';
import { StoneBody } from '../physics/CurlingPhysics';
import { HouseMinimap } from './HouseMinimap';

export interface MatchSettings {
  mode: GameMode;
  difficulty: AIDifficulty;
  totalEnds: 2 | 4 | 8;
  rocksPerTeam: 4 | 8;
  quality: GraphicsQuality;
  aimGuide: AimGuideMode;
}

export interface UIActions {
  onStartMatch: (settings: MatchSettings) => void;
  onSelectTurn: (turn: TurnDirection) => void;
  onSelectWeightPreset: (speed: number) => void;
  onStartCharge: () => void;
  onReleaseCharge: () => void;
  onStartSweep: () => void;
  onStopSweep: () => void;
  onToggleFastForward: () => void;
  onToggleScoutCam: () => void;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onOpenSettings: () => void;
  onCloseSettings: () => void;
  onQualityChange: (q: GraphicsQuality) => void;
  onAimGuideChange: (g: AimGuideMode) => void;
  onVolumeChange: (v: number) => void;
  onRestartEnd: () => void;
  onReturnToMenu: () => void;
  onNextEnd: () => void;
  onLoadPracticePreset: (presetId: string) => void;
}

export interface HUDState {
  phase: string;
  mode: GameMode;
  activeTeam: Team;
  isAIActive: boolean;
  redScore: number;
  yellowScore: number;
  hammer: Team;
  currentEnd: number;
  totalEnds: number;
  redRocksRemaining: number;
  yellowRocksRemaining: number;
  rocksPerTeam: number;
  rockNumberInEnd: number;
  turn: TurnDirection;
  targetSpeed: number;
  chargeRatio: number; // 0..1
  chargingActive: boolean;
  stoneSpeed: number;
  sweepIntensity: number;
  sweepHeat: number;
  sweepBias: number;
  fastForward: boolean;
  scoutCamActive: boolean;
  muted: boolean;
  stones: StoneBody[];
  endScorePreview: EndScoreResult;
  targetX: number | null;
}

export class UIManager {
  private root: HTMLElement;
  private actions: UIActions;
  private minimap!: HouseMinimap;

  private titleScreen!: HTMLElement;
  private gameHud!: HTMLElement;

  // Setup state
  private setupState: MatchSettings = {
    mode: 'ai',
    difficulty: 'pro',
    totalEnds: 4,
    rocksPerTeam: 4,
    quality: 'ultra',
    aimGuide: 'standard',
  };

  // HUD refs
  private endLabelEl!: HTMLElement;
  private redRowEl!: HTMLElement;
  private yellowRowEl!: HTMLElement;
  private redScoreEl!: HTMLElement;
  private yellowScoreEl!: HTMLElement;
  private redHammerEl!: HTMLElement;
  private yellowHammerEl!: HTMLElement;
  private redTurnDotEl!: HTMLElement;
  private yellowTurnDotEl!: HTMLElement;
  private redPipsEl!: HTMLElement;
  private yellowPipsEl!: HTMLElement;

  private calloutEl!: HTMLElement;
  private calloutTimer: number | null = null;
  private practiceBarEl!: HTMLElement;

  private fgzPillEl!: HTMLElement;
  private shotReadoutEl!: HTMLElement;
  private scoutBtnEl!: HTMLButtonElement;
  private muteBtnEl!: HTMLButtonElement;

  private actionDeckEl!: HTMLElement;
  private aimControlsEl!: HTMLElement;
  private sweepControlsEl!: HTMLElement;
  private aiStatusEl!: HTMLElement;
  private aiStatusTextEl!: HTMLElement;

  private cwBtnEl!: HTMLButtonElement;
  private ccwBtnEl!: HTMLButtonElement;
  private powerTelemetryEl!: HTMLElement;
  private gaugeFillEl!: HTMLElement;
  private gaugeMarkerEl!: HTMLElement;
  private launchBtnEl!: HTMLButtonElement;
  private tickButtons: Array<{ speed: number; el: HTMLButtonElement }> = [];

  private sweepHeatFillEl!: HTMLElement;
  private sweepSpeedEl!: HTMLElement;
  private biasCurlEl!: HTMLElement;
  private biasCenterEl!: HTMLElement;
  private biasHoldEl!: HTMLElement;
  private sweepBtnEl!: HTMLButtonElement;
  private ffBtnEl!: HTMLButtonElement;

  // Modals
  private endModalEl!: HTMLElement;
  private endModalTitleEl!: HTMLElement;
  private endModalSubEl!: HTMLElement;
  private endScoreTableEl!: HTMLElement;
  private endNextBtnEl!: HTMLButtonElement;

  private settingsModalEl!: HTMLElement;

  constructor(root: HTMLElement, actions: UIActions) {
    this.root = root;
    this.actions = actions;
    this.buildDOM();
  }

  public getSettings(): MatchSettings {
    return { ...this.setupState };
  }

  private buildDOM(): void {
    const base = import.meta.env.BASE_URL || './';
    const keyArtUrl = `${base}textures/curling_key_art.jpg`.replace(/\/+/g, '/').replace(':/', '://');

    this.root.innerHTML = `
      <section id="title-screen" class="title-screen interactive">
        <div class="title-backdrop" id="title-backdrop"></div>
        <div class="title-vignette"></div>
        <div class="title-content">
          <div class="title-kicker">OLYMPIC CHAMPIONSHIP SERIES</div>
          <h1 class="title-heading">GRAND SLAM<br/>CURLING 3D</h1>
          <p class="title-sub">
            Authentic World Curling Federation physics, directional sweeping, Scottish Ailsa Craig granite, and real-time arena optics.
          </p>

          <div class="setup-panel">
            <div class="setup-row">
              <span class="setup-label">Game Mode</span>
              <div class="segmented" data-group="mode">
                <button class="seg-btn active" data-val="ai" id="mode-ai">VS AI</button>
                <button class="seg-btn" data-val="local2p" id="mode-2p">2P LOCAL</button>
                <button class="seg-btn" data-val="practice" id="mode-practice">PRACTICE LAB</button>
              </div>
            </div>

            <div class="setup-row" id="difficulty-row">
              <span class="setup-label">AI Difficulty</span>
              <div class="segmented" data-group="difficulty">
                <button class="seg-btn" data-val="easy">CLUB</button>
                <button class="seg-btn active" data-val="pro">PRO</button>
                <button class="seg-btn" data-val="olympic">OLYMPIC</button>
              </div>
            </div>

            <div class="setup-row-split">
              <div class="setup-row">
                <span class="setup-label">Ends</span>
                <div class="segmented" data-group="totalEnds">
                  <button class="seg-btn" data-val="2">2</button>
                  <button class="seg-btn active" data-val="4">4</button>
                  <button class="seg-btn" data-val="8">8</button>
                </div>
              </div>
              <div class="setup-row">
                <span class="setup-label">Rocks / End</span>
                <div class="segmented" data-group="rocksPerTeam">
                  <button class="seg-btn active" data-val="4">4</button>
                  <button class="seg-btn" data-val="8">8</button>
                </div>
              </div>
            </div>

            <div class="setup-row-split">
              <div class="setup-row">
                <span class="setup-label">Graphics</span>
                <div class="segmented" data-group="quality">
                  <button class="seg-btn active" data-val="ultra">ULTRA</button>
                  <button class="seg-btn" data-val="high">HIGH</button>
                  <button class="seg-btn" data-val="performance">PERF</button>
                </div>
              </div>
              <div class="setup-row">
                <span class="setup-label">Aim Sightline</span>
                <div class="segmented" data-group="aimGuide">
                  <button class="seg-btn active" data-val="standard">PRO</button>
                  <button class="seg-btn" data-val="assisted">ASSISTED</button>
                </div>
              </div>
            </div>
          </div>

          <button id="play-match-btn" class="primary-cta">PLAY MATCH</button>

          <div class="controls-strip">
            <span><kbd>Drag / A D</kbd>Aim</span>
            <span><kbd>Q / E</kbd>Curl Turn</span>
            <span><kbd>Hold Space</kbd>Throw &amp; Sweep</span>
            <span><kbd>H</kbd>House Cam</span>
            <span><kbd>V</kbd>Camera</span>
          </div>
        </div>
      </section>

      <div id="game-hud" class="game-hud hidden">
        <div class="hud-top">
          <!-- Top-Left Olympic Scorebug -->
          <div class="scorebug interactive">
            <div class="scorebug-header">
              <span>SHEET C • OLYMPIC SERIES</span>
              <span id="hud-end-label">END 1 / 4</span>
            </div>
            <div class="scorebug-team active-turn" id="scorebug-red">
              <div class="team-swatch red"></div>
              <div class="team-meta">
                <div class="team-name-row">
                  <span class="team-name">TEAM RED</span>
                  <span class="hammer-badge" id="red-hammer" style="display:none">HAMMER</span>
                  <span class="turn-dot" id="red-turn-dot"></span>
                </div>
                <div class="rock-pips" id="red-pips"></div>
              </div>
              <div class="team-score" id="red-score">0</div>
            </div>
            <div class="scorebug-team" id="scorebug-yellow">
              <div class="team-swatch yellow"></div>
              <div class="team-meta">
                <div class="team-name-row">
                  <span class="team-name">TEAM GOLD</span>
                  <span class="hammer-badge" id="yellow-hammer" style="display:none">HAMMER</span>
                  <span class="turn-dot" id="yellow-turn-dot" style="display:none"></span>
                </div>
                <div class="rock-pips" id="yellow-pips"></div>
              </div>
              <div class="team-score" id="yellow-score">0</div>
            </div>
          </div>

          <!-- Top-Center Broadcast Callout & Practice Lab -->
          <div class="hud-center-top">
            <div id="broadcast-callout" class="broadcast-callout">DRAWN TO THE BUTTON!</div>
            <div id="practice-bar" class="practice-bar interactive" style="display:none">
              <button class="practice-btn" data-preset="open">Open Draw</button>
              <button class="practice-btn" data-preset="guard">Around Guard</button>
              <button class="practice-btn" data-preset="takeout">Takeout</button>
              <button class="practice-btn" data-preset="double">Double Takeout</button>
              <button class="practice-btn" data-preset="freeze">Freeze</button>
            </div>
          </div>

          <!-- Top-Right Minimap & Utilities -->
          <div class="hud-right-top">
            <div class="utility-toolbar interactive">
              <button class="icon-btn" id="btn-scout-cam" title="House Scout Cam (H)">SCOUT (H)</button>
              <button class="icon-btn" id="btn-cycle-cam" title="Cycle Camera (V)">CAM (V)</button>
              <button class="icon-btn" id="btn-mute" title="Mute Audio (M)">AUDIO</button>
              <button class="icon-btn" id="btn-settings" title="Settings & Pause (Esc)">MENU</button>
            </div>
            <div class="minimap-card interactive" id="minimap-card" title="Click to toggle Overhead House Scout">
              <div class="minimap-header">
                <span class="fgz-pill" id="fgz-pill">FGZ 1/5</span>
                <span class="shot-readout" id="shot-readout">OPEN HOUSE</span>
              </div>
              <canvas id="house-minimap-canvas" class="minimap-canvas"></canvas>
            </div>
          </div>
        </div>

        <!-- Bottom-Center Action Deck -->
        <div class="hud-bottom">
          <div id="action-deck" class="action-deck interactive">
            <!-- AIM & CHARGE CONTROLS -->
            <div id="aim-controls" class="aim-controls">
              <div class="turn-toggle-group">
                <button id="btn-turn-cw" class="turn-btn active">↻ IN-TURN (Q)</button>
                <button id="btn-turn-ccw" class="turn-btn">↺ OUT-TURN (E)</button>
              </div>

              <div class="power-section">
                <div class="power-header">
                  <span class="power-label">Delivery Weight</span>
                  <span class="power-telemetry" id="power-telemetry">TARGET 5.48 m/s</span>
                </div>
                <div class="gauge-track" id="gauge-track">
                  <div class="gauge-zone-bg"></div>
                  <div class="gauge-fill" id="gauge-fill"></div>
                  <div class="gauge-target-marker" id="gauge-target-marker"></div>
                </div>
                <div class="gauge-ticks" id="gauge-ticks"></div>
              </div>

              <button id="btn-launch" class="launch-btn">HOLD TO THROW<br/><small style="font-weight:600;opacity:0.85">[SPACE]</small></button>
            </div>

            <!-- SWEEPING CONTROLS -->
            <div id="sweep-controls" class="sweep-controls" style="display:none">
              <div class="bias-group">
                <span class="bias-pill" id="bias-curl">← CURL (A)</span>
                <span class="bias-pill active" id="bias-center">CENTER</span>
                <span class="bias-pill" id="bias-hold">HOLD (D) →</span>
              </div>

              <div class="sweep-meter-wrap">
                <div class="power-header">
                  <span class="power-label">Ice Glaze / Sweep Effort</span>
                  <span class="power-telemetry" id="sweep-speed-readout">5.12 m/s</span>
                </div>
                <div class="sweep-bar">
                  <div class="sweep-bar-fill" id="sweep-heat-fill"></div>
                </div>
              </div>

              <button id="btn-sweep" class="sweep-btn">HOLD TO SWEEP<br/><small style="font-weight:600;opacity:0.85">[SPACE / CLICK]</small></button>
              <button id="btn-ff" class="icon-btn" title="Toggle 2x Speed (F)">2× (F)</button>
            </div>

            <!-- AI STATUS STRIP -->
            <div id="ai-status-bar" class="ai-status-bar" style="display:none">
              <span class="ai-dot"></span>
              <span id="ai-status-text">TEAM GOLD AI • READING THE ICE</span>
            </div>
          </div>
        </div>
      </div>

      <!-- END SUMMARY / MATCH OVER MODAL -->
      <div id="end-modal" class="modal-backdrop">
        <div class="modal-card">
          <div>
            <div class="title-kicker" id="end-modal-kicker">END COMPLETE</div>
            <h2 class="modal-title" id="end-modal-title">RED SCORES 2</h2>
            <p class="modal-subtitle" id="end-modal-sub">Hammer passes to Team Gold</p>
          </div>
          <table class="scoreboard-table" id="end-scoreboard-table"></table>
          <div class="modal-actions">
            <button id="btn-end-menu" class="secondary-btn">MAIN MENU</button>
            <button id="btn-end-next" class="primary-cta" style="font-size:1.05rem;padding:11px 22px">NEXT END</button>
          </div>
        </div>
      </div>

      <!-- PAUSE / SETTINGS MODAL -->
      <div id="settings-modal" class="modal-backdrop">
        <div class="modal-card">
          <div>
            <div class="title-kicker">MATCH SETTINGS</div>
            <h2 class="modal-title">GAME PAUSED</h2>
          </div>

          <div class="setup-row">
            <span class="setup-label">Graphics Quality</span>
            <div class="segmented" data-settings-group="quality">
              <button class="seg-btn active" data-val="ultra">ULTRA</button>
              <button class="seg-btn" data-val="high">HIGH</button>
              <button class="seg-btn" data-val="performance">PERFORMANCE</button>
            </div>
          </div>

          <div class="setup-row">
            <span class="setup-label">Aim Sightline</span>
            <div class="segmented" data-settings-group="aimGuide">
              <button class="seg-btn active" data-val="standard">STANDARD (PRO)</button>
              <button class="seg-btn" data-val="assisted">FULL ASSISTED</button>
            </div>
          </div>

          <div class="setup-row">
            <span class="setup-label">Master Audio Volume</span>
            <input id="settings-volume" class="volume-slider" type="range" min="0" max="100" value="72" />
          </div>

          <div class="modal-actions">
            <button id="btn-settings-restart" class="secondary-btn">RESTART END</button>
            <button id="btn-settings-menu" class="secondary-btn">TITLE SCREEN</button>
            <button id="btn-settings-resume" class="primary-cta" style="font-size:1.02rem;padding:11px 22px">RESUME</button>
          </div>
        </div>
      </div>
    `;

    const backdrop = document.getElementById('title-backdrop')!;
    backdrop.style.backgroundImage = `url('${keyArtUrl}')`;

    this.titleScreen = document.getElementById('title-screen')!;
    this.gameHud = document.getElementById('game-hud')!;

    this.endLabelEl = document.getElementById('hud-end-label')!;
    this.redRowEl = document.getElementById('scorebug-red')!;
    this.yellowRowEl = document.getElementById('scorebug-yellow')!;
    this.redScoreEl = document.getElementById('red-score')!;
    this.yellowScoreEl = document.getElementById('yellow-score')!;
    this.redHammerEl = document.getElementById('red-hammer')!;
    this.yellowHammerEl = document.getElementById('yellow-hammer')!;
    this.redTurnDotEl = document.getElementById('red-turn-dot')!;
    this.yellowTurnDotEl = document.getElementById('yellow-turn-dot')!;
    this.redPipsEl = document.getElementById('red-pips')!;
    this.yellowPipsEl = document.getElementById('yellow-pips')!;

    this.calloutEl = document.getElementById('broadcast-callout')!;
    this.practiceBarEl = document.getElementById('practice-bar')!;

    this.fgzPillEl = document.getElementById('fgz-pill')!;
    this.shotReadoutEl = document.getElementById('shot-readout')!;
    this.scoutBtnEl = document.getElementById('btn-scout-cam') as HTMLButtonElement;
    this.muteBtnEl = document.getElementById('btn-mute') as HTMLButtonElement;

    this.actionDeckEl = document.getElementById('action-deck')!;
    this.aimControlsEl = document.getElementById('aim-controls')!;
    this.sweepControlsEl = document.getElementById('sweep-controls')!;
    this.aiStatusEl = document.getElementById('ai-status-bar')!;
    this.aiStatusTextEl = document.getElementById('ai-status-text')!;

    this.cwBtnEl = document.getElementById('btn-turn-cw') as HTMLButtonElement;
    this.ccwBtnEl = document.getElementById('btn-turn-ccw') as HTMLButtonElement;
    this.powerTelemetryEl = document.getElementById('power-telemetry')!;
    this.gaugeFillEl = document.getElementById('gauge-fill')!;
    this.gaugeMarkerEl = document.getElementById('gauge-target-marker')!;
    this.launchBtnEl = document.getElementById('btn-launch') as HTMLButtonElement;

    this.sweepHeatFillEl = document.getElementById('sweep-heat-fill')!;
    this.sweepSpeedEl = document.getElementById('sweep-speed-readout')!;
    this.biasCurlEl = document.getElementById('bias-curl')!;
    this.biasCenterEl = document.getElementById('bias-center')!;
    this.biasHoldEl = document.getElementById('bias-hold')!;
    this.sweepBtnEl = document.getElementById('btn-sweep') as HTMLButtonElement;
    this.ffBtnEl = document.getElementById('btn-ff') as HTMLButtonElement;

    this.endModalEl = document.getElementById('end-modal')!;
    this.endModalTitleEl = document.getElementById('end-modal-title')!;
    this.endModalSubEl = document.getElementById('end-modal-sub')!;
    this.endScoreTableEl = document.getElementById('end-scoreboard-table')!;
    this.endNextBtnEl = document.getElementById('btn-end-next') as HTMLButtonElement;

    this.settingsModalEl = document.getElementById('settings-modal')!;

    this.minimap = new HouseMinimap(
      document.getElementById('house-minimap-canvas') as HTMLCanvasElement
    );

    this.buildWeightTicks();
    this.bindEvents();
  }

  private buildWeightTicks(): void {
    const ticksContainer = document.getElementById('gauge-ticks')!;
    ticksContainer.innerHTML = '';
    this.tickButtons = [];

    for (const wz of WEIGHT_ZONES) {
      if (wz.id === 'back') continue;
      const pct = ((wz.speed - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)) * 100;
      const btn = document.createElement('button');
      btn.className = 'gauge-tick-btn';
      btn.style.left = `${pct.toFixed(1)}%`;
      btn.textContent = wz.shortLabel;
      btn.title = `${wz.label} (${wz.speed.toFixed(2)} m/s)`;
      btn.addEventListener('click', () => this.actions.onSelectWeightPreset(wz.speed));
      ticksContainer.appendChild(btn);
      this.tickButtons.push({ speed: wz.speed, el: btn });
    }
  }

  private bindEvents(): void {
    // Segmented setup controls on Title Screen
    this.titleScreen.querySelectorAll<HTMLElement>('.segmented').forEach((seg) => {
      const group = seg.dataset.group as keyof MatchSettings;
      seg.querySelectorAll<HTMLButtonElement>('.seg-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          seg.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          const raw = btn.dataset.val!;
          if (group === 'totalEnds') {
            this.setupState.totalEnds = Number(raw) as 2 | 4 | 8;
          } else if (group === 'rocksPerTeam') {
            this.setupState.rocksPerTeam = Number(raw) as 4 | 8;
          } else if (group === 'mode') {
            this.setupState.mode = raw as GameMode;
            const diffRow = document.getElementById('difficulty-row')!;
            diffRow.style.display = raw === 'ai' ? 'flex' : 'none';
          } else if (group === 'difficulty') {
            this.setupState.difficulty = raw as AIDifficulty;
          } else if (group === 'quality') {
            this.setupState.quality = raw as GraphicsQuality;
            this.actions.onQualityChange(this.setupState.quality);
          } else if (group === 'aimGuide') {
            this.setupState.aimGuide = raw as AimGuideMode;
            this.actions.onAimGuideChange(this.setupState.aimGuide);
          }
        });
      });
    });

    document.getElementById('play-match-btn')!.addEventListener('click', () => {
      this.actions.onStartMatch(this.getSettings());
    });

    // Turn selectors
    this.cwBtnEl.addEventListener('click', () => this.actions.onSelectTurn('cw'));
    this.ccwBtnEl.addEventListener('click', () => this.actions.onSelectTurn('ccw'));

    // Click gauge track to select reference weight
    document.getElementById('gauge-track')!.addEventListener('click', (e) => {
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const speed = MIN_SPEED + ratio * (MAX_SPEED - MIN_SPEED);
      this.actions.onSelectWeightPreset(speed);
    });

    // Hold-to-throw pointer button
    this.launchBtnEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.actions.onStartCharge();
    });
    const releaseLaunch = () => this.actions.onReleaseCharge();
    this.launchBtnEl.addEventListener('pointerup', releaseLaunch);
    this.launchBtnEl.addEventListener('pointercancel', releaseLaunch);
    this.launchBtnEl.addEventListener('pointerleave', () => {
      if (this.launchBtnEl.classList.contains('charging')) {
        releaseLaunch();
      }
    });

    // Hold-to-sweep pointer button
    this.sweepBtnEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.actions.onStartSweep();
    });
    const stopSweep = () => this.actions.onStopSweep();
    this.sweepBtnEl.addEventListener('pointerup', stopSweep);
    this.sweepBtnEl.addEventListener('pointercancel', stopSweep);
    this.sweepBtnEl.addEventListener('pointerleave', stopSweep);

    this.ffBtnEl.addEventListener('click', () => this.actions.onToggleFastForward());

    // Utilities
    this.gameHud.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest('button');
      btn?.blur();
    });

    this.scoutBtnEl.addEventListener('click', () => this.actions.onToggleScoutCam());
    document.getElementById('minimap-card')!.addEventListener('click', () =>
      this.actions.onToggleScoutCam()
    );
    document.getElementById('btn-cycle-cam')!.addEventListener('click', () =>
      this.actions.onCycleCamera()
    );
    this.muteBtnEl.addEventListener('click', () => this.actions.onToggleMute());
    document.getElementById('btn-settings')!.addEventListener('click', () =>
      this.actions.onOpenSettings()
    );

    // Practice presets
    this.practiceBarEl.querySelectorAll<HTMLButtonElement>('.practice-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.actions.onLoadPracticePreset(btn.dataset.preset!);
      });
    });

    // End Summary buttons
    this.endNextBtnEl.addEventListener('click', () => this.actions.onNextEnd());
    document.getElementById('btn-end-menu')!.addEventListener('click', () => {
      this.hideEndModal();
      this.actions.onReturnToMenu();
    });

    // Settings modal controls
    this.settingsModalEl
      .querySelectorAll<HTMLElement>('.segmented[data-settings-group]')
      .forEach((seg) => {
        const group = seg.dataset.settingsGroup!;
        seg.querySelectorAll<HTMLButtonElement>('.seg-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            seg.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            const val = btn.dataset.val!;
            if (group === 'quality') {
              this.setupState.quality = val as GraphicsQuality;
              this.actions.onQualityChange(this.setupState.quality);
            } else if (group === 'aimGuide') {
              this.setupState.aimGuide = val as AimGuideMode;
              this.actions.onAimGuideChange(this.setupState.aimGuide);
            }
          });
        });
      });

    (document.getElementById('settings-volume') as HTMLInputElement).addEventListener(
      'input',
      (e) => {
        const val = Number((e.target as HTMLInputElement).value) / 100;
        this.actions.onVolumeChange(val);
      }
    );

    document.getElementById('btn-settings-resume')!.addEventListener('click', () =>
      this.actions.onCloseSettings()
    );
    document.getElementById('btn-settings-restart')!.addEventListener('click', () => {
      this.actions.onCloseSettings();
      this.actions.onRestartEnd();
    });
    document.getElementById('btn-settings-menu')!.addEventListener('click', () => {
      this.actions.onCloseSettings();
      this.actions.onReturnToMenu();
    });
  }

  public showTitleScreen(): void {
    this.titleScreen.classList.remove('hidden');
    this.gameHud.classList.add('hidden');
    this.hideEndModal();
    this.hideSettingsModal();
  }

  public showGameHUD(): void {
    this.titleScreen.classList.add('hidden');
    this.gameHud.classList.remove('hidden');
  }

  public showCallout(text: string, durationMs: number = 2800): void {
    this.calloutEl.textContent = text;
    this.calloutEl.classList.add('visible');
    if (this.calloutTimer !== null) {
      window.clearTimeout(this.calloutTimer);
    }
    this.calloutTimer = window.setTimeout(() => {
      this.calloutEl.classList.remove('visible');
      this.calloutTimer = null;
    }, durationMs);
  }

  public showEndModal(
    isMatchOver: boolean,
    endResult: EndScoreResult,
    nextHammer: Team,
    endScores: Array<{ red: number; yellow: number }>,
    redTotal: number,
    yellowTotal: number,
    totalEnds: number
  ): void {
    const kicker = document.getElementById('end-modal-kicker')!;
    const displayCols = Math.max(totalEnds, endScores.length);
    if (isMatchOver) {
      kicker.textContent = 'FINAL SCORE';
      if (redTotal > yellowTotal) {
        this.endModalTitleEl.textContent = `TEAM RED WINS ${redTotal} – ${yellowTotal}`;
      } else if (yellowTotal > redTotal) {
        this.endModalTitleEl.textContent = `TEAM GOLD WINS ${yellowTotal} – ${redTotal}`;
      } else {
        this.endModalTitleEl.textContent = `TIED MATCH ${redTotal} – ${yellowTotal}`;
      }
      this.endModalSubEl.textContent = 'Championship match complete.';
      this.endNextBtnEl.textContent = 'PLAY AGAIN';
    } else {
      const isExtra = endScores.length > totalEnds;
      const goingToExtra = endScores.length >= totalEnds && redTotal === yellowTotal;
      kicker.textContent = isExtra
        ? 'EXTRA END COMPLETE'
        : `END ${endScores.length} OF ${totalEnds} COMPLETE`;
      if (endResult.winner) {
        const wName = TEAM_DISPLAY[endResult.winner].name;
        const marginText =
          endResult.closestMarginMeters !== null
            ? ` • Margin ${(endResult.closestMarginMeters * 100).toFixed(1)} cm`
            : '';
        this.endModalTitleEl.textContent = `${wName} SCORES ${endResult.points}`;
        this.endModalSubEl.textContent = goingToExtra
          ? `Tied! Heading to Extra End • Hammer: ${TEAM_DISPLAY[nextHammer].name}`
          : `Hammer held by ${TEAM_DISPLAY[nextHammer].name}${marginText}`;
      } else {
        this.endModalTitleEl.textContent = 'BLANK END (0 – 0)';
        this.endModalSubEl.textContent = goingToExtra
          ? `Tied! Heading to Extra End • Hammer: ${TEAM_DISPLAY[nextHammer].name}`
          : `${TEAM_DISPLAY[nextHammer].name} retains the Hammer`;
      }
      this.endNextBtnEl.textContent = goingToExtra ? 'PLAY EXTRA END' : 'NEXT END';
    }

    // Build classic curling end-by-end scoreboard
    let headRow = '<th>TEAM</th>';
    let redRow = '<td>TEAM RED</td>';
    let yelRow = '<td>TEAM GOLD</td>';

    for (let i = 0; i < displayCols; i++) {
      headRow += `<th>${i >= totalEnds ? 'EE' : i + 1}</th>`;
      const rec = endScores[i];
      redRow += `<td>${rec ? rec.red : '–'}</td>`;
      yelRow += `<td>${rec ? rec.yellow : '–'}</td>`;
    }
    headRow += '<th>TOT</th>';
    redRow += `<td class="total-col">${redTotal}</td>`;
    yelRow += `<td class="total-col">${yellowTotal}</td>`;

    this.endScoreTableEl.innerHTML = `
      <thead><tr>${headRow}</tr></thead>
      <tbody><tr>${redRow}</tr><tr>${yelRow}</tr></tbody>
    `;

    this.endModalEl.classList.add('open');
  }

  public hideEndModal(): void {
    this.endModalEl.classList.remove('open');
  }

  public showSettingsModal(): void {
    this.settingsModalEl.classList.add('open');
  }

  public hideSettingsModal(): void {
    this.settingsModalEl.classList.remove('open');
  }

  public isSettingsOpen(): boolean {
    return this.settingsModalEl.classList.contains('open');
  }

  public updateHUD(state: HUDState): void {
    this.endLabelEl.textContent =
      state.mode === 'practice'
        ? 'PRACTICE LAB'
        : state.currentEnd > state.totalEnds
          ? 'EXTRA END'
          : `END ${state.currentEnd} / ${state.totalEnds}`;

    this.redScoreEl.textContent = String(state.redScore);
    this.yellowScoreEl.textContent = String(state.yellowScore);

    this.redRowEl.classList.toggle('active-turn', state.activeTeam === 'red');
    this.yellowRowEl.classList.toggle('active-turn', state.activeTeam === 'yellow');

    this.redHammerEl.style.display = state.hammer === 'red' ? 'inline-block' : 'none';
    this.yellowHammerEl.style.display = state.hammer === 'yellow' ? 'inline-block' : 'none';

    this.redTurnDotEl.style.display = state.activeTeam === 'red' ? 'inline-block' : 'none';
    this.yellowTurnDotEl.style.display = state.activeTeam === 'yellow' ? 'inline-block' : 'none';

    const renderPips = (el: HTMLElement, team: Team, remaining: number) => {
      let html = '';
      for (let i = 0; i < state.rocksPerTeam; i++) {
        const filled = i < remaining ? 'filled' : '';
        html += `<span class="rock-pip ${team} ${filled}"></span>`;
      }
      el.innerHTML = html;
    };
    renderPips(this.redPipsEl, 'red', state.redRocksRemaining);
    renderPips(this.yellowPipsEl, 'yellow', state.yellowRocksRemaining);

    // Practice bar
    this.practiceBarEl.style.display = state.mode === 'practice' ? 'flex' : 'none';

    // FGZ & House Score Readout
    const fgzActive = state.rockNumberInEnd <= 5;
    this.fgzPillEl.textContent = fgzActive
      ? `FGZ ${state.rockNumberInEnd}/5`
      : 'FGZ CLEAR';
    this.fgzPillEl.style.opacity = fgzActive ? '1' : '0.6';

    if (state.endScorePreview.winner) {
      const badge = TEAM_DISPLAY[state.endScorePreview.winner].badgeText;
      this.shotReadoutEl.textContent = `${badge} +${state.endScorePreview.points}`;
      this.shotReadoutEl.style.color =
        state.endScorePreview.winner === 'red' ? '#ff6978' : '#fde047';
    } else {
      this.shotReadoutEl.textContent = 'OPEN HOUSE';
      this.shotReadoutEl.style.color = '#9eb3c9';
    }

    this.scoutBtnEl.classList.toggle('active', state.scoutCamActive);
    this.muteBtnEl.textContent = state.muted ? 'MUTED' : 'AUDIO';
    this.muteBtnEl.classList.toggle('active', !state.muted);

    // Minimap render
    this.minimap.render(
      state.stones,
      state.endScorePreview.scoringStoneIds,
      state.targetX
    );

    // Bottom Context Action Bar
    if (state.phase === 'END_SUMMARY' || state.phase === 'MATCH_OVER' || state.phase === 'MENU') {
      this.actionDeckEl.style.display = 'none';
      return;
    }

    this.actionDeckEl.style.display = 'block';

    if (state.isAIActive) {
      this.aimControlsEl.style.display = 'none';
      this.sweepControlsEl.style.display = 'none';
      this.aiStatusEl.style.display = 'flex';
      this.aiStatusTextEl.textContent =
        state.phase === 'SLIDING'
          ? state.sweepIntensity > 0.1
            ? 'TEAM GOLD AI • SWEEPING HARD!'
            : 'TEAM GOLD AI • TRACKING LINE'
          : state.phase === 'DELIVERING'
            ? 'TEAM GOLD AI • DELIVERING STONE'
            : 'TEAM GOLD AI • READING THE HOUSE';
      return;
    }

    this.aiStatusEl.style.display = 'none';

    if (state.phase === 'AIM' || state.phase === 'CHARGING') {
      this.aimControlsEl.style.display = 'grid';
      this.sweepControlsEl.style.display = 'none';

      this.cwBtnEl.classList.toggle('active', state.turn === 'cw');
      this.ccwBtnEl.classList.toggle('active', state.turn === 'ccw');

      const targetPct =
        ((state.targetSpeed - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)) * 100;
      this.gaugeMarkerEl.style.left = `${Math.max(0, Math.min(100, targetPct)).toFixed(1)}%`;

      const fillPct = state.chargingActive ? state.chargeRatio * 100 : 0;
      this.gaugeFillEl.style.width = `${fillPct.toFixed(1)}%`;

      const currentLiveSpeed =
        MIN_SPEED + state.chargeRatio * (MAX_SPEED - MIN_SPEED);
      this.powerTelemetryEl.textContent = state.chargingActive
        ? `POWER ${currentLiveSpeed.toFixed(2)} m/s`
        : `GUIDE ${state.targetSpeed.toFixed(2)} m/s`;

      this.launchBtnEl.classList.toggle('charging', state.chargingActive);

      // Highlight closest weight zone tick
      let bestDist = Infinity;
      let bestBtn: HTMLButtonElement | null = null;
      for (const tb of this.tickButtons) {
        tb.el.classList.remove('active');
        const d = Math.abs(tb.speed - state.targetSpeed);
        if (d < bestDist) {
          bestDist = d;
          bestBtn = tb.el;
        }
      }
      if (bestBtn && bestDist < 0.35) bestBtn.classList.add('active');
    } else if (state.phase === 'SLIDING') {
      this.aimControlsEl.style.display = 'none';
      this.sweepControlsEl.style.display = 'grid';

      this.sweepHeatFillEl.style.width = `${(state.sweepHeat * 100).toFixed(0)}%`;
      this.sweepSpeedEl.textContent = `${state.stoneSpeed.toFixed(2)} m/s`;
      this.sweepBtnEl.classList.toggle('sweeping', state.sweepIntensity > 0.1);
      this.ffBtnEl.classList.toggle('active', state.fastForward);

      this.biasCurlEl.classList.toggle('active', state.sweepBias < -0.2);
      this.biasCenterEl.classList.toggle('active', Math.abs(state.sweepBias) <= 0.2);
      this.biasHoldEl.classList.toggle('active', state.sweepBias > 0.2);
    } else {
      // DELIVERING / SETTLING
      this.aimControlsEl.style.display = 'none';
      this.sweepControlsEl.style.display = 'none';
      this.aiStatusEl.style.display = 'flex';
      this.aiStatusTextEl.textContent =
        state.phase === 'DELIVERING'
          ? `${TEAM_DISPLAY[state.activeTeam].name} • DELIVERING STONE`
          : 'SETTLING ROCKS...';
    }
  }
}
