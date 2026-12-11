import * as THREE from 'three';
import { FAR_TEE_LINE_Z, HACK_Z } from '../constants/curling';

export type CameraMode =
  | 'HACK_AIM'
  | 'HOUSE_SCOUT'
  | 'DELIVERY_FOLLOW'
  | 'SIDE_TRACK'
  | 'HOUSE_BROADCAST'
  | 'END_ORBIT';

export class CameraDirector {
  public readonly camera: THREE.PerspectiveCamera;
  public mode: CameraMode = 'HACK_AIM';

  private currentPos = new THREE.Vector3(0, 1.48, 22.8);
  private currentLook = new THREE.Vector3(0, 0.25, -14.0);
  private desiredPos = new THREE.Vector3(0, 1.48, 22.8);
  private desiredLook = new THREE.Vector3(0, 0.25, -14.0);
  private desiredFov = 42;

  private shakeIntensity = 0;
  private orbitAngle = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(42, aspect, 0.1, 140);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public snapToMenuOrbit(elapsed: number): void {
    const a = elapsed * 0.08;
    this.desiredPos.set(Math.sin(a) * 6.5, 4.6, -9.5 + Math.cos(a) * 5.0);
    this.desiredLook.set(0, 0.35, FAR_TEE_LINE_Z);
    this.desiredFov = 45;
  }

  public triggerImpactShake(impactSpeed: number): void {
    const add = Math.min(0.14, impactSpeed * 0.024);
    this.shakeIntensity = Math.min(0.16, Math.max(this.shakeIntensity, add));
  }

  public updateTarget(
    mode: CameraMode,
    targetX: number,
    activeStone: { x: number; z: number } | null,
    dt: number
  ): void {
    this.mode = mode;

    if (mode === 'HACK_AIM') {
      this.desiredPos.set(targetX * 0.22 + 0.72, 1.50, HACK_Z + 1.75);
      this.desiredLook.set(targetX * 0.55, -0.45, -5.5);
      this.desiredFov = 45;
    } else if (mode === 'HOUSE_SCOUT') {
      this.desiredPos.set(0, 7.65, FAR_TEE_LINE_Z + 2.25);
      this.desiredLook.set(0, 0.0, FAR_TEE_LINE_Z + 0.15);
      this.desiredFov = 40;
    } else if (mode === 'DELIVERY_FOLLOW') {
      if (activeStone) {
        if (activeStone.z > -6.5) {
          // Follow closely behind & slightly offset during delivery & mid-ice glide
          this.desiredPos.set(
            activeStone.x * 0.65 + 0.62,
            1.48,
            Math.min(22.5, activeStone.z + 3.85)
          );
          this.desiredLook.set(activeStone.x * 0.85, 0.12, activeStone.z - 6.5);
          this.desiredFov = 43;
        } else {
          // Smooth broadcast transition into elevated house view for sweep & collision clarity
          this.desiredPos.set(activeStone.x * 0.28, 3.25, -10.2);
          this.desiredLook.set(activeStone.x * 0.35, 0.08, FAR_TEE_LINE_Z - 0.3);
          this.desiredFov = 40;
        }
      } else {
        this.desiredPos.set(0, 3.25, -10.2);
        this.desiredLook.set(0, 0.08, FAR_TEE_LINE_Z);
        this.desiredFov = 40;
      }
    } else if (mode === 'SIDE_TRACK') {
      const sz = activeStone ? activeStone.z : -12.0;
      this.desiredPos.set(3.45, 1.35, Math.max(-18.5, Math.min(18.0, sz + 1.8)));
      this.desiredLook.set(activeStone ? activeStone.x : 0, 0.15, sz - 2.5);
      this.desiredFov = 42;
    } else if (mode === 'HOUSE_BROADCAST') {
      this.desiredPos.set(0.35, 3.45, -10.5);
      this.desiredLook.set(0, 0.08, FAR_TEE_LINE_Z);
      this.desiredFov = 40;
    } else if (mode === 'END_ORBIT') {
      this.orbitAngle += dt * 0.26;
      const r = 4.9;
      this.desiredPos.set(
        Math.sin(this.orbitAngle) * r,
        3.15,
        FAR_TEE_LINE_Z + Math.cos(this.orbitAngle) * r
      );
      this.desiredLook.set(0, 0.08, FAR_TEE_LINE_Z);
      this.desiredFov = 40;
    }
  }

  public step(dt: number, immediate: boolean = false): void {
    const smooth = immediate ? 1 : 1 - Math.exp(-6.2 * dt);
    this.currentPos.lerp(this.desiredPos, smooth);
    this.currentLook.lerp(this.desiredLook, smooth);

    if (Math.abs(this.camera.fov - this.desiredFov) > 0.02) {
      this.camera.fov += (this.desiredFov - this.camera.fov) * smooth;
      this.camera.updateProjectionMatrix();
    }

    if (this.shakeIntensity > 0.001) {
      const sx = (Math.random() - 0.5) * 2 * this.shakeIntensity;
      const sy = (Math.random() - 0.5) * 1.4 * this.shakeIntensity;
      this.camera.position.set(this.currentPos.x + sx, this.currentPos.y + sy, this.currentPos.z);
      this.shakeIntensity *= Math.exp(-12 * dt);
    } else {
      this.camera.position.copy(this.currentPos);
    }

    this.camera.lookAt(this.currentLook);
  }

  public isConverged(): boolean {
    return (
      this.currentPos.distanceToSquared(this.desiredPos) < 0.0002 &&
      this.currentLook.distanceToSquared(this.desiredLook) < 0.0002 &&
      Math.abs(this.camera.fov - this.desiredFov) < 0.05 &&
      this.shakeIntensity < 0.002
    );
  }
}
