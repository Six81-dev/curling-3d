import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  FAR_TEE_LINE_Z,
  GraphicsQuality,
  HALF_SHEET_WIDTH,
  TEE_LINE_Z,
} from '../constants/curling';
import { StoneBody } from '../physics/CurlingPhysics';
import { ArenaElements, buildArena } from './ArenaBuilder';
import { CameraDirector } from './CameraDirector';
import { CurlerRigManager } from './CurlerRig';
import { ParticleSystem } from './ParticleSystem';
import { HogLedStatus, StoneMeshFactory, StoneVisual } from './StoneMesh';
import { TextureManager } from './TextureManager';

export class SceneManager {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly textures: TextureManager;
  public readonly cameraDirector: CameraDirector;
  public curlers!: CurlerRigManager;
  public readonly particles: ParticleSystem;
  public readonly isSoftwareRenderer: boolean;

  private container: HTMLElement;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private arena!: ArenaElements;
  private stoneFactory!: StoneMeshFactory;
  private stoneVisuals = new Map<string, StoneVisual>();
  private quality: GraphicsQuality;
  private adaptiveLowDuty = false;
  private slowFrameStreak = 0;

  private raycaster = new THREE.Raycaster();
  private icePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, initialQuality: GraphicsQuality = 'ultra') {
    this.container = container;
    this.quality = initialQuality;

    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });

    const gl = this.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const unmasked = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    const stdRenderer = String(gl.getParameter(gl.RENDERER) || '');
    const combinedRenderer = `${unmasked} ${stdRenderer}`;
    this.isSoftwareRenderer = /swiftshader|llvmpipe|softpipe|software|mesa offscreen|basic render/i.test(
      combinedRenderer
    );

    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    if (this.isSoftwareRenderer) {
      this.renderer.shadowMap.type = THREE.BasicShadowMap;
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.shadowMap.needsUpdate = true;
    } else {
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    this.renderer.setSize(width, height);
    this.applyPixelRatio();

    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070d16);
    this.scene.fog = new THREE.FogExp2(0x09121f, 0.0085);

    this.cameraDirector = new CameraDirector(width / height);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.cameraDirector.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.22,
      0.42,
      0.88
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.textures = new TextureManager();
    this.particles = new ParticleSystem(this.scene);

    this.setupLighting();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
  }

  public async init(): Promise<void> {
    await this.textures.loadAll(this.renderer);
    this.scene.environment = this.textures.envMap;
    this.scene.environmentIntensity = 0.85;

    this.arena = buildArena(this.scene, this.textures, this.quality);
    this.curlers = new CurlerRigManager(this.scene, this.textures);
    this.particles.setSpriteTexture(this.textures.frostSprayMap);
    this.stoneFactory = new StoneMeshFactory(this.textures);
    this.setQuality(this.quality);
    this.requestShadowUpdate();
  }

  public isLowDutyMode(): boolean {
    return this.isSoftwareRenderer || this.adaptiveLowDuty;
  }

  public requestShadowUpdate(): void {
    this.renderer.shadowMap.needsUpdate = true;
  }

  private enableAdaptiveLowDuty(): void {
    if (this.adaptiveLowDuty) return;
    this.adaptiveLowDuty = true;
    this.renderer.shadowMap.type = THREE.BasicShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.setQuality(this.quality);
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0xdceeff, 0x1a2838, 0.62);
    this.scene.add(hemi);

    // Main overhead broadcast key light casting crisp shadows across full sheet
    const keyLight = new THREE.DirectionalLight(0xf6faff, 1.85);
    keyLight.position.set(5.5, 14.5, 2.0);
    keyLight.target.position.set(0, 0, -2.0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 34;
    keyLight.shadow.camera.left = -4.5;
    keyLight.shadow.camera.right = 4.5;
    keyLight.shadow.camera.top = 23;
    keyLight.shadow.camera.bottom = -23;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.scene.add(keyLight);
    this.scene.add(keyLight.target);

    // Warm rim/fill light for stone handle bevel separation
    const rimLight = new THREE.DirectionalLight(0xffead2, 0.50);
    rimLight.position.set(-7.5, 9.0, -14.0);
    this.scene.add(rimLight);

    // Specular overhead ice pools aligned with ceiling light banks
    const pools: Array<[number, number, number]> = [
      [0, 9.5, FAR_TEE_LINE_Z],
      [0, 9.5, 0],
      [0, 9.5, TEE_LINE_Z],
    ];
    for (const [px, py, pz] of pools) {
      const pt = new THREE.PointLight(0xeef6ff, 18, 28, 1.75);
      pt.position.set(px, py, pz);
      this.scene.add(pt);
    }
  }

  private applyPixelRatio(): void {
    if (this.isLowDutyMode()) {
      this.renderer.setPixelRatio(1);
      return;
    }
    const maxDpr = this.quality === 'ultra' ? 2 : this.quality === 'high' ? 1.5 : 1;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  }

  public setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    this.applyPixelRatio();
    const usePostAndReflector = !this.isLowDutyMode() && quality !== 'performance';
    this.bloomPass.enabled = usePostAndReflector;
    this.arena?.setQuality(usePostAndReflector ? quality : 'performance');
    this.handleResize();
  }

  public getArena(): ArenaElements {
    return this.arena;
  }

  public syncStones(stones: StoneBody[], ledOverrides?: Map<string, HogLedStatus>): void {
    if (!this.stoneFactory) return;

    const activeIds = new Set<string>();
    for (const s of stones) {
      activeIds.add(s.id);
      let vis = this.stoneVisuals.get(s.id);
      if (!vis) {
        vis = this.stoneFactory.createStone(s.team);
        this.scene.add(vis.group);
        this.stoneVisuals.set(s.id, vis);
      }

      vis.group.visible = s.inPlay;
      if (s.inPlay) {
        vis.group.position.set(s.x, 0, s.z);
        vis.bodyGroup.rotation.y = s.angle;
        const ledStatus =
          ledOverrides?.get(s.id) ?? (s.hasCrossedFarHog ? 'clean' : 'idle');
        vis.setLedStatus(ledStatus);
      }
    }

    for (const [id, vis] of this.stoneVisuals.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(vis.group);
        vis.dispose();
        this.stoneVisuals.delete(id);
      }
    }
  }

  public clearAllStones(): void {
    for (const vis of this.stoneVisuals.values()) {
      this.scene.remove(vis.group);
      vis.dispose();
    }
    this.stoneVisuals.clear();
  }

  /**
   * Raycasts pointer position onto the ice sheet plane (y = 0) and returns clamped world coords.
   */
  public raycastIcePlane(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.cameraDirector.camera);
    const hit = new THREE.Vector3();
    const ok = this.raycaster.ray.intersectPlane(this.icePlane, hit);
    if (!ok) return null;
    if (Math.abs(hit.x) > HALF_SHEET_WIDTH + 0.5) return null;

    return { x: hit.x, z: hit.z };
  }

  public render(): number {
    const t0 = performance.now();
    if (this.quality === 'performance' || this.isLowDutyMode()) {
      this.renderer.render(this.scene, this.cameraDirector.camera);
    } else {
      this.composer.render();
    }
    const elapsedMs = performance.now() - t0;
    if (!this.adaptiveLowDuty && elapsedMs > 75) {
      this.slowFrameStreak++;
      if (this.slowFrameStreak >= 3) {
        this.enableAdaptiveLowDuty();
      }
    } else {
      this.slowFrameStreak = 0;
    }
    return elapsedMs;
  }

  public handleResize(): void {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);

    this.cameraDirector.setAspect(w / h);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(w, h);
  }

  public dispose(): void {
    this.resizeObserver.disconnect();
    this.clearAllStones();
    this.stoneFactory?.dispose();
    this.arena?.dispose();
    this.curlers?.dispose();
    this.particles.dispose();
    this.textures.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
