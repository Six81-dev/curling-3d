import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import {
  FAR_HACK_Z,
  FAR_HOG_LINE_Z,
  FAR_TEE_LINE_Z,
  GraphicsQuality,
  HACK_Z,
  HALF_SHEET_LENGTH,
  HALF_SHEET_WIDTH,
  HOG_LINE_Z,
  SHEET_LENGTH,
  SHEET_WIDTH,
  STONE_RADIUS,
} from '../constants/curling';
import { TrajectoryPoint } from '../physics/CurlingPhysics';
import { TextureManager } from './TextureManager';

export interface ArenaElements {
  root: THREE.Group;
  heroIceMesh: THREE.Mesh;
  reflector: Reflector | null;
  aimRibbonMesh: THREE.Mesh;
  scoringHighlightsGroup: THREE.Group;
  updateAimRibbon: (points: TrajectoryPoint[], assisted: boolean) => void;
  clearAimRibbon: () => void;
  updateScoringVisuals: (
    scoringStones: Array<{ x: number; z: number; team: 'red' | 'yellow' }>,
    closestStone: { x: number; z: number } | null
  ) => void;
  clearScoringVisuals: () => void;
  updateArenaAnimations: (dt: number, elapsed: number) => void;
  triggerCrowdCheer: (durationSec?: number) => void;
  setQuality: (quality: GraphicsQuality) => void;
  dispose: () => void;
}

const CUSTOM_REFLECTOR_SHADER = {
  name: 'IceReflectorShader',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main() {
      vUv = textureMatrix * vec4( position, 1.0 );
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      #include <logdepthbuf_vertex>
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    varying vec4 vUv;
    #include <logdepthbuf_pars_fragment>
    void main() {
      #include <logdepthbuf_fragment>
      vec4 base = texture2DProj( tDiffuse, vUv );
      gl_FragColor = vec4( base.rgb * color, 0.24 );
    }
  `,
};

export function buildArena(
  scene: THREE.Scene,
  textures: TextureManager,
  initialQuality: GraphicsQuality
): ArenaElements {
  const root = new THREE.Group();
  root.name = 'CurlingArenaRoot';
  scene.add(root);

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // =========================================================================
  // 1. HERO SHEET C — 4-LAYER ZERO-Z-FIGHTING ICE STACK
  // =========================================================================
  const sheetGeo = track(new THREE.PlaneGeometry(SHEET_WIDTH, SHEET_LENGTH));

  // Layer 1 (y = -0.012): Painted concrete slab & official WCF markings + crest
  const underIceMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.underIceSheetMap,
      roughness: 0.48,
      metalness: 0.02,
      envMapIntensity: 0.25,
    })
  );
  const underIceMesh = new THREE.Mesh(sheetGeo, underIceMat);
  underIceMesh.rotation.x = -Math.PI / 2;
  underIceMesh.position.y = -0.012;
  underIceMesh.receiveShadow = true;
  root.add(underIceMesh);

  // Layer 2 (y = -0.006): Planar reflection pass (toggled by quality tier)
  const reflector = new Reflector(sheetGeo, {
    clipBias: 0.002,
    textureWidth: initialQuality === 'ultra' ? 768 : 512,
    textureHeight: initialQuality === 'ultra' ? 1536 : 1024,
    color: 0xd6ebff,
    multisample: initialQuality === 'ultra' ? 2 : 0,
    shader: CUSTOM_REFLECTOR_SHADER,
  });
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.y = -0.006;
  const reflMat = reflector.material as THREE.ShaderMaterial;
  reflMat.transparent = true;
  reflMat.depthWrite = false;
  reflMat.toneMapped = false;
  reflector.renderOrder = 1;
  reflector.visible = initialQuality !== 'performance';
  root.add(reflector);

  // Layer 3 (y = 0.0): Translucent Pebbled Ice Top Coat (PBR micro-droplets)
  const topIceMat = track(
    new THREE.MeshPhysicalMaterial({
      map: textures.pebbledIceMap,
      normalMap: textures.icePebbleNormal,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughnessMap: textures.icePebbleRoughness,
      roughness: 0.16,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.35,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    })
  );
  const heroIceMesh = new THREE.Mesh(sheetGeo, topIceMat);
  heroIceMesh.rotation.x = -Math.PI / 2;
  heroIceMesh.position.y = 0.0;
  heroIceMesh.receiveShadow = true;
  heroIceMesh.renderOrder = 2;
  heroIceMesh.name = 'HeroIceSurface';
  root.add(heroIceMesh);

  // Layer 4 (y = +0.002): Dynamic Sweep Glaze Trails
  const sweepMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xdff2ff,
      alphaMap: textures.sweepTrailMap,
      roughness: 0.05,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.6,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    })
  );
  const sweepOverlay = new THREE.Mesh(sheetGeo, sweepMat);
  sweepOverlay.rotation.x = -Math.PI / 2;
  sweepOverlay.position.y = 0.002;
  sweepOverlay.renderOrder = 3;
  root.add(sweepOverlay);

  // =========================================================================
  // 2. ADJACENT FLANKING SHEETS (B & D) + PADDED FOAM SHEET DIVIDERS
  // =========================================================================
  const flankOffsets = [-5.05, 5.05];
  const flankUnderMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.adjacentSheetMap,
      color: 0xc2d2e3,
      roughness: 0.5,
      metalness: 0.02,
      envMapIntensity: 0.25,
    })
  );
  const flankTopMat = track(
    new THREE.MeshPhysicalMaterial({
      map: textures.pebbledIceMap,
      normalMap: textures.icePebbleNormal,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughness: 0.24,
      clearcoat: 0.85,
      clearcoatRoughness: 0.2,
      envMapIntensity: 0.85,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    })
  );

  for (const offsetX of flankOffsets) {
    const fUnder = new THREE.Mesh(sheetGeo, flankUnderMat);
    fUnder.rotation.x = -Math.PI / 2;
    fUnder.position.set(offsetX, -0.012, 0);
    fUnder.receiveShadow = true;
    root.add(fUnder);

    const fTop = new THREE.Mesh(sheetGeo, flankTopMat);
    fTop.rotation.x = -Math.PI / 2;
    fTop.position.set(offsetX, 0.0, 0);
    fTop.renderOrder = 2;
    root.add(fTop);
  }

  // Padded navy-blue & white foam dividers separating Sheets B/C/D
  const dividerGeo = track(new THREE.BoxGeometry(0.16, 0.11, SHEET_LENGTH));
  const dividerMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x102744,
      roughness: 0.58,
      metalness: 0.08,
    })
  );
  const dividerStripeGeo = track(new THREE.BoxGeometry(0.165, 0.022, SHEET_LENGTH));
  const dividerStripeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe2ecf7,
      roughness: 0.45,
      metalness: 0.05,
    })
  );
  const outerBorderGeo = track(new THREE.BoxGeometry(0.18, 0.13, SHEET_LENGTH));

  for (const dx of [-HALF_SHEET_WIDTH - 0.12, HALF_SHEET_WIDTH + 0.12]) {
    const div = new THREE.Mesh(dividerGeo, dividerMat);
    div.position.set(dx, 0.055, 0);
    div.castShadow = true;
    div.receiveShadow = true;
    root.add(div);

    const stripe = new THREE.Mesh(dividerStripeGeo, dividerStripeMat);
    stripe.position.set(dx, 0.105, 0);
    root.add(stripe);
  }

  for (const ox of [-7.55, 7.55]) {
    const outerDiv = new THREE.Mesh(outerBorderGeo, dividerMat);
    outerDiv.position.set(ox, 0.065, 0);
    root.add(outerDiv);
  }

  // =========================================================================
  // 3. OFFICIAL DUAL-FOOT RUBBER STARTING HACKS
  // =========================================================================
  const buildHackPair = (hackZ: number, facingSign: number) => {
    const hackGroup = new THREE.Group();
    hackGroup.position.set(0, 0, hackZ);

    const basePadGeo = track(new THREE.BoxGeometry(0.56, 0.016, 0.34));
    const rubberMat = track(
      new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.85, metalness: 0.05 })
    );
    const pad = new THREE.Mesh(basePadGeo, rubberMat);
    pad.position.y = 0.008;
    pad.receiveShadow = true;
    hackGroup.add(pad);

    const wedgeGeo = track(new THREE.BoxGeometry(0.14, 0.075, 0.16));
    const accentMat = track(
      new THREE.MeshStandardMaterial({ color: 0x164b9a, roughness: 0.45, metalness: 0.15 })
    );
    for (const side of [-0.14, 0.14]) {
      const wedge = new THREE.Mesh(wedgeGeo, accentMat);
      wedge.position.set(side, 0.036, 0);
      wedge.rotation.x = facingSign * 0.36;
      wedge.castShadow = true;
      hackGroup.add(wedge);
    }
    root.add(hackGroup);
  };

  buildHackPair(HACK_Z, -1);
  buildHackPair(FAR_HACK_Z, 1);

  // =========================================================================
  // 4. RINK END BOARDS, PERIMETER WALLS, SPONSOR BANNERS & ACRYLIC GLASS
  // =========================================================================
  const wallMat = track(
    new THREE.MeshStandardMaterial({ color: 0x0e1d33, roughness: 0.55, metalness: 0.18 })
  );
  const railMat = track(
    new THREE.MeshStandardMaterial({ color: 0xb9c7d9, roughness: 0.32, metalness: 0.72 })
  );
  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xd9ecff,
      roughness: 0.08,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      envMapIntensity: 1.5,
    })
  );

  // End dasher walls (z = ±(HALF_SHEET_LENGTH + 0.12))
  const endWallGeo = track(new THREE.BoxGeometry(15.4, 0.88, 0.22));
  const endRailGeo = track(new THREE.BoxGeometry(15.4, 0.06, 0.26));
  const endGlassGeo = track(new THREE.BoxGeometry(15.2, 0.85, 0.03));

  for (const zSign of [-1, 1]) {
    const wz = zSign * (HALF_SHEET_LENGTH + 0.12);
    const wall = new THREE.Mesh(endWallGeo, wallMat);
    wall.position.set(0, 0.44, wz);
    wall.receiveShadow = true;
    root.add(wall);

    const rail = new THREE.Mesh(endRailGeo, railMat);
    rail.position.set(0, 0.90, wz);
    root.add(rail);

    const glass = new THREE.Mesh(endGlassGeo, glassMat);
    glass.position.set(0, 1.35, wz);
    glass.renderOrder = 4;
    root.add(glass);

    // End sponsor banners centered behind Sheet C & flanking sheets
    for (let i = -1; i <= 1; i++) {
      const bTex = textures.bannerMaps[(i + 3) % textures.bannerMaps.length];
      const bGeo = track(new THREE.PlaneGeometry(4.5, 0.72));
      const bMat = track(
        new THREE.MeshStandardMaterial({
          map: bTex,
          roughness: 0.35,
          emissive: 0x182a42,
          emissiveMap: bTex,
          emissiveIntensity: 0.42,
        })
      );
      const banner = new THREE.Mesh(bGeo, bMat);
      banner.position.set(i * 4.9, 0.47, wz - zSign * 0.115);
      if (zSign === 1) banner.rotation.y = Math.PI;
      root.add(banner);
    }
  }

  // Side perimeter walls (x = ±7.75) + banners
  const sideWallGeo = track(new THREE.BoxGeometry(0.24, 0.88, SHEET_LENGTH + 0.5));
  const sideRailGeo = track(new THREE.BoxGeometry(0.28, 0.06, SHEET_LENGTH + 0.5));
  const sideGlassGeo = track(new THREE.BoxGeometry(0.03, 0.85, SHEET_LENGTH + 0.4));

  for (const xSign of [-1, 1]) {
    const wx = xSign * 7.75;
    const sWall = new THREE.Mesh(sideWallGeo, wallMat);
    sWall.position.set(wx, 0.44, 0);
    root.add(sWall);

    const sRail = new THREE.Mesh(sideRailGeo, railMat);
    sRail.position.set(wx, 0.90, 0);
    root.add(sRail);

    const sGlass = new THREE.Mesh(sideGlassGeo, glassMat);
    sGlass.position.set(wx, 1.35, 0);
    sGlass.renderOrder = 4;
    root.add(sGlass);

    for (let k = -3; k <= 3; k++) {
      const bTex = textures.bannerMaps[(k + 6) % textures.bannerMaps.length];
      const bGeo = track(new THREE.PlaneGeometry(5.6, 0.72));
      const bMat = track(
        new THREE.MeshStandardMaterial({
          map: bTex,
          roughness: 0.35,
          emissive: 0x182a42,
          emissiveMap: bTex,
          emissiveIntensity: 0.36,
        })
      );
      const banner = new THREE.Mesh(bGeo, bMat);
      banner.position.set(wx - xSign * 0.125, 0.47, k * 6.2);
      banner.rotation.y = xSign === -1 ? Math.PI / 2 : -Math.PI / 2;
      root.add(banner);
    }
  }

  // =========================================================================
  // 5. FULL 360° OLYMPIC ARENA BOWL & PACKED CROWD STANDS
  // =========================================================================
  const concourseMat = track(
    new THREE.MeshStandardMaterial({ color: 0x0a1320, roughness: 0.85, metalness: 0.1 })
  );
  // Arena floor apron surrounding the ice pad
  const floorGeo = track(new THREE.PlaneGeometry(46, 70));
  const floorMesh = new THREE.Mesh(floorGeo, concourseMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.y = -0.025;
  root.add(floorMesh);

  const sideCrowdTex = textures.crowdStandsMap;
  const sideCrowdClone = sideCrowdTex.clone();
  sideCrowdClone.repeat.set(2.4, 1);
  sideCrowdClone.needsUpdate = true;
  track(sideCrowdClone);

  const endCrowdClone = sideCrowdTex.clone();
  endCrowdClone.repeat.set(1.2, 1);
  endCrowdClone.needsUpdate = true;
  track(endCrowdClone);

  const sideCrowdMat = track(
    new THREE.MeshStandardMaterial({
      map: sideCrowdClone,
      emissive: 0x2a3b52,
      emissiveMap: sideCrowdClone,
      emissiveIntensity: 0.55,
      roughness: 0.78,
      metalness: 0.05,
    })
  );
  const endCrowdMat = track(
    new THREE.MeshStandardMaterial({
      map: endCrowdClone,
      emissive: 0x2a3b52,
      emissiveMap: endCrowdClone,
      emissiveIntensity: 0.55,
      roughness: 0.78,
      metalness: 0.05,
    })
  );

  // Sloped grandstands along left & right sides
  const sideStandGeo = track(new THREE.PlaneGeometry(54, 10.5));
  for (const xSign of [-1, 1]) {
    const stand = new THREE.Mesh(sideStandGeo, sideCrowdMat);
    stand.position.set(xSign * 12.2, 4.1, 0);
    stand.rotation.y = xSign === -1 ? Math.PI / 2 : -Math.PI / 2;
    stand.rotation.order = 'YXZ';
    stand.rotation.x = -0.44;
    root.add(stand);

    // Architectural balcony ribbon above crowd
    const fasciaGeo = track(new THREE.BoxGeometry(0.6, 1.4, 56));
    const fascia = new THREE.Mesh(fasciaGeo, wallMat);
    fascia.position.set(xSign * 16.5, 8.9, 0);
    root.add(fascia);
  }

  // Sloped grandstands behind near & far ends
  const endStandGeo = track(new THREE.PlaneGeometry(34, 10.5));
  for (const zSign of [-1, 1]) {
    const stand = new THREE.Mesh(endStandGeo, endCrowdMat);
    stand.position.set(0, 4.1, zSign * 28.0);
    stand.rotation.y = zSign === -1 ? 0 : Math.PI;
    stand.rotation.order = 'YXZ';
    stand.rotation.x = -0.44;
    root.add(stand);

    const fasciaGeo = track(new THREE.BoxGeometry(36, 1.8, 0.6));
    const fascia = new THREE.Mesh(fasciaGeo, wallMat);
    fascia.position.set(0, 9.0, zSign * 32.5);
    root.add(fascia);
  }

  // Upper dark arena shell ceiling enclosure so no void is ever visible
  const ceilingGeo = track(new THREE.PlaneGeometry(42, 72));
  const ceilingMat = track(
    new THREE.MeshStandardMaterial({ color: 0x070d16, roughness: 0.9, side: THREE.DoubleSide })
  );
  const ceiling = new THREE.Mesh(ceilingGeo, ceilingMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = 14.5;
  root.add(ceiling);

  // =========================================================================
  // 6. OVERHEAD STEEL TRUSSES, LED FLOODLIGHTS & VOLUMETRIC LIGHT CONES
  // =========================================================================
  const trussMat = track(
    new THREE.MeshStandardMaterial({ color: 0x1a2636, roughness: 0.5, metalness: 0.72 })
  );
  const lightEmitterMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xe6f3ff,
      emissiveIntensity: 2.5,
      roughness: 0.15,
    })
  );

  const volBeamShaderMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0xcce7ff) },
        uOpacity: { value: 0.042 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          vNormalView = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        void main() {
          float verticalFade = smoothstep(0.0, 0.85, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
          float fresnel = pow(abs(dot(normalize(vViewPos), normalize(vNormalView))), 1.6);
          float alpha = uOpacity * verticalFade * fresnel;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
  );

  const beamGeo = track(new THREE.ConeGeometry(4.2, 11.5, 24, 1, true));
  const fixtureBoxGeo = track(new THREE.BoxGeometry(2.2, 0.18, 0.9));
  const emitterFaceGeo = track(new THREE.PlaneGeometry(2.0, 0.74));
  const trussSpanGeo = track(new THREE.BoxGeometry(30, 0.45, 0.45));

  for (const tz of [-18, -9, 0, 9, 18]) {
    const span = new THREE.Mesh(trussSpanGeo, trussMat);
    span.position.set(0, 12.6, tz);
    root.add(span);

    for (const fx of [-4.8, 4.8]) {
      const pod = new THREE.Mesh(fixtureBoxGeo, trussMat);
      pod.position.set(fx, 12.2, tz);
      root.add(pod);

      const face = new THREE.Mesh(emitterFaceGeo, lightEmitterMat);
      face.rotation.x = Math.PI / 2;
      face.position.set(fx, 12.10, tz);
      root.add(face);
    }
  }

  // Atmospheric volumetric spotlight beams focused over far house, center ice, and near hack
  for (const [bx, bz] of [
    [0, FAR_TEE_LINE_Z],
    [-4.2, -16],
    [4.2, -16],
    [0, 0],
    [0, HACK_Z - 2],
  ]) {
    const beam = new THREE.Mesh(beamGeo, volBeamShaderMat);
    beam.position.set(bx, 6.4, bz);
    beam.renderOrder = 5;
    root.add(beam);
  }

  // =========================================================================
  // 7. LIVE 4-SIDED CENTER-HUNG 3D JUMBOTRON
  // =========================================================================
  const jumboGroup = new THREE.Group();
  jumboGroup.position.set(0, 8.6, -5.2);

  const jumboCoreGeo = track(new THREE.BoxGeometry(5.6, 2.9, 5.6));
  const jumboCore = new THREE.Mesh(jumboCoreGeo, trussMat);
  jumboGroup.add(jumboCore);

  // Suspension cables to roof truss
  const cableGeo = track(new THREE.CylinderGeometry(0.03, 0.03, 4.2, 8));
  for (const [cx, cz] of [
    [-2.4, -2.4],
    [2.4, -2.4],
    [-2.4, 2.4],
    [2.4, 2.4],
  ]) {
    const cable = new THREE.Mesh(cableGeo, trussMat);
    cable.position.set(cx, 3.4, cz);
    jumboGroup.add(cable);
  }

  const screenGeo = track(new THREE.PlaneGeometry(5.1, 2.55));
  const screenMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.jumbotronMap,
    })
  );
  const faces: Array<{ pos: [number, number, number]; rotY: number }> = [
    { pos: [0, 0, 2.83], rotY: 0 },
    { pos: [0, 0, -2.83], rotY: Math.PI },
    { pos: [2.83, 0, 0], rotY: Math.PI / 2 },
    { pos: [-2.83, 0, 0], rotY: -Math.PI / 2 },
  ];
  for (const f of faces) {
    const scr = new THREE.Mesh(screenGeo, screenMat);
    scr.position.set(...f.pos);
    scr.rotation.y = f.rotY;
    jumboGroup.add(scr);
  }

  // Sleek dark chassis caps + subtle glowing championship trim strips around Jumbotron
  const capGeo = track(new THREE.BoxGeometry(5.74, 0.14, 5.74));
  const topCap = new THREE.Mesh(capGeo, trussMat);
  topCap.position.y = 1.52;
  jumboGroup.add(topCap);
  const botCap = new THREE.Mesh(capGeo, trussMat);
  botCap.position.y = -1.52;
  jumboGroup.add(botCap);

  const trimRingGeo = track(new THREE.BoxGeometry(5.84, 0.045, 5.84));
  const trimRingMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x2589d8,
      emissiveIntensity: 0.95,
      roughness: 0.3,
    })
  );
  const topTrim = new THREE.Mesh(trimRingGeo, trimRingMat);
  topTrim.position.y = 1.44;
  jumboGroup.add(topTrim);
  const botTrim = new THREE.Mesh(trimRingGeo, trimRingMat);
  botTrim.position.y = -1.44;
  jumboGroup.add(botTrim);

  root.add(jumboGroup);

  // =========================================================================
  // 8. 3D AIMING RIBBON & SCORING MEASURE HIGHLIGHTS
  // =========================================================================
  const aimRibbonMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0x52c4ff) },
        uFadeEnd: { value: 0.45 },
        uOpacity: { value: 0.72 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uFadeEnd;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          // Edge anti-aliasing across width (vUv.x)
          float edge = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x);
          // Subtle dashed cadence + longitudinal fade
          float dash = 0.65 + 0.35 * sin(vUv.y * 140.0);
          float lengthFade = 1.0 - smoothstep(uFadeEnd * 0.55, uFadeEnd, vUv.y);
          float alpha = edge * dash * lengthFade * uOpacity;
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
    })
  );

  const aimRibbonGeo = track(new THREE.BufferGeometry());
  const aimRibbonMesh = new THREE.Mesh(aimRibbonGeo, aimRibbonMat);
  aimRibbonMesh.renderOrder = 6;
  aimRibbonMesh.frustumCulled = false;
  aimRibbonMesh.visible = false;
  root.add(aimRibbonMesh);

  const updateAimRibbon = (points: TrajectoryPoint[], assisted: boolean) => {
    if (points.length < 2) {
      aimRibbonMesh.visible = false;
      return;
    }

    const halfWidth = 0.048;
    const count = points.length;
    const positions = new Float32Array(count * 2 * 3);
    const uvs = new Float32Array(count * 2 * 2);
    const indices: number[] = [];

    for (let i = 0; i < count; i++) {
      const p = points[i];
      const prev = points[Math.max(0, i - 1)];
      const next = points[Math.min(count - 1, i + 1)];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      // Perpendicular in XZ
      const nx = -tz;
      const nz = tx;

      const vCoord = i / (count - 1);
      const basePos = i * 6;
      positions[basePos + 0] = p.x - nx * halfWidth;
      positions[basePos + 1] = 0.008;
      positions[basePos + 2] = p.z - nz * halfWidth;

      positions[basePos + 3] = p.x + nx * halfWidth;
      positions[basePos + 4] = 0.008;
      positions[basePos + 5] = p.z + nz * halfWidth;

      const baseUv = i * 4;
      uvs[baseUv + 0] = 0;
      uvs[baseUv + 1] = vCoord;
      uvs[baseUv + 2] = 1;
      uvs[baseUv + 3] = vCoord;

      if (i < count - 1) {
        const a = i * 2;
        const b = i * 2 + 1;
        const c = (i + 1) * 2;
        const d = (i + 1) * 2 + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    aimRibbonGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    aimRibbonGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    aimRibbonGeo.setIndex(indices);
    aimRibbonGeo.computeBoundingSphere();

    // Standard mode fades out gracefully around mid-sheet; Assisted shows full curved path
    aimRibbonMat.uniforms.uFadeEnd.value = assisted ? 1.05 : 0.46;
    aimRibbonMesh.visible = true;
  };

  const clearAimRibbon = () => {
    aimRibbonMesh.visible = false;
  };

  // End-summary scoring highlight rings + button caliper line
  const scoringHighlightsGroup = new THREE.Group();
  scoringHighlightsGroup.renderOrder = 7;
  root.add(scoringHighlightsGroup);

  const highlightRingGeo = track(
    new THREE.RingGeometry(STONE_RADIUS + 0.025, STONE_RADIUS + 0.068, 40)
  );
  const redRingMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xff4252,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    })
  );
  const yellowRingMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffd23f,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    })
  );
  const caliperMat = track(
    new THREE.LineBasicMaterial({ color: 0x67c8ff, transparent: true, opacity: 0.85 })
  );

  const clearScoringVisuals = () => {
    while (scoringHighlightsGroup.children.length > 0) {
      const child = scoringHighlightsGroup.children[0];
      scoringHighlightsGroup.remove(child);
      if (child instanceof THREE.Line) {
        child.geometry.dispose();
      }
    }
  };

  const updateScoringVisuals = (
    scoringStones: Array<{ x: number; z: number; team: 'red' | 'yellow' }>,
    closestStone: { x: number; z: number } | null
  ) => {
    clearScoringVisuals();

    for (const s of scoringStones) {
      const ring = new THREE.Mesh(
        highlightRingGeo,
        s.team === 'red' ? redRingMat : yellowRingMat
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(s.x, 0.011, s.z);
      scoringHighlightsGroup.add(ring);
    }

    if (closestStone) {
      const lineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0.014, FAR_TEE_LINE_Z),
        new THREE.Vector3(closestStone.x, 0.014, closestStone.z),
      ]);
      const line = new THREE.Line(lineGeo, caliperMat);
      scoringHighlightsGroup.add(line);
    }
  };

  // =========================================================================
  // 9. NANO BANANA CHEERING CROWD CUTOUTS, TV CREWS & OFFICIALS
  // =========================================================================
  const spriteUnitGeo = track(new THREE.PlaneGeometry(1, 1));
  spriteUnitGeo.translate(0, 0.5, 0);
  const propShadowGeo = track(new THREE.PlaneGeometry(1, 1));
  const propShadowMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    })
  );

  const makeCutoutMat = (tex: THREE.Texture, emissiveGain: number = 0.36) =>
    track(
      new THREE.MeshStandardMaterial({
        map: tex,
        emissive: 0xffffff,
        emissiveMap: tex,
        emissiveIntensity: emissiveGain,
        roughness: 0.85,
        metalness: 0.0,
        transparent: true,
        alphaTest: 0.24,
        depthWrite: true,
        side: THREE.DoubleSide,
      })
    );

  const fanA = textures.sprites.crowd_fans_a;
  const fanB = textures.sprites.crowd_fans_b;
  const fanAMat = makeCutoutMat(fanA.texture, 0.34);
  const fanBMat = makeCutoutMat(fanB.texture, 0.34);

  const crowdStrips: Array<{ mesh: THREE.Mesh; baseY: number; phase: number }> = [];
  const addCrowdStrip = (
    useB: boolean,
    x: number,
    y: number,
    z: number,
    rotY: number,
    height: number,
    flipX: boolean,
    phase: number
  ) => {
    const asset = useB ? fanB : fanA;
    const mesh = new THREE.Mesh(spriteUnitGeo, useB ? fanBMat : fanAMat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    mesh.scale.set((flipX ? -1 : 1) * height * asset.aspect, height, 1);
    mesh.renderOrder = 3;
    root.add(mesh);
    crowdStrips.push({ mesh, baseY: y, phase });
  };

  // Far End Boards foreground cheering spectators (2 staggered parallax rows)
  const farEndXs = [-9.8, -6.5, -3.25, 0, 3.25, 6.5, 9.8];
  farEndXs.forEach((fx, idx) => {
    addCrowdStrip(idx % 2 === 1, fx, 0.68, -23.52, 0, 1.38, idx % 3 === 0, idx * 0.85);
    addCrowdStrip(idx % 2 === 0, fx + 1.4, 1.05, -24.28, 0, 1.46, idx % 2 === 0, idx * 1.15 + 0.5);
  });

  // Left & Right Sidelines cheering spectators behind acrylic glass
  const sideZs = [-19.5, -15.0, -10.5, -6.0, -1.5, 3.0, 7.5, 12.0, 16.5];
  for (const xSign of [-1, 1]) {
    const baseRotY = xSign === -1 ? Math.PI / 2 : -Math.PI / 2;
    sideZs.forEach((sz, idx) => {
      addCrowdStrip(
        (idx + (xSign > 0 ? 1 : 0)) % 2 === 1,
        xSign * 8.32,
        0.68,
        sz,
        baseRotY,
        1.36,
        idx % 2 === 1,
        idx * 0.72 + (xSign > 0 ? 1.4 : 0)
      );
      addCrowdStrip(
        (idx + (xSign > 0 ? 0 : 1)) % 2 === 1,
        xSign * 9.08,
        1.06,
        sz + 1.8,
        baseRotY,
        1.45,
        idx % 2 === 0,
        idx * 0.95 + 0.3
      );
    });
  }

  // Sideline Broadcast TV Camera Crews (far house left & right)
  const tvAsset = textures.sprites.tv_camera_crew;
  const tvMat = makeCutoutMat(tvAsset.texture, 0.38);
  const tvDepthMat = track(
    new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: tvAsset.texture,
      alphaTest: 0.28,
    })
  );
  const placeSidelineProp = (
    asset: { texture: THREE.Texture; aspect: number },
    mat: THREE.MeshStandardMaterial,
    depthMat: THREE.MeshDepthMaterial,
    x: number,
    z: number,
    rotY: number,
    height: number,
    flipX: boolean,
    shadowW: number
  ) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    const card = new THREE.Mesh(spriteUnitGeo, mat);
    card.scale.set((flipX ? -1 : 1) * height * asset.aspect, height, 1);
    card.castShadow = true;
    card.customDepthMaterial = depthMat;
    g.add(card);

    const sh = new THREE.Mesh(propShadowGeo, propShadowMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.004;
    sh.scale.set(shadowW, shadowW * 0.55, 1);
    sh.renderOrder = 4;
    g.add(sh);
    root.add(g);
  };

  // TV camera lens in sprite points left (-X); flipping on -X sideline aims lens right into house
  placeSidelineProp(tvAsset, tvMat, tvDepthMat, -7.02, -17.3, 0.42, 1.82, true, 1.15);
  placeSidelineProp(tvAsset, tvMat, tvDepthMat, 7.02, -14.6, -0.45, 1.82, false, 1.15);

  // Olympic Curling Umpire Officials near far backline & far hog line
  const offAsset = textures.sprites.curling_official;
  const offMat = makeCutoutMat(offAsset.texture, 0.38);
  const offDepthMat = track(
    new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: offAsset.texture,
      alphaTest: 0.28,
    })
  );
  placeSidelineProp(offAsset, offMat, offDepthMat, 3.05, -21.75, -0.25, 1.76, false, 0.72);
  placeSidelineProp(offAsset, offMat, offDepthMat, -3.15, -10.95, 0.35, 1.76, true, 0.72);

  let cheerTimer = 0;
  const triggerCrowdCheer = (durationSec: number = 2.6) => {
    cheerTimer = Math.max(cheerTimer, durationSec);
  };

  const updateArenaAnimations = (dt: number, elapsed: number) => {
    if (cheerTimer > 0) {
      cheerTimer = Math.max(0, cheerTimer - dt);
    }
    const cheerBoost = cheerTimer > 0 ? Math.min(1, cheerTimer * 0.75) : 0;

    for (let i = 0; i < crowdStrips.length; i++) {
      const strip = crowdStrips[i];
      const gentleSway = Math.sin(elapsed * 1.4 + strip.phase) * 0.014;
      const cheerBounce =
        cheerBoost > 0 ? Math.abs(Math.sin(elapsed * 9.5 + strip.phase)) * 0.14 * cheerBoost : 0;
      strip.mesh.position.y = strip.baseY + gentleSway + cheerBounce;
    }
  };

  const setQuality = (quality: GraphicsQuality) => {
    reflector.visible = quality !== 'performance';
  };

  const dispose = () => {
    clearScoringVisuals();
    reflector.dispose();
    disposables.forEach((d) => d.dispose());
    scene.remove(root);
  };

  // Suppress unused import lint warning on hog constants if referenced later
  void HOG_LINE_Z;
  void FAR_HOG_LINE_Z;

  return {
    root,
    heroIceMesh,
    reflector,
    aimRibbonMesh,
    scoringHighlightsGroup,
    updateAimRibbon,
    clearAimRibbon,
    updateScoringVisuals,
    clearScoringVisuals,
    updateArenaAnimations,
    triggerCrowdCheer,
    setQuality,
    dispose,
  };
}
