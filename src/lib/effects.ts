import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * Sound effects between the song and your speakers:
 *   source → 10-band equalizer → pitch shifter → (dry + reverb) → 3D audio → out
 * plus speed on the audio element. Settings are kept (localStorage "glint-fx").
 */

export const BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const bandLabel = (f: number) => (f >= 1000 ? `${f / 1000}k` : String(f));

type Gains = number[];
export const PRESETS: Record<"enhance" | "genres" | "accents", { name: string; gains: Gains }[]> = {
  enhance: [
    { name: "Hi-Fi", gains: [2, 1.5, 0.5, 0, 0, 0, 0.5, 1.5, 2, 2.5] },
    { name: "Clarity", gains: [0, 0, -0.5, -1, 0, 1.5, 2.5, 3, 2, 1] },
    { name: "Warmth", gains: [2.5, 2, 1.5, 1, 0, -0.5, -1, -1, -0.5, 0] },
    { name: "Spacious", gains: [1, 0.5, 0, -0.5, -1, 0, 1, 2, 2.5, 3] },
    { name: "Headphones", gains: [3, 2, 0.5, 0, -0.5, 0, 0.5, 1, 1.5, 1] },
    { name: "Laptop", gains: [-4, -2, 0, 1.5, 2, 2, 1.5, 1, 0.5, 0] },
    { name: "Night", gains: [-3, -2, -1, 0, 1, 1.5, 1, 0, -1.5, -2] },
    { name: "Punch", gains: [4, 3.5, 2, 0, -1, -0.5, 0.5, 1.5, 1, 0.5] },
    { name: "Smooth", gains: [1, 1, 0.5, 0, 0, -0.5, -1, -1.5, -2, -2.5] },
  ],
  genres: [
    { name: "Pop", gains: [-1, 0, 1, 2, 2.5, 2, 1, 0, -0.5, -1] },
    { name: "Rock", gains: [3, 2, 1, 0, -0.5, 0, 1, 2, 2.5, 3] },
    { name: "Hip-Hop", gains: [4.5, 4, 2, 0.5, -0.5, -0.5, 0.5, 1, 1.5, 2] },
    { name: "EDM", gains: [4, 3.5, 1.5, 0, -1, 0, 1, 2, 3, 3] },
    { name: "Phonk", gains: [5, 4.5, 2, 0, -1, 0, 1, 2, 2, 1.5] },
    { name: "R&B", gains: [3, 4, 2.5, 0.5, -1, -0.5, 1, 1.5, 1.5, 2] },
    { name: "Jazz", gains: [2, 1.5, 0.5, 1, -1, -1, 0, 1, 1.5, 2] },
    { name: "Classical", gains: [3, 2, 1.5, 1, 0, 0, 0, 1, 2, 2.5] },
    { name: "Acoustic", gains: [2, 1.5, 1, 0.5, 1, 1, 1.5, 2, 1.5, 1] },
  ],
  accents: [
    { name: "Bass boost", gains: [6, 5, 3.5, 1.5, 0, 0, 0, 0, 0, 0] },
    { name: "Bass cut", gains: [-6, -5, -3, -1, 0, 0, 0, 0, 0, 0] },
    { name: "Vocals", gains: [-2, -1.5, -1, 0.5, 2, 3, 3, 2, 0, -1] },
    { name: "Treble boost", gains: [0, 0, 0, 0, 0, 0.5, 1.5, 3, 4.5, 5.5] },
    { name: "Treble cut", gains: [0, 0, 0, 0, 0, -0.5, -1.5, -3, -4.5, -5.5] },
    { name: "Loudness", gains: [4, 3, 0, -1, -1.5, -1, 0, 1, 3, 4] },
    { name: "Deep", gains: [5, 4, 2, 0, -1, -2, -2, -1, 0, 0] },
    { name: "Bright", gains: [-1, -1, 0, 0, 0, 1, 2, 3, 3.5, 4] },
    { name: "Flat", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  ],
};

export interface FxState {
  eqOn: boolean;
  gains: Gains;
  /** the preset the bands came from, null once you move one */
  preset: string | null;
  mine: { name: string; gains: Gains }[];
  speed: number;
  /** semitones */
  pitch: number;
  /** vinyl / tape: speed changes the pitch with it */
  link: boolean;
  /** keep speed and pitch when the next song starts */
  keep: boolean;
  reverb: boolean;
}

export const useFx = create<FxState>()(
  persist(
    (): FxState => ({ eqOn: false, gains: BANDS.map(() => 0), preset: null, mine: [], speed: 1, pitch: 0, link: true, keep: true, reverb: false }),
    { name: "glint-fx" },
  ),
);

/** Pitch shift without changing speed: two crossfaded read heads on a 80 ms delay line. */
const WORKLET = `
class GlintPitch extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: "ratio", defaultValue: 1, minValue: 0.25, maxValue: 4 }]; }
  constructor() {
    super();
    this.size = Math.floor(sampleRate * 0.08);
    this.len = this.size * 2;
    this.buf = [new Float32Array(this.len), new Float32Array(this.len)];
    this.w = 0;
    this.phase = 0;
  }
  read(b, pos) {
    pos = (pos % this.len + this.len) % this.len;
    const i = Math.floor(pos), f = pos - i;
    return b[i] * (1 - f) + b[(i + 1) % this.len] * f;
  }
  process(inputs, outputs, params) {
    const input = inputs[0], output = outputs[0];
    if (!input.length) return true;
    const ratio = params.ratio[0];
    const n = output[0].length;
    for (let s = 0; s < n; s++) {
      this.phase += (1 - ratio) / this.size;
      if (this.phase >= 1) this.phase -= 1;
      if (this.phase < 0) this.phase += 1;
      const p2 = (this.phase + 0.5) % 1;
      const g1 = Math.sin(Math.PI * this.phase), g2 = Math.sin(Math.PI * p2);
      for (let c = 0; c < output.length; c++) {
        const b = this.buf[c] || this.buf[0];
        b[this.w] = (input[c] || input[0])[s];
        output[c][s] = ratio === 1 ? b[this.w] : g1 * this.read(b, this.w - this.phase * this.size) + g2 * this.read(b, this.w - p2 * this.size);
      }
      this.w = (this.w + 1) % this.len;
    }
    return true;
  }
}
registerProcessor("glint-pitch", GlintPitch);`;

function impulse(ctx: AudioContext, seconds = 3, decay = 2.6) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

export interface Effects {
  input: AudioNode;
  output: AudioNode;
}

/** Builds the effect chain and keeps it in step with the settings. */
export function createEffects(ctx: AudioContext, media: HTMLMediaElement): Effects {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const filters = BANDS.map((f, i) => {
    const b = ctx.createBiquadFilter();
    b.type = i === 0 ? "lowshelf" : i === BANDS.length - 1 ? "highshelf" : "peaking";
    b.frequency.value = f;
    b.Q.value = 1.1;
    return b;
  });
  // a little headroom so boosts don't clip
  const pre = ctx.createGain();
  input.connect(pre);
  let node: AudioNode = pre;
  for (const f of filters) node = node.connect(f);
  const eqOut = node;

  // pitch: a worklet; until it has loaded, the chain skips it
  const afterPitch = ctx.createGain();
  eqOut.connect(afterPitch);
  let pitchNode: AudioWorkletNode | null = null;
  ctx.audioWorklet
    .addModule(URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" })))
    .then(() => {
      pitchNode = new AudioWorkletNode(ctx, "glint-pitch", { outputChannelCount: [2] });
      apply(useFx.getState());
    })
    .catch(() => {});
  let routedThroughPitch = false;

  // reverb: a send next to the dry signal
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  const verb = ctx.createConvolver();
  verb.buffer = impulse(ctx);
  afterPitch.connect(dry).connect(output);
  verb.connect(wet).connect(output);
  wet.gain.value = 0;
  // the reverb is only wired in while it's on: a convolver costs a lot of CPU even when muted
  let verbOn = false;
  let verbOff = 0;
  const setVerb = (on: boolean) => {
    if (on === verbOn) return;
    verbOn = on;
    clearTimeout(verbOff);
    if (on) afterPitch.connect(verb);
    // let the tail fade out first
    else verbOff = window.setTimeout(() => !verbOn && afterPitch.disconnect(verb), 800);
  };

  function apply(s: FxState) {
    const t = ctx.currentTime;
    const maxBoost = Math.max(0, ...s.gains);
    pre.gain.setTargetAtTime(s.eqOn ? Math.pow(10, -maxBoost / 2 / 20) : 1, t, 0.05);
    filters.forEach((f, i) => f.gain.setTargetAtTime(s.eqOn ? s.gains[i] ?? 0 : 0, t, 0.05));

    // speed: linked = vinyl (pitch moves with it), unlinked = same pitch, any speed
    const linkedRate = s.speed * (s.link ? Math.pow(2, s.pitch / 12) : 1);
    media.playbackRate = media.defaultPlaybackRate = Math.max(0.25, Math.min(4, s.link ? linkedRate : s.speed));
    media.preservesPitch = !s.link;
    // unlinked pitch goes through the worklet
    const wantPitch = !s.link && Math.abs(s.pitch) > 0.01 && !!pitchNode;
    if (wantPitch !== routedThroughPitch && pitchNode) {
      eqOut.disconnect();
      pitchNode.disconnect();
      if (wantPitch) eqOut.connect(pitchNode).connect(afterPitch);
      else eqOut.connect(afterPitch);
      routedThroughPitch = wantPitch;
    }
    if (pitchNode) pitchNode.parameters.get("ratio")!.setValueAtTime(Math.pow(2, s.pitch / 12), t);

    setVerb(s.reverb);
    dry.gain.setTargetAtTime(s.reverb ? 0.82 : 1, t, 0.1);
    wet.gain.setTargetAtTime(s.reverb ? 0.35 : 0, t, 0.1);
  }
  apply(useFx.getState());
  useFx.subscribe(apply);
  return { input, output };
}

/** Speed on its own (also for the element that plays live radio). */
export function applySpeed(media: HTMLMediaElement) {
  const s = useFx.getState();
  media.playbackRate = media.defaultPlaybackRate = s.link ? s.speed * Math.pow(2, s.pitch / 12) : s.speed;
  media.preservesPitch = !s.link;
}

/** A new song: without "keep across tracks", back to normal speed and pitch. */
export function onTrackChange() {
  const s = useFx.getState();
  if (!s.keep && (s.speed !== 1 || s.pitch !== 0)) useFx.setState({ speed: 1, pitch: 0 });
}
