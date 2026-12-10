import * as THREE from 'three';
import {
  FAR_BACK_LINE_Z,
  FAR_TEE_LINE_Z,
  HACK_Z,
  HALF_SHEET_WIDTH,
  HOG_LINE_Z,
  Team,
  TurnDirection,
} from '../constants/curling';

interface AthleteParts {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftKnee: THREE.Group;
  rightKnee: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  broomGroup: THREE.Group;
  broomHead: THREE.Mesh;
  jacketMat: THREE.MeshStandardMaterial;
  beanieMat: THREE.MeshStandardMaterial;
  broomPadMat: THREE.MeshStandardMaterial;
}

export class CurlerRigManager {
  private group = new THREE.Group();
  private skip: AthleteParts;
  private deliverer: AthleteParts;
  private sweeperL: AthleteParts;
  private sweeperR: AthleteParts;

  private sharedGeos: THREE.BufferGeometry[] = [];
  private sharedMats: THREE.Material[] = [];

  private sweepPhase = 0;
  private stridePhase = 0;
  private currentSkipX = 0;
  private currentSkipZ = FAR_TEE_LINE_Z - 0.65;

  constructor(scene: THREE.Scene) {
    this.group.name = 'CurlingAthletes';
    scene.add(this.group);

    this.skip = this.createAthlete('red', true);
    this.deliverer = this.createAthlete('red', false);
    this.sweeperL = this.createAthlete('red', true);
    this.sweeperR = this.createAthlete('red', true);

    this.group.add(
      this.skip.root,
      this.deliverer.root,
      this.sweeperL.root,
      this.sweeperR.root
    );

    this.hideAll();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.sharedGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.sharedMats.push(m);
    return m;
  }

  private createAthlete(team: Team, withBroom: boolean): AthleteParts {
    const root = new THREE.Group();
    const hips = new THREE.Group();
    hips.position.y = 0.90;
    root.add(hips);

    const jacketColor = team === 'red' ? 0xc81d25 : 0xe5a912;
    const jacketMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: jacketColor, roughness: 0.55, metalness: 0.05 })
    );
    const pantsMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x161d29, roughness: 0.72, metalness: 0.04 })
    );
    const stripeMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.48 })
    );
    const skinMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xefc3a8, roughness: 0.65 })
    );
    const beanieMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: jacketColor, roughness: 0.8 })
    );
    const shoeMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55 })
    );
    const broomShaftMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.28, metalness: 0.7 })
    );
    const broomPadMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: jacketColor, roughness: 0.45 })
    );

    // Torso
    const torso = new THREE.Group();
    hips.add(torso);
    const chestGeo = this.trackGeo(new THREE.CapsuleGeometry(0.165, 0.34, 6, 12));
    const chest = new THREE.Mesh(chestGeo, jacketMat);
    chest.position.y = 0.26;
    chest.scale.set(1.18, 1.0, 0.76);
    chest.castShadow = true;
    torso.add(chest);

    // Crisp Olympic chest chevron band
    const bandGeo = this.trackGeo(new THREE.BoxGeometry(0.39, 0.075, 0.255));
    const band = new THREE.Mesh(bandGeo, stripeMat);
    band.position.y = 0.31;
    torso.add(band);

    // Head + beanie
    const head = new THREE.Group();
    head.position.set(0, 0.57, 0);
    torso.add(head);

    const headGeo = this.trackGeo(new THREE.SphereGeometry(0.115, 14, 12));
    const headMesh = new THREE.Mesh(headGeo, skinMat);
    headMesh.castShadow = true;
    head.add(headMesh);

    const beanieGeo = this.trackGeo(
      new THREE.SphereGeometry(0.122, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56)
    );
    const beanie = new THREE.Mesh(beanieGeo, beanieMat);
    beanie.position.y = 0.015;
    beanie.rotation.x = -0.15;
    head.add(beanie);

    // Articulated Legs
    const thighGeo = this.trackGeo(new THREE.CapsuleGeometry(0.078, 0.28, 4, 10));
    const shinGeo = this.trackGeo(new THREE.CapsuleGeometry(0.064, 0.28, 4, 10));
    const footGeo = this.trackGeo(new THREE.BoxGeometry(0.10, 0.075, 0.24));

    const buildLeg = (xOffset: number) => {
      const leg = new THREE.Group();
      leg.position.set(xOffset, -0.02, 0);
      const thigh = new THREE.Mesh(thighGeo, pantsMat);
      thigh.position.y = -0.21;
      thigh.castShadow = true;
      leg.add(thigh);

      const knee = new THREE.Group();
      knee.position.set(0, -0.43, 0);
      leg.add(knee);

      const shin = new THREE.Mesh(shinGeo, pantsMat);
      shin.position.y = -0.21;
      shin.castShadow = true;
      knee.add(shin);

      const shoe = new THREE.Mesh(footGeo, shoeMat);
      shoe.position.set(0, -0.43, -0.04);
      shoe.castShadow = true;
      knee.add(shoe);

      hips.add(leg);
      return { leg, knee };
    };

    const left = buildLeg(-0.115);
    const right = buildLeg(0.115);

    // Articulated Arms
    const armGeo = this.trackGeo(new THREE.CapsuleGeometry(0.052, 0.42, 4, 10));
    const gloveGeo = this.trackGeo(new THREE.SphereGeometry(0.056, 10, 8));

    const buildArm = (xOffset: number) => {
      const arm = new THREE.Group();
      arm.position.set(xOffset, 0.44, 0);
      const sleeve = new THREE.Mesh(armGeo, jacketMat);
      sleeve.position.y = -0.24;
      sleeve.castShadow = true;
      arm.add(sleeve);

      const glove = new THREE.Mesh(gloveGeo, pantsMat);
      glove.position.y = -0.49;
      arm.add(glove);
      torso.add(arm);
      return arm;
    };

    const leftArm = buildArm(-0.235);
    const rightArm = buildArm(0.235);

    // Carbon-fiber Curling Broom
    const broomGroup = new THREE.Group();
    const shaftGeo = this.trackGeo(new THREE.CylinderGeometry(0.015, 0.013, 1.32, 10));
    const shaft = new THREE.Mesh(shaftGeo, broomShaftMat);
    shaft.castShadow = true;
    broomGroup.add(shaft);

    const headGeoBroom = this.trackGeo(new THREE.BoxGeometry(0.25, 0.045, 0.085));
    const broomHead = new THREE.Mesh(headGeoBroom, broomPadMat);
    broomHead.position.y = -0.66;
    broomHead.castShadow = true;
    broomGroup.add(broomHead);

    broomGroup.visible = withBroom;
    root.add(broomGroup);

    return {
      root,
      hips,
      torso,
      head,
      leftLeg: left.leg,
      rightLeg: right.leg,
      leftKnee: left.knee,
      rightKnee: right.knee,
      leftArm,
      rightArm,
      broomGroup,
      broomHead,
      jacketMat,
      beanieMat,
      broomPadMat,
    };
  }

  private setAthleteTeam(a: AthleteParts, team: Team): void {
    const c = team === 'red' ? 0xc81d25 : 0xe5a912;
    a.jacketMat.color.setHex(c);
    a.beanieMat.color.setHex(c);
    a.broomPadMat.color.setHex(c);
  }

  public hideAll(): void {
    this.skip.root.visible = false;
    this.deliverer.root.visible = false;
    this.sweeperL.root.visible = false;
    this.sweeperR.root.visible = false;
  }

  public updateSkip(
    visible: boolean,
    team: Team,
    targetX: number,
    turn: TurnDirection,
    stoneZ: number | null,
    dt: number
  ): void {
    this.skip.root.visible = visible;
    if (!visible) return;

    this.setAthleteTeam(this.skip, team);

    // Skip steps smoothly behind the back line once the moving stone approaches center ice
    const shouldClear = stoneZ !== null && stoneZ < -3.0;
    const desiredX = shouldClear ? (targetX >= 0 ? 1.45 : -1.45) : targetX;
    const desiredZ = shouldClear ? FAR_BACK_LINE_Z - 1.1 : FAR_TEE_LINE_Z - 0.62;

    const k = 1 - Math.exp(-7.5 * dt);
    this.currentSkipX += (desiredX - this.currentSkipX) * k;
    this.currentSkipZ += (desiredZ - this.currentSkipZ) * k;

    this.skip.root.position.set(this.currentSkipX, 0, this.currentSkipZ);
    // Face near hack (+Z) -> default model front is -Z, so rotate PI around Y
    this.skip.root.rotation.y = Math.PI;

    // Standing attentive posture
    this.skip.hips.position.y = 0.90;
    this.skip.torso.rotation.x = 0.22;
    this.skip.leftLeg.rotation.x = 0.08;
    this.skip.rightLeg.rotation.x = -0.06;
    this.skip.leftKnee.rotation.x = -0.14;
    this.skip.rightKnee.rotation.x = -0.10;

    // Broom head planted cleanly on (0, 0.02, +0.62) in local space = (targetX, 0.02, FAR_TEE_LINE_Z) in world!
    this.skip.broomGroup.visible = !shouldClear;
    if (!shouldClear) {
      // Because skip faces +Z (rotated PI), local -Z is world +Z (down toward hack)
      this.skip.broomGroup.position.set(-0.08, 0.62, -0.34);
      this.skip.broomGroup.rotation.set(0.45, 0, 0.10);
      this.skip.rightArm.rotation.set(0.65, 0, -0.15);
      // Free arm signals curl direction! (CW = +X world = local -X)
      const signalSide = turn === 'cw' ? -1 : 1;
      this.skip.leftArm.rotation.set(0.35, 0, signalSide * 0.72);
    } else {
      this.skip.leftArm.rotation.set(0.15, 0, 0.15);
      this.skip.rightArm.rotation.set(0.15, 0, -0.15);
    }
  }

  public updateDeliverer(
    mode: 'hidden' | 'crouch' | 'slide',
    team: Team,
    stoneX: number,
    stoneZ: number,
    aimAngleY: number,
    slideProgress: number // 0..1 during delivery slide
  ): void {
    if (mode === 'hidden') {
      this.deliverer.root.visible = false;
      return;
    }

    this.deliverer.root.visible = true;
    this.setAthleteTeam(this.deliverer, team);

    // Position deliverer behind the stone along aim line (facing -Z)
    this.deliverer.root.rotation.y = aimAngleY;
    const behindOffset = mode === 'crouch' ? 0.85 : 0.72;
    this.deliverer.root.position.set(
      stoneX + Math.sin(aimAngleY) * behindOffset,
      0,
      stoneZ + Math.cos(aimAngleY) * behindOffset
    );

    this.deliverer.broomGroup.visible = true;

    if (mode === 'crouch') {
      this.deliverer.hips.position.y = 0.52;
      this.deliverer.torso.rotation.x = -0.62;
      this.deliverer.leftLeg.rotation.x = 1.15;
      this.deliverer.leftKnee.rotation.x = -1.65;
      this.deliverer.rightLeg.rotation.x = -0.55;
      this.deliverer.rightKnee.rotation.x = -0.45;
      // Right arm holds stone handle forward (-Z)
      this.deliverer.rightArm.rotation.set(1.25, 0, 0);
      this.deliverer.leftArm.rotation.set(0.45, 0, 0.32);
      // Stabilizer broom held off to left side
      this.deliverer.broomGroup.position.set(-0.42, 0.42, 0.12);
      this.deliverer.broomGroup.rotation.set(1.38, 0.18, 0.15);
    } else {
      // Smooth low Olympic lunge slide
      const lunge = Math.min(1, slideProgress * 1.35);
      this.deliverer.hips.position.y = 0.52 - 0.16 * lunge;
      this.deliverer.torso.rotation.x = -0.78;
      // Leading left foot planted forward
      this.deliverer.leftLeg.rotation.x = 1.25;
      this.deliverer.leftKnee.rotation.x = -1.55;
      // Trailing right leg extended gracefully back
      this.deliverer.rightLeg.rotation.x = -1.25 * lunge - 0.35;
      this.deliverer.rightKnee.rotation.x = -0.15;
      // Right arm reaches forward onto stone handle
      this.deliverer.rightArm.rotation.set(1.42, 0, 0);
      // Left stabilizer arm holds broom gliding flat on ice
      this.deliverer.leftArm.rotation.set(0.65, 0, 0.42);
      this.deliverer.broomGroup.position.set(-0.48, 0.28, 0.15);
      this.deliverer.broomGroup.rotation.set(1.46, 0.22, 0.12);
    }
  }

  /**
   * Updates both flanking sweepers alongside the active moving stone and returns
   * world positions of active broom heads (used for frost spray & ice glaze).
   */
  public updateSweepers(
    visible: boolean,
    team: Team,
    stoneX: number,
    stoneZ: number,
    stoneSpeed: number,
    sweepIntensity: number,
    sweepBias: number,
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
    this.setAthleteTeam(this.sweeperL, team);
    this.setAthleteTeam(this.sweeperR, team);

    this.stridePhase += dt * Math.max(2.5, stoneSpeed * 2.1);
    if (sweepIntensity > 0.05) {
      this.sweepPhase += dt * (28 + sweepIntensity * 18);
    }

    const activeSideScale = (side: -1 | 1) => {
      // Directional sweep bias slightly prioritizes inside/outside sweeper effort
      const biasBoost = side === -1 ? Math.max(0.4, 1 - sweepBias * 0.4) : Math.max(0.4, 1 + sweepBias * 0.4);
      return sweepIntensity * biasBoost;
    };

    const positionSweeper = (s: AthleteParts, side: -1 | 1, phaseOffset: number) => {
      const rawX = stoneX + side * 0.62;
      const clampedX = Math.max(-HALF_SHEET_WIDTH + 0.36, Math.min(HALF_SHEET_WIDTH - 0.36, rawX));
      const posZ = stoneZ - 0.38;

      s.root.position.set(clampedX, 0, posZ);
      // Face toward stone slightly inward while striding down-sheet
      s.root.rotation.y = side * 0.58;

      // Brisk ice stride
      const legSwing = Math.sin(this.stridePhase + phaseOffset) * Math.min(0.55, stoneSpeed * 0.09);
      s.hips.position.y = 0.86 - sweepIntensity * 0.14;
      s.torso.rotation.x = -0.35 - sweepIntensity * 0.48;
      s.leftLeg.rotation.x = legSwing;
      s.rightLeg.rotation.x = -legSwing;
      s.leftKnee.rotation.x = -0.25 - Math.max(0, -legSwing) * 0.6;
      s.rightKnee.rotation.x = -0.25 - Math.max(0, legSwing) * 0.6;

      // Scrubbing broom motion right ahead of the stone
      const effort = activeSideScale(side);
      const scrub = effort > 0.05 ? Math.sin(this.sweepPhase + phaseOffset) * 0.22 * Math.min(1, effort) : 0;

      s.broomGroup.visible = true;
      if (effort > 0.05) {
        // Broom lowered onto the ice directly ahead of the stone
        s.broomGroup.position.set(side * -0.36 + scrub * 0.45, 0.46, -0.34);
        s.broomGroup.rotation.set(0.62, 0, side * 0.38 + scrub * 0.28);
        s.leftArm.rotation.set(0.85, 0, 0.2 + scrub * 0.3);
        s.rightArm.rotation.set(0.95, 0, -0.2 + scrub * 0.3);

        const worldHead = new THREE.Vector3();
        s.broomHead.getWorldPosition(worldHead);
        worldHead.y = 0.015;
        broomWorldPositions.push(worldHead);
      } else {
        // Ready-hover position holding broom poised over the ice
        s.broomGroup.position.set(side * -0.25, 0.72, -0.26);
        s.broomGroup.rotation.set(0.35, 0, side * 0.28);
        s.leftArm.rotation.set(0.45, 0, 0.22);
        s.rightArm.rotation.set(0.55, 0, -0.22);
      }
    };

    positionSweeper(this.sweeperL, -1, 0);
    positionSweeper(this.sweeperR, 1, Math.PI * 0.5);

    return broomWorldPositions;
  }

  public dispose(): void {
    this.sharedGeos.forEach((g) => g.dispose());
    this.sharedMats.forEach((m) => m.dispose());
    this.group.parent?.remove(this.group);
  }
}
