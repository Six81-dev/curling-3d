import * as THREE from 'three';

interface ParticleSlot {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export class ParticleSystem {
  private burstPoints: THREE.Points;
  private burstGeo: THREE.BufferGeometry;
  private burstMat: THREE.PointsMaterial;
  private burstPositions: Float32Array;
  private burstColors: Float32Array;
  private slots: ParticleSlot[] = [];
  private cursor = 0;

  private mistPoints: THREE.Points;
  private mistGeo: THREE.BufferGeometry;
  private mistMat: THREE.PointsMaterial;
  private spriteTex: THREE.CanvasTexture;

  private readonly maxBurst = 512;
  private readonly mistCount = 160;

  constructor(scene: THREE.Scene) {
    this.spriteTex = this.createFrostSprite();

    // 1. Dynamic Sweep Frost & Collision Sparks
    this.burstGeo = new THREE.BufferGeometry();
    this.burstPositions = new Float32Array(this.maxBurst * 3);
    this.burstColors = new Float32Array(this.maxBurst * 3);

    for (let i = 0; i < this.maxBurst; i++) {
      this.slots.push({
        active: false,
        life: 0,
        maxLife: 1,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
      });
      this.burstPositions[i * 3 + 1] = -50;
      this.burstColors[i * 3 + 0] = 0.88;
      this.burstColors[i * 3 + 1] = 0.96;
      this.burstColors[i * 3 + 2] = 1.0;
    }

    this.burstGeo.setAttribute('position', new THREE.BufferAttribute(this.burstPositions, 3));
    this.burstGeo.setAttribute('color', new THREE.BufferAttribute(this.burstColors, 3));

    this.burstMat = new THREE.PointsMaterial({
      size: 0.085,
      map: this.spriteTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.burstPoints = new THREE.Points(this.burstGeo, this.burstMat);
    this.burstPoints.frustumCulled = false;
    this.burstPoints.renderOrder = 8;
    scene.add(this.burstPoints);

    // 2. Ambient Cold Arena Mist Motes
    this.mistGeo = new THREE.BufferGeometry();
    const mistPos = new Float32Array(this.mistCount * 3);
    for (let i = 0; i < this.mistCount; i++) {
      mistPos[i * 3 + 0] = (Math.random() - 0.5) * 14;
      mistPos[i * 3 + 1] = 0.35 + Math.random() * 6.5;
      mistPos[i * 3 + 2] = (Math.random() - 0.5) * 44;
    }
    this.mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPos, 3));

    this.mistMat = new THREE.PointsMaterial({
      size: 0.14,
      map: this.spriteTex,
      color: 0xd4ecff,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.mistPoints = new THREE.Points(this.mistGeo, this.mistMat);
    this.mistPoints.renderOrder = 8;
    scene.add(this.mistPoints);
  }

  public setSpriteTexture(tex: THREE.Texture): void {
    this.burstMat.map = tex;
    this.burstMat.size = 0.16;
    this.burstMat.needsUpdate = true;
  }

  private createFrostSprite(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, 'rgba(255, 255, 255, 1)');
    g.addColorStop(0.4, 'rgba(215, 240, 255, 0.72)');
    g.addColorStop(1, 'rgba(180, 225, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    r: number,
    g: number,
    b: number
  ): void {
    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % this.maxBurst;

    slot.active = true;
    slot.life = 0;
    slot.maxLife = maxLife;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;

    const idx = (this.cursor === 0 ? this.maxBurst - 1 : this.cursor - 1) * 3;
    this.burstColors[idx + 0] = r;
    this.burstColors[idx + 1] = g;
    this.burstColors[idx + 2] = b;
  }

  public emitSweepFrost(x: number, z: number, intensity: number): void {
    const count = Math.ceil(intensity * 3);
    for (let i = 0; i < count; i++) {
      const sideSpeed = (Math.random() - 0.5) * 1.4;
      const upSpeed = 0.25 + Math.random() * 0.55;
      const fwdSpeed = (Math.random() - 0.5) * 0.6;
      this.spawn(
        x + (Math.random() - 0.5) * 0.14,
        0.025,
        z + (Math.random() - 0.5) * 0.12,
        sideSpeed,
        upSpeed,
        fwdSpeed,
        0.35 + Math.random() * 0.25,
        0.85,
        0.96,
        1.0
      );
    }
  }

  public emitCollisionBurst(x: number, z: number, impactSpeed: number): void {
    const count = Math.min(34, Math.max(10, Math.round(impactSpeed * 5)));
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const spd = 0.6 + Math.random() * Math.min(3.0, impactSpeed * 0.42);
      const isWarmSpark = i % 5 === 0;
      this.spawn(
        x,
        0.055,
        z,
        Math.cos(theta) * spd,
        0.35 + Math.random() * 0.9,
        Math.sin(theta) * spd,
        0.28 + Math.random() * 0.3,
        isWarmSpark ? 1.0 : 0.88,
        isWarmSpark ? 0.86 : 0.96,
        isWarmSpark ? 0.68 : 1.0
      );
    }
  }

  public update(dt: number, elapsed: number): void {
    let dirtyPos = false;
    let dirtyCol = false;

    for (let i = 0; i < this.maxBurst; i++) {
      const s = this.slots[i];
      if (!s.active) continue;

      s.life += dt;
      if (s.life >= s.maxLife || s.y < 0) {
        s.active = false;
        this.burstPositions[i * 3 + 1] = -50;
        dirtyPos = true;
        continue;
      }

      s.vy -= 2.8 * dt;
      s.vx *= 1 - 1.8 * dt;
      s.vz *= 1 - 1.8 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      const fade = 1 - s.life / s.maxLife;
      this.burstPositions[i * 3 + 0] = s.x;
      this.burstPositions[i * 3 + 1] = s.y;
      this.burstPositions[i * 3 + 2] = s.z;
      this.burstColors[i * 3 + 0] *= 0.97 + 0.03 * fade;
      dirtyPos = true;
      dirtyCol = true;
    }

    if (dirtyPos) this.burstGeo.attributes.position.needsUpdate = true;
    if (dirtyCol) this.burstGeo.attributes.color.needsUpdate = true;

    // Gentle drift for ambient cold arena mist
    const mistAttr = this.mistGeo.attributes.position as THREE.BufferAttribute;
    const arr = mistAttr.array as Float32Array;
    for (let i = 0; i < this.mistCount; i++) {
      arr[i * 3 + 0] += Math.sin(elapsed * 0.35 + i) * 0.0025;
      arr[i * 3 + 1] += Math.cos(elapsed * 0.28 + i * 0.7) * 0.0012;
    }
    mistAttr.needsUpdate = true;
  }

  public dispose(): void {
    this.burstGeo.dispose();
    this.burstMat.dispose();
    this.mistGeo.dispose();
    this.mistMat.dispose();
    this.spriteTex.dispose();
    this.burstPoints.parent?.remove(this.burstPoints);
    this.mistPoints.parent?.remove(this.mistPoints);
  }
}
