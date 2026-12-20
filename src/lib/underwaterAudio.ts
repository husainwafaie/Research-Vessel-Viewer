/**
 * underwaterAudio — fully procedural ambient soundscape (no audio assets).
 *
 * Graph:
 *   brown noise (looped buffer) ─┬─ lowpass 160 Hz ──────────── rumbleGain ─┐
 *                                └─ bandpass 450 Hz ─ swellGain (LFO 0.07Hz)┤
 *   whale-call osc (scheduled) ─── feedback delay ──────────────────────────┼─ master → out
 *                                                                           ┘
 * The low rumble is the constant pressure of the water column; the swell
 * layer breathes slowly like distant surge; sparse synthesized whale calls
 * (pitch-glide triangle through a feedback delay) add life every 25–50 s.
 *
 * Browser autoplay policy: the AudioContext is created lazily inside a user
 * gesture (the Dive button click) via ensureStarted(). If underwater mode is
 * instead entered by scrolling (no gesture), the context starts suspended —
 * callers should invoke resumeIfSuspended() from any later pointer event.
 *
 * Distant thunder is the one sound above water: it bypasses the master.
 *
 * Page-lifetime singleton — no disposal needed.
 */

const MASTER_LEVEL = 0.16; // overall loudness ceiling — ambience, not music

class UnderwaterAudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private level = 0; // 0–1 target set by depth/mode
  private muted = false;
  /** 10 ms of white noise for the sperm whale's clicks, made on first use. */
  private clickNoise: AudioBuffer | null = null;
  /** Brown noise for thunder, made on first use. */
  private thunderNoise: AudioBuffer | null = null;

  /** Create and start the graph. Call from within a user gesture. */
  ensureStarted(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }

    const ctx = new AudioContext();
    this.ctx = ctx;

    // ── Master ──────────────────────────────────────────────────────────
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    this.master = master;

    // ── Brown noise source (4 s loop) ───────────────────────────────────
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.5;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    // ── Layer 1: deep pressure rumble ───────────────────────────────────
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 160;
    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = 0.7;
    noise.connect(lowpass).connect(rumbleGain).connect(master);

    // ── Layer 2: slow surge swells ──────────────────────────────────────
    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 450;
    bandpass.Q.value = 0.8;
    const swellGain = ctx.createGain();
    swellGain.gain.value = 0.12;
    // LFO breathes the swell layer between ~0.04 and 0.20
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.08;
    lfo.connect(lfoDepth).connect(swellGain.gain);
    noise.connect(bandpass).connect(swellGain).connect(master);

    noise.start();
    lfo.start();

    this.applyGain();
    this.scheduleWhaleCall();
  }

  /** Resume a context that was created outside a gesture and suspended. */
  resumeIfSuspended(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /** 0–1 ambience level (0 above water, scales with depth below). */
  setLevel(level: number): void {
    this.level = Math.min(1, Math.max(0, level));
    this.applyGain();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGain();
  }

  private applyGain(): void {
    if (!this.ctx || !this.master) return;
    const target = this.muted ? 0 : this.level * MASTER_LEVEL;
    // ~1.5 s ease — matches the visual fade pace of the underwater effects
    this.master.gain.setTargetAtTime(target, this.ctx.currentTime, 0.5);
  }

  /**
   * Sparse synthesized whale call.
   *
   * A bare pitch glide reads as a siren, not an animal, so the moan is
   * built from the cues that make a call sound vocal:
   *   - low fundamental (90–140 Hz) with three slightly inharmonic partials
   *   - a moan contour: brief upward scoop, then a long falling tail —
   *     never the symmetric up-down sweep of an alarm
   *   - slow vibrato (~4–6 Hz) shared by all partials
   *   - a 500 Hz low-pass so the timbre is muffled by the water column
   *   - the feedback delay smears it into the distance
   * Fundamental, duration, and vibrato rate are randomized per call so no
   * two moans are identical.
   */
  private scheduleWhaleCall(): void {
    const delayMs = 25_000 + Math.random() * 25_000;
    setTimeout(() => {
      this.sing();
      this.scheduleWhaleCall();
    }, delayMs);
  }

  /**
   * One whale call, now — also sung by a whale swimming past the camera,
   * so the call you hear belongs to the animal you see. `nearness` (0…1)
   * opens the low-pass: a close animal sounds less muffled.
   */
  sing(nearness = 0): void {
    const ctx = this.ctx;
    // Only sing when audible — skip silently at the surface or when muted
    if (!ctx || !this.master || this.muted || this.level <= 0.05) return;
    const t = ctx.currentTime;
    const f0 = 90 + Math.random() * 50; // fundamental, Hz
    const dur = 3.5 + Math.random() * 2.5; // seconds

    // Pitch contour sampled into a curve so every partial glides
    // together: scoop up to f0 over the first ~18%, then fall to
    // ~0.62·f0 with an accelerating (concave) descent
    const N = 64;
    const contour = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      contour[i] =
        u < 0.18
          ? f0 * (0.85 + 0.15 * Math.sin((u / 0.18) * Math.PI * 0.5))
          : f0 * (1.0 - 0.38 * Math.pow((u - 0.18) / 0.82, 1.4));
    }

    // Envelope: slow swell, gentle sustain decay, fade to silence
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.3, t + dur * 0.25);
    env.gain.linearRampToValueAtTime(0.2, t + dur * 0.7);
    env.gain.linearRampToValueAtTime(0, t + dur);

    // Muffled timbre — the water column eats everything bright
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 500 + 700 * Math.min(Math.max(nearness, 0), 1);
    lowpass.connect(env);

    // Shared vibrato: an audio-rate input on each frequency param sums
    // with its value curve, warbling all partials in unison
    const vibrato = ctx.createOscillator();
    vibrato.frequency.value = 4 + Math.random() * 2;
    const vibDepth = ctx.createGain();
    vibDepth.gain.value = f0 * 0.012;
    vibrato.connect(vibDepth);

    // Three partials; slight inharmonicity keeps it vocal, not synth
    const partials = [
      { ratio: 1.0, gain: 1.0 },
      { ratio: 2.003, gain: 0.4 },
      { ratio: 3.01, gain: 0.15 },
    ];
    const nodes: AudioNode[] = [lowpass, env, vibrato, vibDepth];
    for (const p of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const curve = new Float32Array(N);
      for (let i = 0; i < N; i++) curve[i] = contour[i] * p.ratio;
      osc.frequency.setValueCurveAtTime(curve, t, dur);
      vibDepth.connect(osc.frequency);
      const g = ctx.createGain();
      g.gain.value = p.gain;
      osc.connect(g).connect(lowpass);
      osc.start(t);
      osc.stop(t + dur + 0.1);
      nodes.push(osc, g);
    }
    vibrato.start(t);
    vibrato.stop(t + dur + 0.1);

    // Feedback delay smears the call into the distance
    const delay = ctx.createDelay(1.0);
    delay.delayTime.value = 0.42;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.3;
    delay.connect(feedback).connect(delay);
    env.connect(delay);
    env.connect(this.master);
    delay.connect(this.master);
    nodes.push(delay, feedback);

    // Let the delay tail ring out, then release the nodes
    setTimeout(
      () => {
        for (const node of nodes) node.disconnect();
      },
      (dur + 5) * 1000,
    );
  }

  /**
   * One sperm whale echolocation click, now. A real click is a few
   * milliseconds of broadband sound followed by fainter copies of itself a
   * few ms apart (reflections inside the whale's head), which gives it a
   * hard, knocking "clack" rather than a tick. `nearness` (0…1) sets the
   * loudness and opens the low-pass: distant clicks are dull knocks.
   */
  click(nearness: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted || this.level <= 0.05) return;
    const near = Math.min(Math.max(nearness, 0), 1);

    if (!this.clickNoise) {
      const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.01), ctx.sampleRate);
      const d = buffer.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.clickNoise = buffer;
    }

    const t = ctx.currentTime;
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 900 + 3500 * near;
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 250;
    lowpass.connect(highpass).connect(this.master);

    const nodes: AudioNode[] = [lowpass, highpass];
    // The pulse and two fading copies 4 ms apart
    [1, 0.45, 0.2].forEach((gain, i) => {
      const src = ctx.createBufferSource();
      src.buffer = this.clickNoise;
      const env = ctx.createGain();
      const at = t + i * 0.004;
      env.gain.setValueAtTime(gain * (0.25 + 1.1 * near), at);
      env.gain.exponentialRampToValueAtTime(0.001, at + 0.006);
      src.connect(env).connect(lowpass);
      src.start(at);
      src.stop(at + 0.012);
      nodes.push(src, env);
    });
    setTimeout(() => nodes.forEach((n) => n.disconnect()), 200);
  }

  /**
   * Distant thunder, now — the one sound above water, so it goes straight
   * to the output rather than through the depth-scaled master. A crack is
   * lost over a kilometre or two: what arrives is the low rumble, rolling
   * as sound from different lengths of the channel comes in one after
   * another — here a handful of swells at random moments on a long decay,
   * brown noise through a low-pass that closes as it rolls on. `loudness`
   * (0…1) sets the level and how bright the first of it is.
   */
  thunder(loudness: number): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || ctx.state !== 'running') return;
    const loud = Math.min(Math.max(loudness, 0), 1);

    if (!this.thunderNoise) {
      const buffer = ctx.createBuffer(1, ctx.sampleRate * 10, ctx.sampleRate);
      const d = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < d.length; i++) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        d[i] = last * 3.5;
      }
      this.thunderNoise = buffer;
    }

    const t = ctx.currentTime;
    const dur = 5 + Math.random() * 3 + loud * 2;
    // The roll: swells at random moments on a decaying envelope
    const N = 128;
    const curve = new Float32Array(N);
    const swells = Array.from({ length: 4 + Math.floor(Math.random() * 4) }, () => ({
      at: Math.random() * 0.6,
      height: 0.4 + Math.random() * 0.6,
      width: 0.03 + Math.random() * 0.08,
    }));
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      let v = Math.min(1, u / 0.03) * Math.exp(-u * 2.6) * 0.55;
      for (const sw of swells) v += sw.height * Math.exp(-(((u - sw.at) / sw.width) ** 2)) * Math.exp(-u * 1.8);
      // Fade to silence at the end
      curve[i] = v * 0.55 * loud * Math.min(1, (1 - u) / 0.15);
    }

    const src = ctx.createBufferSource();
    src.buffer = this.thunderNoise;
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(220 + 380 * loud, t);
    lowpass.frequency.exponentialRampToValueAtTime(90, t + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.setValueCurveAtTime(curve, t + 0.01, dur);
    src.connect(lowpass).connect(env).connect(ctx.destination);
    src.start(t, Math.random() * 2, dur + 0.1);
    setTimeout(() => [src, lowpass, env].forEach((n) => n.disconnect()), (dur + 1) * 1000);
  }
}

export const underwaterAudio = new UnderwaterAudioEngine();
