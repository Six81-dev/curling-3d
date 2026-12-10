import * as THREE from 'three';
import { STONE_HEIGHT, STONE_RADIUS, Team } from '../constants/curling';
import { TextureManager } from './TextureManager';

export type HogLedStatus = 'idle' | 'clean' | 'violation';

export interface StoneVisual {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  setLedStatus: (status: HogLedStatus) => void;
  dispose: () => void;
}

export class StoneMeshFactory {
  private sharedBodyGeo: THREE.LatheGeometry;
  private sharedCollarGeo: THREE.CylinderGeometry;
  private sharedBoltGeo: THREE.CylinderGeometry;
  private sharedHandleGeo: THREE.TubeGeometry;
  private sharedCapGeo: THREE.SphereGeometry;
  private sharedLedGeo: THREE.SphereGeometry;
  private sharedShadowGeo: THREE.PlaneGeometry;

  private polishedGraniteMat: THREE.MeshPhysicalMaterial;
  private strikeBandMat: THREE.MeshPhysicalMaterial;
  private chromeBoltMat: THREE.MeshStandardMaterial;
  private redHandleMat: THREE.MeshPhysicalMaterial;
  private yellowHandleMat: THREE.MeshPhysicalMaterial;
  private shadowMat: THREE.MeshBasicMaterial;

  constructor(textures: TextureManager) {
    // 1. Authentic WCF 42lb stone profile (13 points = 12 lathe segments)
    const profile: THREE.Vector2[] = [
      new THREE.Vector2(0.0, 0.009), // 0: cupped bottom center
      new THREE.Vector2(0.056, 0.006), // 1: cupped recess edge
      new THREE.Vector2(0.068, 0.0), // 2: running band contact on ice
      new THREE.Vector2(0.096, 0.004), // 3: lower bevel
      new THREE.Vector2(0.128, 0.018), // 4: lower curve
      new THREE.Vector2(0.141, 0.036), // 5: strike band bottom
      new THREE.Vector2(STONE_RADIUS, 0.047), // 6: equator lower
      new THREE.Vector2(STONE_RADIUS, 0.067), // 7: equator upper
      new THREE.Vector2(0.141, 0.078), // 8: strike band top
      new THREE.Vector2(0.126, 0.096), // 9: upper shoulder
      new THREE.Vector2(0.096, 0.110), // 10: top edge bevel
      new THREE.Vector2(0.055, STONE_HEIGHT), // 11: top table
      new THREE.Vector2(0.0, STONE_HEIGHT), // 12: top center
    ];

    const radialSegments = 48;
    this.sharedBodyGeo = new THREE.LatheGeometry(profile, radialSegments);

    // Assign material groups per profile segment: segments 5, 6, 7 (indices 5..7) -> Strike Band (mat 1)
    this.sharedBodyGeo.clearGroups();
    const facesPerProfileSeg = radialSegments * 6;
    const totalProfileSegs = profile.length - 1;
    for (let s = 0; s < totalProfileSegs; s++) {
      const matIdx = s >= 5 && s <= 7 ? 1 : 0;
      this.sharedBodyGeo.addGroup(s * facesPerProfileSeg, facesPerProfileSeg, matIdx);
    }

    // 2. Sculpted handle parts
    this.sharedCollarGeo = new THREE.CylinderGeometry(0.044, 0.062, 0.016, 32);
    this.sharedBoltGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.018, 16);

    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, STONE_HEIGHT + 0.006, 0.032),
      new THREE.Vector3(0, STONE_HEIGHT + 0.032, 0.042),
      new THREE.Vector3(0, STONE_HEIGHT + 0.056, 0.024),
      new THREE.Vector3(0, STONE_HEIGHT + 0.063, -0.026),
      new THREE.Vector3(0, STONE_HEIGHT + 0.061, -0.056),
    ]);
    this.sharedHandleGeo = new THREE.TubeGeometry(handleCurve, 24, 0.0145, 14, false);

    this.sharedCapGeo = new THREE.SphereGeometry(0.015, 14, 10);
    this.sharedLedGeo = new THREE.SphereGeometry(0.0055, 8, 8);
    this.sharedShadowGeo = new THREE.PlaneGeometry(0.39, 0.39);

    // 3. PBR Granite & Handle Materials using Nano Banana maps
    this.polishedGraniteMat = new THREE.MeshPhysicalMaterial({
      map: textures.graniteMap,
      normalMap: textures.graniteNormal,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughnessMap: textures.graniteRoughness,
      color: 0xd0d8e0,
      roughness: 0.24,
      metalness: 0.04,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.5,
    });

    this.strikeBandMat = new THREE.MeshPhysicalMaterial({
      map: textures.graniteMap,
      normalMap: textures.graniteNormal,
      normalScale: new THREE.Vector2(0.65, 0.65),
      color: 0xe2e8ee,
      roughness: 0.62,
      metalness: 0.02,
      clearcoat: 0.16,
      clearcoatRoughness: 0.45,
      envMapIntensity: 0.65,
    });

    this.chromeBoltMat = new THREE.MeshStandardMaterial({
      color: 0xcfd9e4,
      metalness: 0.9,
      roughness: 0.2,
    });

    this.redHandleMat = new THREE.MeshPhysicalMaterial({
      color: 0xc81d25,
      roughness: 0.22,
      metalness: 0.04,
      clearcoat: 0.88,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.25,
    });

    this.yellowHandleMat = new THREE.MeshPhysicalMaterial({
      color: 0xe5a912,
      roughness: 0.22,
      metalness: 0.04,
      clearcoat: 0.88,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.25,
    });

    this.shadowMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
  }

  public createStone(team: Team): StoneVisual {
    const group = new THREE.Group();
    const bodyGroup = new THREE.Group();
    group.add(bodyGroup);

    const handleMat = team === 'red' ? this.redHandleMat : this.yellowHandleMat;

    // Granite body
    const bodyMesh = new THREE.Mesh(this.sharedBodyGeo, [
      this.polishedGraniteMat,
      this.strikeBandMat,
    ]);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyGroup.add(bodyMesh);

    // Handle collar
    const collar = new THREE.Mesh(this.sharedCollarGeo, handleMat);
    collar.position.y = STONE_HEIGHT + 0.007;
    collar.castShadow = true;
    bodyGroup.add(collar);

    // Recessed steel bolt
    const bolt = new THREE.Mesh(this.sharedBoltGeo, this.chromeBoltMat);
    bolt.position.y = STONE_HEIGHT + 0.009;
    bodyGroup.add(bolt);

    // Gooseneck handle + end cap
    const gooseneck = new THREE.Mesh(this.sharedHandleGeo, handleMat);
    gooseneck.castShadow = true;
    bodyGroup.add(gooseneck);

    const endCap = new THREE.Mesh(this.sharedCapGeo, handleMat);
    endCap.position.set(0, STONE_HEIGHT + 0.061, -0.056);
    endCap.scale.set(1.05, 0.88, 1.15);
    bodyGroup.add(endCap);

    // Electronic Hog-Line Sensor LEDs
    const ledMat = new THREE.MeshStandardMaterial({
      color: 0xe6f2ff,
      emissive: 0x7dd3fc,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    });

    for (const side of [-0.036, 0.036]) {
      const led = new THREE.Mesh(this.sharedLedGeo, ledMat);
      led.position.set(side, STONE_HEIGHT + 0.013, 0.025);
      bodyGroup.add(led);
    }

    // Grounded contact shadow disc (does not rotate with stone)
    const contactShadow = new THREE.Mesh(this.sharedShadowGeo, this.shadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.003;
    contactShadow.renderOrder = 4;
    group.add(contactShadow);

    const setLedStatus = (status: HogLedStatus) => {
      if (status === 'idle') {
        ledMat.emissive.setHex(0x7dd3fc);
        ledMat.emissiveIntensity = 1.2;
      } else if (status === 'clean') {
        ledMat.emissive.setHex(0x10b981);
        ledMat.emissiveIntensity = 2.6;
      } else {
        ledMat.emissive.setHex(0xef4444);
        ledMat.emissiveIntensity = 3.0;
      }
    };

    const dispose = () => {
      ledMat.dispose();
    };

    return { group, bodyGroup, setLedStatus, dispose };
  }

  public dispose(): void {
    this.sharedBodyGeo.dispose();
    this.sharedCollarGeo.dispose();
    this.sharedBoltGeo.dispose();
    this.sharedHandleGeo.dispose();
    this.sharedCapGeo.dispose();
    this.sharedLedGeo.dispose();
    this.sharedShadowGeo.dispose();

    this.polishedGraniteMat.dispose();
    this.strikeBandMat.dispose();
    this.chromeBoltMat.dispose();
    this.redHandleMat.dispose();
    this.yellowHandleMat.dispose();
    this.shadowMat.dispose();
  }
}
