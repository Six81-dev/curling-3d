import * as THREE from 'three';
import {
  BACK_LINE_Z,
  FAR_BACK_LINE_Z,
  FAR_HACK_Z,
  FAR_HOG_LINE_Z,
  FAR_TEE_LINE_Z,
  HACK_Z,
  HALF_SHEET_LENGTH,
  HALF_SHEET_WIDTH,
  HOG_LINE_Z,
  HOUSE_R_12FT,
  HOUSE_R_4FT,
  HOUSE_R_8FT,
  HOUSE_R_BUTTON,
  SHEET_LENGTH,
  SHEET_WIDTH,
  TEAM_DISPLAY,
  Team,
  TEE_LINE_Z,
} from '../constants/curling';

export interface JumbotronState {
  redScore: number;
  yellowScore: number;
  currentEnd: number;
  totalEnds: number;
  hammer: Team;
  activeTeam: Team;
  rockInEnd: number;
  totalRocksPerEnd: number;
  shotStatusText: string;
}

export interface SpriteAsset {
  texture: THREE.Texture;
  aspect: number;
}

interface SpriteManifestEntry {
  file: string;
  width: number;
  height: number;
  aspect: number;
}

export class TextureManager {
  public envMap!: THREE.Texture;
  public graniteMap!: THREE.Texture;
  public graniteNormal!: THREE.Texture;
  public graniteRoughness!: THREE.Texture;
  public pebbledIceMap!: THREE.Texture;
  public icePebbleNormal!: THREE.Texture;
  public icePebbleRoughness!: THREE.Texture;
  public crowdStandsMap!: THREE.Texture;
  public underIceSheetMap!: THREE.CanvasTexture;
  public adjacentSheetMap!: THREE.CanvasTexture;
  public sweepTrailMap!: THREE.CanvasTexture;
  public jumbotronMap!: THREE.CanvasTexture;
  public bannerMaps: THREE.CanvasTexture[] = [];
  public contactShadowMap!: THREE.CanvasTexture;
  public frostSprayMap!: THREE.Texture;
  public sprites: Record<string, SpriteAsset> = {};

  private crestImage: HTMLImageElement | null = null;
  private underIceCanvas!: HTMLCanvasElement;
  private sweepCanvas!: HTMLCanvasElement;
  private sweepCtx!: CanvasRenderingContext2D;
  private jumbotronCanvas!: HTMLCanvasElement;
  private jumbotronCtx!: CanvasRenderingContext2D;

  private maxAnisotropy = 4;

  public async loadAll(renderer: THREE.WebGLRenderer): Promise<void> {
    this.maxAnisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
    const loader = new THREE.TextureLoader();
    const base = import.meta.env.BASE_URL || './';
    const texUrl = (name: string) => `${base}textures/${name}`.replace(/\/+/g, '/').replace(':/', '://');

    const loadTex = (
      filename: string,
      isColor: boolean,
      clampEdge: boolean = false
    ): Promise<THREE.Texture> =>
      new Promise((resolve, reject) => {
        loader.load(
          texUrl(filename),
          (tex) => {
            tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
            tex.wrapS = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
            tex.wrapT = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
            tex.anisotropy = this.maxAnisotropy;
            tex.generateMipmaps = true;
            resolve(tex);
          },
          undefined,
          (err) => reject(new Error(`Failed to load texture ${filename}: ${String(err)}`))
        );
      });

    const loadImg = (filename: string): Promise<HTMLImageElement> =>
      new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`Failed to load image ${filename}`));
        img.src = texUrl(filename);
      });

    const spriteManifestPromise = fetch(texUrl('sprites/manifest.json')).then((res) => {
      if (!res.ok) throw new Error(`Failed to load sprites/manifest.json (${res.status})`);
      return res.json() as Promise<Record<string, SpriteManifestEntry>>;
    });

    const [
      envEquirect,
      graniteMap,
      graniteNormal,
      graniteRoughness,
      pebbledIceMap,
      icePebbleNormal,
      icePebbleRoughness,
      crowdStandsMap,
      crestImg,
      spriteManifest,
    ] = await Promise.all([
      loadTex('arena_env_reflection.jpg', true),
      loadTex('ailsa_craig_granite.jpg', true),
      loadTex('granite_normal.png', false),
      loadTex('granite_roughness.png', false),
      loadTex('pebbled_ice_surface.jpg', true),
      loadTex('ice_pebble_normal.png', false),
      loadTex('ice_pebble_roughness.png', false),
      loadTex('arena_crowd_stands.jpg', true),
      loadImg('tournament_ice_crest.png'),
      spriteManifestPromise,
    ]);

    const spriteEntries = await Promise.all(
      Object.entries(spriteManifest).map(async ([key, meta]) => {
        const tex = await loadTex(`sprites/${meta.file}`, true, true);
        return [key, { texture: tex, aspect: meta.aspect }] as const;
      })
    );
    this.sprites = Object.fromEntries(spriteEntries);
    this.frostSprayMap = this.sprites.frost_spray.texture;

    // Configure tiling for PBR surfaces
    graniteMap.repeat.set(2, 2);
    graniteNormal.repeat.set(2, 2);
    graniteRoughness.repeat.set(2, 2);

    pebbledIceMap.repeat.set(4, 38);
    icePebbleNormal.repeat.set(4, 38);
    icePebbleRoughness.repeat.set(4, 38);

    crowdStandsMap.wrapS = THREE.RepeatWrapping;
    crowdStandsMap.wrapT = THREE.ClampToEdgeWrapping;

    // Generate prefiltered PMREM environment map for metallic/clearcoat reflections
    envEquirect.mapping = THREE.EquirectangularReflectionMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envRT = pmrem.fromEquirectangular(envEquirect);
    this.envMap = envRT.texture;
    envEquirect.dispose();
    pmrem.dispose();

    this.graniteMap = graniteMap;
    this.graniteNormal = graniteNormal;
    this.graniteRoughness = graniteRoughness;
    this.pebbledIceMap = pebbledIceMap;
    this.icePebbleNormal = icePebbleNormal;
    this.icePebbleRoughness = icePebbleRoughness;
    this.crowdStandsMap = crowdStandsMap;
    this.crestImage = crestImg;

    this.underIceSheetMap = this.buildUnderIceSheetTexture(true);
    this.adjacentSheetMap = this.buildUnderIceSheetTexture(false);
    this.sweepTrailMap = this.buildSweepTrailTexture();
    this.jumbotronMap = this.buildJumbotronTexture();
    this.bannerMaps = this.buildBannerTextures();
    this.contactShadowMap = this.buildContactShadowTexture();
  }

  private buildUnderIceSheetTexture(isHeroSheet: boolean): THREE.CanvasTexture {
    const W = isHeroSheet ? 2048 : 1024;
    const H = isHeroSheet ? 4096 : 2048;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    if (isHeroSheet) {
      this.underIceCanvas = canvas;
    }

    const ctx = canvas.getContext('2d')!;
    const pxPerMeterX = W / SHEET_WIDTH;
    const pxPerMeterZ = H / SHEET_LENGTH;
    const wx = (x: number) => ((x + HALF_SHEET_WIDTH) / SHEET_WIDTH) * W;
    const wz = (z: number) => ((z + HALF_SHEET_LENGTH) / SHEET_LENGTH) * H;

    // Snow-white painted concrete under-ice base
    const baseGrad = ctx.createLinearGradient(0, 0, W, 0);
    baseGrad.addColorStop(0, '#dde7f0');
    baseGrad.addColorStop(0.12, '#eef5fb');
    baseGrad.addColorStop(0.5, '#f4f9fd');
    baseGrad.addColorStop(0.88, '#eef5fb');
    baseGrad.addColorStop(1, '#dde7f0');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle flooded-ice horizontal layering variation
    ctx.fillStyle = 'rgba(205, 224, 240, 0.14)';
    for (let y = 0; y < H; y += Math.floor(H / 24)) {
      ctx.fillRect(0, y, W, 2);
    }

    // Center-ice Nano Banana tournament crest + subtle flanking marks
    if (this.crestImage && isHeroSheet) {
      const crestSize = 2.15 * pxPerMeterX;
      ctx.save();
      ctx.globalAlpha = 0.88;
      ctx.drawImage(
        this.crestImage,
        wx(0) - crestSize * 0.5,
        wz(0) - crestSize * (pxPerMeterZ / pxPerMeterX) * 0.5,
        crestSize,
        crestSize * (pxPerMeterZ / pxPerMeterX)
      );
      ctx.restore();

      // Sheet C championship stencil text above and below crest
      ctx.save();
      ctx.fillStyle = 'rgba(22, 46, 82, 0.45)';
      ctx.font = `700 ${Math.round(W * 0.048)}px "Barlow Condensed", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('GRAND SLAM CURLING', wx(0), wz(-3.0));
      ctx.fillStyle = 'rgba(182, 32, 46, 0.5)';
      ctx.font = `700 ${Math.round(W * 0.036)}px "Barlow Condensed", sans-serif`;
      ctx.fillText('OLYMPIC SERIES  •  SHEET C', wx(0), wz(3.0));
      ctx.restore();
    }

    const drawHouse = (teeZ: number) => {
      const cx = wx(0);
      const cy = wz(teeZ);
      const drawEllipseRing = (radiusMeters: number, fillStyle: string) => {
        ctx.beginPath();
        ctx.ellipse(
          cx,
          cy,
          radiusMeters * pxPerMeterX,
          radiusMeters * pxPerMeterZ,
          0,
          0,
          Math.PI * 2
        );
        ctx.fillStyle = fillStyle;
        ctx.fill();
      };

      // 12-foot Olympic blue outer ring
      drawEllipseRing(HOUSE_R_12FT, isHeroSheet ? '#154d9c' : '#24589e');
      // 8-foot bright ice white ring
      drawEllipseRing(HOUSE_R_8FT, '#f2f7fc');
      // 4-foot Olympic crimson ring
      drawEllipseRing(HOUSE_R_4FT, isHeroSheet ? '#c51d2e' : '#b83240');
      // Button center
      drawEllipseRing(HOUSE_R_BUTTON, '#ffffff');

      // Subtle ring boundary crispness
      ctx.strokeStyle = 'rgba(18, 32, 54, 0.16)';
      ctx.lineWidth = Math.max(1.5, W * 0.0012);
      for (const r of [HOUSE_R_12FT, HOUSE_R_8FT, HOUSE_R_4FT, HOUSE_R_BUTTON]) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, r * pxPerMeterX, r * pxPerMeterZ, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Pinpoint tee center mark
      ctx.beginPath();
      ctx.ellipse(cx, cy, 0.018 * pxPerMeterX, 0.018 * pxPerMeterZ, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#154d9c';
      ctx.fill();
    };

    drawHouse(FAR_TEE_LINE_Z);
    drawHouse(TEE_LINE_Z);

    // Center line (drawn cleanly between far and near hack lines)
    ctx.strokeStyle = 'rgba(28, 46, 70, 0.52)';
    ctx.lineWidth = Math.max(2, 0.014 * pxPerMeterX);
    ctx.beginPath();
    ctx.moveTo(wx(0), wz(FAR_HACK_Z));
    ctx.lineTo(wx(0), wz(-2.45));
    ctx.moveTo(wx(0), wz(2.45));
    ctx.lineTo(wx(0), wz(HACK_Z));
    ctx.stroke();

    // Tee lines & Back lines
    const drawHorizontalLine = (z: number, color: string, thicknessMeters: number) => {
      const hPx = Math.max(2, thicknessMeters * pxPerMeterZ);
      ctx.fillStyle = color;
      ctx.fillRect(0, wz(z) - hPx * 0.5, W, hPx);
    };

    drawHorizontalLine(FAR_TEE_LINE_Z, 'rgba(24, 38, 60, 0.65)', 0.015);
    drawHorizontalLine(TEE_LINE_Z, 'rgba(24, 38, 60, 0.65)', 0.015);
    drawHorizontalLine(FAR_BACK_LINE_Z, 'rgba(24, 38, 60, 0.72)', 0.02);
    drawHorizontalLine(BACK_LINE_Z, 'rgba(24, 38, 60, 0.72)', 0.02);

    // Official 10cm solid crimson hog lines
    drawHorizontalLine(FAR_HOG_LINE_Z, isHeroSheet ? '#c51d2e' : '#b23442', 0.10);
    drawHorizontalLine(HOG_LINE_Z, isHeroSheet ? '#c51d2e' : '#b23442', 0.10);

    // Hack lines (0.46m wide)
    const hackWidthPx = 0.46 * pxPerMeterX;
    const hackThickPx = Math.max(2, 0.02 * pxPerMeterZ);
    ctx.fillStyle = 'rgba(24, 38, 60, 0.72)';
    ctx.fillRect(wx(0) - hackWidthPx * 0.5, wz(FAR_HACK_Z) - hackThickPx * 0.5, hackWidthPx, hackThickPx);
    ctx.fillRect(wx(0) - hackWidthPx * 0.5, wz(HACK_Z) - hackThickPx * 0.5, hackWidthPx, hackThickPx);

    // Subtle edge guide lines near sideboards
    ctx.fillStyle = 'rgba(21, 77, 156, 0.14)';
    ctx.fillRect(0, 0, W * 0.012, H);
    ctx.fillRect(W * 0.988, 0, W * 0.012, H);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;
    tex.needsUpdate = true;
    return tex;
  }

  private buildSweepTrailTexture(): THREE.CanvasTexture {
    const W = 512;
    const H = 2048;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    this.sweepCanvas = canvas;
    this.sweepCtx = canvas.getContext('2d')!;
    this.sweepCtx.fillStyle = '#000000';
    this.sweepCtx.fillRect(0, 0, W, H);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.NoColorSpace;
    tex.anisotropy = this.maxAnisotropy;
    return tex;
  }

  public paintSweepMark(worldX: number, worldZ: number, intensity: number): void {
    if (!this.sweepCtx || intensity <= 0.05) return;
    if (Math.abs(worldX) > HALF_SHEET_WIDTH || Math.abs(worldZ) > HALF_SHEET_LENGTH) return;

    const W = this.sweepCanvas.width;
    const H = this.sweepCanvas.height;
    const cx = ((worldX + HALF_SHEET_WIDTH) / SHEET_WIDTH) * W;
    const cy = ((worldZ + HALF_SHEET_LENGTH) / SHEET_LENGTH) * H;
    const rx = (0.24 / SHEET_WIDTH) * W;
    const ry = (0.36 / SHEET_LENGTH) * H;

    const grad = this.sweepCtx.createRadialGradient(cx, cy, 1, cx, cy, Math.max(rx, ry));
    const alpha = Math.min(0.32, intensity * 0.24);
    grad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
    grad.addColorStop(0.55, `rgba(210, 235, 255, ${alpha * 0.45})`);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

    this.sweepCtx.save();
    this.sweepCtx.globalCompositeOperation = 'lighter';
    this.sweepCtx.fillStyle = grad;
    this.sweepCtx.beginPath();
    this.sweepCtx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    this.sweepCtx.fill();
    this.sweepCtx.restore();

    this.sweepTrailMap.needsUpdate = true;
  }

  public clearSweepMarks(): void {
    if (!this.sweepCtx) return;
    this.sweepCtx.fillStyle = '#000000';
    this.sweepCtx.fillRect(0, 0, this.sweepCanvas.width, this.sweepCanvas.height);
    this.sweepTrailMap.needsUpdate = true;
  }

  private buildJumbotronTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 512;
    this.jumbotronCanvas = canvas;
    this.jumbotronCtx = canvas.getContext('2d')!;

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;

    this.updateJumbotron({
      redScore: 0,
      yellowScore: 0,
      currentEnd: 1,
      totalEnds: 4,
      hammer: 'yellow',
      activeTeam: 'red',
      rockInEnd: 1,
      totalRocksPerEnd: 8,
      shotStatusText: 'GRAND SLAM CHAMPIONSHIP',
    });
    tex.needsUpdate = true;
    return tex;
  }

  public updateJumbotron(state: JumbotronState): void {
    const ctx = this.jumbotronCtx;
    if (!ctx) return;
    const W = 1024;
    const H = 512;

    // Deep slate arena screen background
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#09121e');
    bg.addColorStop(1, '#102034');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Top championship header bar
    ctx.fillStyle = '#152942';
    ctx.fillRect(0, 0, W, 86);
    ctx.fillStyle = '#d62839';
    ctx.fillRect(0, 82, W, 4);

    ctx.fillStyle = '#f0f6fc';
    ctx.font = '800 40px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('GRAND SLAM CURLING  •  SHEET C', 42, 43);

    ctx.fillStyle = '#67c8ff';
    ctx.font = '700 34px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(
      state.currentEnd > state.totalEnds
        ? 'EXTRA END'
        : `END ${state.currentEnd}/${state.totalEnds}`,
      W - 42,
      43
    );

    // Team panels
    const drawTeamPanel = (
      x: number,
      team: Team,
      score: number,
      hasHammer: boolean,
      isTurn: boolean
    ) => {
      const info = TEAM_DISPLAY[team];
      ctx.fillStyle = isTurn ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.04)';
      ctx.fillRect(x, 118, 430, 240);

      // Left color stripe
      ctx.fillStyle = info.primaryHex;
      ctx.fillRect(x, 118, 16, 240);

      ctx.fillStyle = '#e5eef8';
      ctx.font = '700 42px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(info.name, x + 38, 178);

      if (hasHammer) {
        ctx.fillStyle = '#eab308';
        ctx.fillRect(x + 38, 224, 138, 40);
        ctx.fillStyle = '#09121e';
        ctx.font = '800 22px "Barlow Condensed", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('HAMMER', x + 107, 245);
      }

      if (isTurn) {
        ctx.fillStyle = '#67c8ff';
        ctx.font = '700 24px "Barlow Condensed", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('THROWING', x + 38, 308);
      }

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 132px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(String(score), x + 398, 244);
    };

    drawTeamPanel(42, 'red', state.redScore, state.hammer === 'red', state.activeTeam === 'red');
    drawTeamPanel(
      552,
      'yellow',
      state.yellowScore,
      state.hammer === 'yellow',
      state.activeTeam === 'yellow'
    );

    // Bottom status ticker
    ctx.fillStyle = '#08101a';
    ctx.fillRect(42, 388, W - 84, 86);
    ctx.strokeStyle = 'rgba(103, 200, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(42, 388, W - 84, 86);

    ctx.fillStyle = '#dbeafe';
    ctx.font = '700 36px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      `ROCK ${state.rockInEnd}/${state.totalRocksPerEnd}   •   ${state.shotStatusText}`,
      W * 0.5,
      432
    );

    if (this.jumbotronMap) {
      this.jumbotronMap.needsUpdate = true;
    }
  }

  private buildBannerTextures(): THREE.CanvasTexture[] {
    const configs = [
      { bg: '#0e223d', accent: '#c81d25', title: 'GRAND SLAM CURLING', sub: 'WORLD SERIES OF ICE' },
      { bg: '#132a4a', accent: '#eab308', title: 'OLYMPIC CHAMPIONSHIP ICE', sub: 'AILSA CRAIG GRANITE' },
      { bg: '#0c1b30', accent: '#67c8ff', title: 'SHEET C  •  FEATURE RINK', sub: 'OFFICIAL WCF SPECIFICATION' },
    ];

    return configs.map((cfg) => {
      const c = document.createElement('canvas');
      c.width = 1024;
      c.height = 192;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = cfg.bg;
      ctx.fillRect(0, 0, 1024, 192);
      ctx.fillStyle = cfg.accent;
      ctx.fillRect(0, 0, 1024, 14);
      ctx.fillRect(0, 178, 1024, 14);

      ctx.fillStyle = '#f8fbff';
      ctx.font = '800 66px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cfg.title, 512, 84);

      ctx.fillStyle = '#9ec5e8';
      ctx.font = '600 28px "Inter", sans-serif';
      ctx.fillText(cfg.sub, 512, 140);

      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.maxAnisotropy;
      return tex;
    });
  }

  private buildContactShadowTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 62);
    grad.addColorStop(0, 'rgba(8, 18, 32, 0.56)');
    grad.addColorStop(0.55, 'rgba(10, 22, 38, 0.28)');
    grad.addColorStop(1, 'rgba(10, 22, 38, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  public dispose(): void {
    const textures: Array<THREE.Texture | undefined> = [
      this.envMap,
      this.graniteMap,
      this.graniteNormal,
      this.graniteRoughness,
      this.pebbledIceMap,
      this.icePebbleNormal,
      this.icePebbleRoughness,
      this.crowdStandsMap,
      this.underIceSheetMap,
      this.adjacentSheetMap,
      this.sweepTrailMap,
      this.jumbotronMap,
      this.contactShadowMap,
      ...this.bannerMaps,
      ...Object.values(this.sprites).map((s) => s.texture),
    ];
    textures.forEach((t) => t?.dispose());
  }
}
