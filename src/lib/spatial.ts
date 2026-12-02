/**
 * 3D audio ("8D"): the song is placed in space with an HRTF panner (how your ears hear direction)
 * and slowly circles your head, with a touch of room reverb. Best with headphones.
 *
 *   input ─┬─ dry ─────────────────────────┬─ output
 *          └─ HRTF panner ─┬─ spatial ─────┤
 *                          └─ reverb ─ wet ┘
 * Switching crossfades between the dry and the spatial path, so it never clicks.
 */
export interface Spatial {
  input: AudioNode;
  output: AudioNode;
  set(on: boolean): void;
}

/** One rotation every `ORBIT_S` seconds, `RADIUS` metres from your head. */
const ORBIT_S = 14;
const RADIUS = 2;

function impulse(ctx: AudioContext, seconds = 1.4, decay = 3) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

export function createSpatial(ctx: AudioContext): Spatial {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const dry = ctx.createGain();
  const spatial = ctx.createGain();
  const wet = ctx.createGain();
  const panner = new PannerNode(ctx, { panningModel: "HRTF", distanceModel: "inverse", refDistance: 1.6, rolloffFactor: 0.6, positionX: 0, positionY: 0, positionZ: -RADIUS });
  const reverb = ctx.createConvolver();
  reverb.buffer = impulse(ctx);

  input.connect(dry).connect(output);
  // the 3D path (HRTF + room) is only wired in while 3D is on: it costs CPU even when muted
  panner.connect(spatial).connect(output);
  panner.connect(reverb).connect(wet).connect(output);
  // the panner's distance attenuation makes the 3D path quieter: make up for it
  dry.gain.value = 1;
  spatial.gain.value = 0;
  wet.gain.value = 0;

  // The circle is drawn by slow oscillators on the audio thread (sin → x, -cos → z, a slower
  // sin → height), not a page timer: it keeps turning smoothly when Glint is minimized, and the
  // page does no work for it.
  const wave = (cos: boolean) => ctx.createPeriodicWave(new Float32Array(cos ? [0, 1] : [0, 0]), new Float32Array(cos ? [0, 0] : [0, 1]), { disableNormalization: true });
  const orbit = () =>
    ([
      [panner.positionX, false, RADIUS, 1],
      [panner.positionZ, true, -RADIUS, 1],
      [panner.positionY, false, 0.6, 0.5],
    ] as const).map(([param, cos, depth, speed]) => {
      param.value = 0;
      const osc = new OscillatorNode(ctx, { frequency: speed / ORBIT_S });
      osc.setPeriodicWave(wave(cos));
      osc.connect(new GainNode(ctx, { gain: depth })).connect(param);
      osc.start();
      return osc;
    });
  let oscs: OscillatorNode[] = [];
  let wired = false;
  let off = 0;

  return {
    input,
    output,
    set(on) {
      const t = ctx.currentTime;
      dry.gain.setTargetAtTime(on ? 0 : 1, t, 0.15);
      spatial.gain.setTargetAtTime(on ? 1.35 : 0, t, 0.15);
      wet.gain.setTargetAtTime(on ? 0.22 : 0, t, 0.15);
      clearTimeout(off);
      if (on) {
        if (!wired) input.connect(panner);
        wired = true;
        if (!oscs.length) oscs = orbit();
      } else
        off = window.setTimeout(() => {
          if (wired) input.disconnect(panner);
          wired = false;
          oscs.forEach((o) => o.stop());
          oscs = [];
        }, 900);
    },
  };
}
