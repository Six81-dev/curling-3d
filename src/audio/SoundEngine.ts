export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;

  private slideFilter: BiquadFilterNode | null = null;
  private slideGain: GainNode | null = null;

  private sweepFilter: BiquadFilterNode | null = null;
  private sweepGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private volume = 0.72;
  private initialized = false;
  private sweepOscPhase = 0;

  public resume(): void {
    if (!this.ctx) {
      this.initContext();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private initContext(): void {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;
    master.connect(ctx.destination);
    this.masterGain = master;

    // 2-second procedural pink/brown noise buffer
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.96300 * b1 + white * 0.2965164;
      b2 = 0.57000 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.14;
    }
    this.noiseBuffer = buffer;

    // Arena Convolver Impulse Response (~1.4s chilled indoor hall decay)
    const irLen = Math.floor(sampleRate * 1.4);
    const irBuf = ctx.createBuffer(2, irLen, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const irData = irBuf.getChannelData(ch);
      for (let i = 0; i < irLen; i++) {
        const t = i / irLen;
        irData[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.8) * 0.45;
      }
    }
    const convolver = ctx.createConvolver();
    convolver.buffer = irBuf;
    const revGain = ctx.createGain();
    revGain.gain.value = 0.34;
    convolver.connect(revGain);
    revGain.connect(master);
    this.reverbNode = convolver;

    // Continuous Stone Slide Rumble Loop
    const slideSrc = ctx.createBufferSource();
    slideSrc.buffer = buffer;
    slideSrc.loop = true;
    const slideFilter = ctx.createBiquadFilter();
    slideFilter.type = 'lowpass';
    slideFilter.frequency.value = 180;
    slideFilter.Q.value = 1.6;
    const slideGain = ctx.createGain();
    slideGain.gain.value = 0;
    slideSrc.connect(slideFilter);
    slideFilter.connect(slideGain);
    slideGain.connect(master);
    slideSrc.start();
    this.slideFilter = slideFilter;
    this.slideGain = slideGain;

    // Continuous Broom Sweep Scrub Loop
    const sweepSrc = ctx.createBufferSource();
    sweepSrc.buffer = buffer;
    sweepSrc.loop = true;
    const sweepFilter = ctx.createBiquadFilter();
    sweepFilter.type = 'bandpass';
    sweepFilter.frequency.value = 2400;
    sweepFilter.Q.value = 1.6;
    const sweepGain = ctx.createGain();
    sweepGain.gain.value = 0;
    sweepSrc.connect(sweepFilter);
    sweepFilter.connect(sweepGain);
    sweepGain.connect(master);
    sweepSrc.start();
    this.sweepFilter = sweepFilter;
    this.sweepGain = sweepGain;

    this.initialized = true;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.volume,
        this.ctx.currentTime,
        0.04
      );
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.04);
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public updateContinuousLoops(maxStoneSpeed: number, sweepIntensity: number, dt: number): void {
    if (!this.initialized || !this.ctx || !this.slideGain || !this.sweepGain) return;
    const now = this.ctx.currentTime;

    // Granite pebble rumble scales smoothly with moving stone speed
    const normSpeed = Math.min(1, maxStoneSpeed / 6.5);
    const targetSlideGain = maxStoneSpeed > 0.04 ? 0.045 + normSpeed * 0.14 : 0;
    this.slideGain.gain.setTargetAtTime(targetSlideGain, now, 0.05);
    if (this.slideFilter) {
      this.slideFilter.frequency.setTargetAtTime(140 + normSpeed * 280, now, 0.05);
    }

    // Rhythmic sweeping scrub (~7.5 Hz stroke cadence)
    if (sweepIntensity > 0.05) {
      this.sweepOscPhase += dt * 44;
      const cadence = 0.52 + 0.48 * Math.abs(Math.sin(this.sweepOscPhase));
      this.sweepGain.gain.setTargetAtTime(sweepIntensity * 0.24 * cadence, now, 0.025);
      if (this.sweepFilter) {
        this.sweepFilter.frequency.setTargetAtTime(1900 + cadence * 1400, now, 0.03);
      }
    } else {
      this.sweepGain.gain.setTargetAtTime(0, now, 0.04);
    }
  }

  public playStoneHit(impactSpeed: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const strength = Math.min(1, Math.max(0.15, impactSpeed / 5.5));

    // Crisp transient granite crack
    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1850;
    bp.Q.value = 1.2;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.45 * strength, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    noiseSrc.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.masterGain);
    if (this.reverbNode) nGain.connect(this.reverbNode);
    noiseSrc.start(now);
    noiseSrc.stop(now + 0.12);

    // Resonant granite stone modal harmonics
    for (const [freq, amp, decay] of [
      [255, 0.26, 0.14],
      [1190, 0.18, 0.085],
      [2680, 0.10, 0.055],
    ]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      const oGain = this.ctx.createGain();
      oGain.gain.setValueAtTime(amp * strength, now);
      oGain.gain.exponentialRampToValueAtTime(0.0008, now + decay);
      osc.connect(oGain);
      oGain.connect(this.masterGain);
      if (this.reverbNode) oGain.connect(this.reverbNode);
      osc.start(now);
      osc.stop(now + decay + 0.02);
    }
  }

  public playCrowdCheer(intensity: number = 0.7): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 950;
    filter.Q.value = 0.75;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18 * intensity, now + 0.35);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 2.2);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    if (this.reverbNode) gain.connect(this.reverbNode);

    src.start(now);
    src.stop(now + 2.3);
  }

  public playChime(freq: number = 660, duration: number = 0.16): void {
    if (!this.initialized || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + duration);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
