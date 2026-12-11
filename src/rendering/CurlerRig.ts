import * as THREE from 'three';
import {
  FAR_BACK_LINE_Z,
  FAR_TEE_LINE_Z,
  HALF_SHEET_WIDTH,
  HOG_LINE_Z,
  Team,
  TurnDirection,
} from '../constants/curling';
import { SpriteAsset, TextureManager } from './TextureManager';

interface SpriteCutout {
  root: THREE.Group;
  card: THREE.Mesh;
  shadow: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  depthMatRed: THREE.MeshDepthMaterial;
  depthMatGold: THREE.MeshDepthMaterial;
  redSprite: SpriteAsset;
  goldSprite: SpriteAsset;
  baseHeight: number;
  currentTeam: Team;
}

export class CurlerRigManager {
  private group = new THREE.Group();
  private sharedCardGeo: THREE.PlaneGeometry;
  private sharedShadowGeo: THREE.PlaneGeometry;
  private targetRingGeo: THREE.RingGeometry;
  private targetRingMat: THREE.MeshBasicMaterial;
  private targetRingMesh: THREE.Mesh;

  private skip: SpriteCutout;
  private deliverer: SpriteCutout;
  private sweeperL: SpriteCutout;
  private sweeperR: SpriteCutout;

  private sweepPhase = 0;
  private stridePhase = 0;
  private currentSkipX = 0;
  private currentSkipZ = FAR_TEE_LINE_Z - 0.38;

  constructor(scene: THREE.Scene, textures: TextureManager) {
    this.group.name = 'CurlingAthletesSprites';
    scene.add(this.group);

    // Bottom-anchored unit quad so y = 0 aligns flush with ice surface
    this.sharedCardGeo = new THREE.PlaneGeometry(1, 1);
    this.sharedCardGeo.translate(0, 0.5, 0);

    this.sharedShadowGeo = new THREE.PlaneGeometry(1, 1);

    const shadowMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });

    this.skip = this.createCutout(
      textures.sprites.skip_red,
      textures.sprites.skip_gold,
      1.74,
      0.78,
      0.52,
      shadowMat
    );
    this.deliverer = this.createCutout(
      textures.sprites.deliverer_red,
      textures.sprites.deliverer_gold,
      1.16,
      1.35,
      0.68,
      shadowMat
    );
    this.sweeperL = this.createCutout(
      textures.sprites.sweeper_red,
      textures.sprites.sweeper_gold,
      1.56,
      0.86,
      0.54,
      shadowMat
    );
    this.sweeperR = this.createCutout(
      textures.sprites.sweeper_red,
      textures.sprites.sweeper_gold,
      1.56,
      0.86,
      0.54,
      shadowMat
    );

    // Subtle Skip aim marker ring at the far tee line
    this.targetRingGeo = new THREE.RingGeometry(0.11, 0.16, 32);
    this.targetRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.targetRingMesh = new THREE.Mesh(this.targetRingGeo, this.targetRingMat);
    this.targetRingMesh.rotation.x = -Math.PI / 2;
    this.targetRingMesh.position.set(0, 0.009, FAR_TEE_LINE_Z);
    this.targetRingMesh.renderOrder = 6;

    this.group.add(
      this.skip.root,
      this.deliverer.root,
      this.sweeperL.root,
      this.sweeperR.root,
      this.targetRingMesh
    );

    this.hideAll();
  }

  private createCutout(
    redSprite: SpriteAsset,
    goldSprite: SpriteAsset,
    baseHeight: number,
    shadowW: number,
    shadowH: number,
    shadowMat: THREE.MeshBasicMaterial
  ): SpriteCutout {
    const root = new THREE.Group();

    const material = new THREE.MeshStandardMaterial({
      map: redSprite.texture,
      emissive: 0xffffff,
      emissiveMap: redSprite.texture,
      emissiveIntensity: 0.42,
      roughness: 0.85,
      metalness: 0.0,
      transparent: true,
      alphaTest: 0.22,
      depthWrite: true,
      side: THREE.DoubleSide,
    });

    const depthMatRed = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: redSprite.texture,
      alphaTest: 0.28,
    });

    const depthMatGold = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: goldSprite.texture,
      alphaTest: 0.28,
    });

    const card = new THREE.Mesh(this.sharedCardGeo, material);
    card.scale.set(baseHeight * redSprite.aspect, baseHeight, 1);
    card.castShadow = true;
    card.customDepthMaterial = depthMatRed;
    root.add(card);

    const shadow = new THREE.Mesh(this.sharedShadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.004;
    shadow.scale.set(shadowW, shadowH, 1);
    shadow.renderOrder = 4;
    root.add(shadow);

    return {
      root,
      card,
      shadow,
      material,
      depthMatRed,
      depthMatGold,
      redSprite,
      goldSprite,
      baseHeight,
      currentTeam: 'red',
    };
  }

  private applyTeam(cutout: SpriteCutout, team: Team): SpriteAsset {
    const asset = team === 'red' ? cutout.redSprite : cutout.goldSprite;
    if (cutout.currentTeam !== team) {
      cutout.currentTeam = team;
      cutout.material.map = asset.texture;
      cutout.material.emissiveMap = asset.texture;
      cutout.material.needsUpdate = true;
      cutout.card.customDepthMaterial =
        team === 'red' ? cutout.depthMatRed : cutout.depthMatGold;
    }
    return asset;
  }

  private billboardTowardCamera(
    cutout: SpriteCutout,
    cameraPos: THREE.Vector3,
    allowOverheadTilt: boolean = true
  ): void {
    const dx = cameraPos.x - cutout.root.position.x;
    const dz = cameraPos.z - cutout.root.position.z;
    cutout.root.rotation.y = Math.atan2(dx, dz);

    if (allowOverheadTilt) {
      const horiz = Math.hypot(dx, dz);
      const dy = Math.max(0, cameraPos.y - 0.85);
      // Pitch gently back when viewed steeply from overhead House Scout camera
      const pitch = dy > horiz * 0.42 ? -Math.min(0.66, Math.atan2(dy, horiz) * 0.68) : 0;
      cutout.card.rotation.x = pitch;
    } else {
      cutout.card.rotation.x = 0;
    }
  }

  public hideAll(): void {
    this.skip.root.visible = false;
    this.deliverer.root.visible = false;
    this.sweeperL.root.visible = false;
    this.sweeperR.root.visible = false;
    this.targetRingMesh.visible = false;
  }

  public updateSkip(
    visible: boolean,
    team: Team,
    targetX: number,
    turn: TurnDirection,
    stoneZ: number | null,
    cameraPos: THREE.Vector3,
    dt: number
  ): void {
    this.skip.root.visible = visible;
    if (!visible) {
      this.targetRingMesh.visible = false;
      return;
    }

    const asset = this.applyTeam(this.skip, team);

    const shouldClear = stoneZ !== null && stoneZ < -3.0;
    const desiredX = shouldClear ? (targetX >= 0 ? 1.48 : -1.48) : targetX;
    const desiredZ = shouldClear ? FAR_BACK_LINE_Z - 1.15 : FAR_TEE_LINE_Z - 0.36;

    const k = 1 - Math.exp(-8.0 * dt);
    this.currentSkipX += (desiredX - this.currentSkipX) * k;
    this.currentSkipZ += (desiredZ - this.currentSkipZ) * k;

    this.skip.root.position.set(this.currentSkipX, 0, this.currentSkipZ);
    this.billboardTowardCamera(this.skip, cameraPos, true);

    const w = this.skip.baseHeight * asset.aspect;
    // Flip Skip sprite horizontally to signal In-Turn (CW) vs Out-Turn (CCW)
    const dirSign = turn === 'cw' ? 1 : -1;
    this.skip.card.scale.set(dirSign * w, this.skip.baseHeight, 1);

    this.targetRingMesh.visible = !shouldClear;
    if (!shouldClear) {
      this.targetRingMesh.position.set(targetX, 0.009, FAR_TEE_LINE_Z);
      this.targetRingMat.color.setHex(team === 'red' ? 0x38bdf8 : 0xfacc15);
    }
  }

  public updateDeliverer(
    mode: 'hidden' | 'crouch' | 'slide',
    team: Team,
    stoneX: number,
    stoneZ: number,
    aimAngleY: number,
    slideProgress: number,
    chargeRatio: number,
    cameraPos: THREE.Vector3
  ): void {
    if (mode === 'hidden') {
      this.deliverer.root.visible = false;
      return;
    }

    this.deliverer.root.visible = true;
    const asset = this.applyTeam(this.deliverer, team);
    const w = this.deliverer.baseHeight * asset.aspect;

    // Position lunge cutout slightly right & behind so extended hand frames the 3D stone cleanly
    const sinA = Math.sin(aimAngleY);
    const cosA = Math.cos(aimAngleY);
    const localOffsetX = 0.52;
    const localOffsetZ = 0.46;
    this.deliverer.root.position.set(
      stoneX + localOffsetX * cosA + localOffsetZ * sinA,
      0,
      stoneZ - localOffsetX * sinA + localOffsetZ * cosA
    );

    // Angle cutout along delivery direction (-0.44 aligns left-pointing lunge down-sheet toward -Z)
    this.deliverer.root.rotation.y = aimAngleY - 0.44;
    void cameraPos;

    if (mode === 'crouch') {
      const coil = 1.0 - Math.max(0, Math.min(1, chargeRatio)) * 0.06;
      this.deliverer.card.scale.set(w, this.deliverer.baseHeight * coil, 1);
      this.deliverer.card.rotation.x = 0;
      this.deliverer.card.rotation.z = chargeRatio * 0.04;
    } else {
      const lunge = Math.min(1, slideProgress * 1.25);
      this.deliverer.card.scale.set(w * (1 + 0.04 * lunge), this.deliverer.baseHeight * (0.96 - 0.03 * lunge), 1);
      this.deliverer.card.rotation.z = 0.06 * lunge;
      this.deliverer.card.rotation.x = -0.05 * lunge;
    }
  }

  public updateSweepers(
    visible: boolean,
    team: Team,
    stoneX: number,
    stoneZ: number,
    stoneSpeed: number,
    sweepIntensity: number,
    sweepBias: number,
    cameraPos: THREE.Vector3,
    dt: number
  ): THREE.Vector3[] {
    const broomWorldPositions: THREE.Vector3[] = [];
    if (!visible || stoneZ > HOG_LINE_Z + 0.8 || stoneZ < FAR_BACK_LINE_Z + 0.5) {
      this.sweeperL.root.visible = false;
      this.sweeperR.root.visible = false;
      return broomWorldPositions;
    }

    this.sweeperL.root.visible = true;
    this.sweeperR.root.visible = true;
    const assetL = this.applyTeam(this.sweeperL, team);
    const assetR = this.applyTeam(this.sweeperR, team);

    this.stridePhase += dt * Math.max(2.5, stoneSpeed * 2.2);
    if (sweepIntensity > 0.05) {
      this.sweepPhase += dt * (28 + sweepIntensity * 18);
    }

    const updateSide = (cutout: SpriteCutout, asset: SpriteAsset, side: -1 | 1, phaseOff: number) => {
      const rawX = stoneX + side * 0.56;
      const clampedX = Math.max(-HALF_SHEET_WIDTH + 0.36, Math.min(HALF_SHEET_WIDTH - 0.36, rawX));
      const posZ = stoneZ - 0.22;

      const strideBob = Math.abs(Math.sin(this.stridePhase + phaseOff)) * Math.min(0.045, stoneSpeed * 0.008);
      const biasScale =
        side === -1 ? Math.max(0.45, 1 - sweepBias * 0.35) : Math.max(0.45, 1 + sweepBias * 0.35);
      const effort = sweepIntensity * biasScale;

      const scrubX = effort > 0.05 ? Math.sin(this.sweepPhase + phaseOff) * 0.13 * Math.min(1, effort) : 0;
      const scrubSquash = effort > 0.05 ? 0.94 - Math.abs(Math.sin(this.sweepPhase + phaseOff)) * 0.05 : 1.0;

      cutout.root.position.set(clampedX + scrubX, strideBob, posZ);
      this.billboardTowardCamera(cutout, cameraPos, true);

      const w = cutout.baseHeight * asset.aspect;
      // Left sweeper faces inward (+1); Right sweeper mirrors inward (-1) toward center stone
      cutout.card.scale.set(-side * w, cutout.baseHeight * scrubSquash, 1);
      cutout.card.rotation.z =
        effort > 0.05 ? Math.cos(this.sweepPhase + phaseOff) * 0.075 : Math.sin(this.stridePhase + phaseOff) * 0.025;

      if (effort > 0.05) {
        broomWorldPositions.push(new THREE.Vector3(stoneX + side * 0.12 + scrubX * 0.5, 0.015, stoneZ - 0.30));
      }
    };

    updateSide(this.sweeperL, assetL, -1, 0);
    updateSide(this.sweeperR, assetR, 1, Math.PI * 0.5);

    return broomWorldPositions;
  }

  public dispose(): void {
    this.sharedCardGeo.dispose();
    this.sharedShadowGeo.dispose();
    this.targetRingGeo.dispose();
    this.targetRingMat.dispose();

    for (const c of [this.skip, this.deliverer, this.sweeperL, this.sweeperR]) {
      c.material.dispose();
      c.depthMatRed.dispose();
      c.depthMatGold.dispose();
      (c.shadow.material as THREE.Material).dispose();
    }

    this.group.parent?.remove(this.group);
  }
}
