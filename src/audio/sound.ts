/** All sound is synthesized. Nothing exists until the first touch, as browsers require. */
export class Sound {
  on = true;
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private fire: GainNode | null = null;
  private squish: { gain: GainNode; tone: BiquadFilterNode } | null = null;

  /** Call from a user gesture. */
  wake(): void {
    if (!this.on) return;
    if (!this.ctx) this.build();
    if (this.ctx?.state !== 'running') void this.ctx?.resume().catch(() => undefined);
  }

  setOn(on: boolean): void {
    this.on = on;
    if (on) this.wake();
    if (this.ctx && this.out) this.out.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, 0.03);
  }

  rest(): void { void this.ctx?.suspend().catch(() => undefined); }
  resume(): void { if (this.on) void this.ctx?.resume().catch(() => undefined); }

  private build(): void {
    const ctx = (this.ctx = new AudioContext());
    this.out = ctx.createGain();
    this.out.gain.value = 0.8;
    this.out.connect(ctx.destination);
    // Wet clay: brown noise through a wandering resonant filter.
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let v = 0;
    for (let i = 0; i < data.length; i++) { v = (v + (Math.random() * 2 - 1) * 0.12) / 1.02; data[i] = v * 2.4; }
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const tone = ctx.createBiquadFilter();
    tone.type = 'bandpass'; tone.frequency.value = 320; tone.Q.value = 2.4;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(tone).connect(gain).connect(this.out);
    src.start();
    this.squish = { gain, tone };
    // Wildfire: the same noise, low and rumbling.
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass'; low.frequency.value = 260;
    this.fire = ctx.createGain();
    this.fire.gain.value = 0;
    src.connect(low).connect(this.fire).connect(this.out);
  }

  /** The sound of a tool at work. speed: how fast the finger moves; height: how tall the clay is (0..1). */
  work(feel: { tone: number; edge: number; level: number; notes?: { pitch: number; rate: number } } | null, speed = 0, height = 0, dt = 0): void {
    if (!this.ctx || !this.squish) return;
    const t = this.ctx.currentTime, { gain, tone } = this.squish;
    const pace = Math.min(speed, 1);
    gain.gain.setTargetAtTime(feel ? feel.level * (1 + pace * 1.1) : 0, t, feel ? 0.05 : 0.09);
    if (!feel) return;
    tone.Q.setTargetAtTime(feel.edge, t, 0.05);
    tone.frequency.setTargetAtTime(feel.tone * (1 + height * 1.6 + pace * 1.2 + Math.sin(t * 11) * 0.2), t, 0.05);
    if (feel.notes && Math.random() < feel.notes.rate * dt) this.ping(feel.notes.pitch * (0.7 + Math.random() * 0.9), 0.09, 0.05, 1.25);
  }

  private ping(freq: number, seconds: number, level: number, bend = 1, delay = 0): void {
    if (!this.ctx || !this.out) return;
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * bend, t + seconds);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    o.connect(g).connect(this.out);
    o.start(t); o.stop(t + seconds + 0.05);
  }

  thump(): void { this.ping(125, 0.18, 0.4, 0.5); }
  /** 0 = no fire, 1 = a huge one. */
  blaze(size: number, dt: number): void {
    if (!this.ctx || !this.fire) return;
    this.fire.gain.setTargetAtTime(size * 0.6, this.ctx.currentTime, 0.2);
    if (Math.random() < size * 24 * dt) this.ping(300 + Math.random() * 900, 0.03, 0.05, 0.5);
  }

  /** Clay springing back, or forward again. */
  spring(back: boolean): void { this.ping(back ? 330 : 220, 0.16, 0.16, back ? 0.6 : 1.7); }
  tap(): void { this.ping(1720, 0.12, 0.07); this.ping(2890, 0.07, 0.04); }
  /** A struck bowl. The partials are uneven, as in real ceramic. */
  bowl(): void { [392, 1034, 1890].forEach((f, i) => this.ping(f, 2.4 / (i + 1), 0.16 / (i + 1))); this.ping(587, 2.2, 0.12, 1, 0.14); }
}
