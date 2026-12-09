const youtube = require('./youtube');

const SAMPLE_RATE = 48000;
const MAX_INPUT_BYTES = 16 * 1024 * 1024;
const MAX_OUTPUT_SECONDS = 180;

function clamp16(value) {
  if (value > 32767) return 32767;
  if (value < -32768) return -32768;
  return value | 0;
}

function resample(pcm, factor) {
  const outLength = Math.max(1, Math.floor(pcm.length / factor));
  const out = new Int16Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const source = i * factor;
    const index = Math.floor(source);
    const next = Math.min(pcm.length - 1, index + 1);
    const fraction = source - index;
    out[i] = clamp16(Math.round(pcm[index] * (1 - fraction) + pcm[next] * fraction));
  }
  return out;
}

function echo(pcm, sampleRate, delayMs = 130, decay = 0.32) {
  const delay = Math.max(1, Math.floor((sampleRate * delayMs) / 1000));
  const out = new Int16Array(pcm.length);
  for (let i = 0; i < pcm.length; i += 1) {
    const wet = i >= delay ? out[i - delay] * decay : 0;
    out[i] = clamp16(pcm[i] + wet);
  }
  return out;
}

function bassBoost(pcm, sampleRate) {
  const out = new Int16Array(pcm.length);
  const alpha = 1 - Math.exp((-2 * Math.PI * 180) / sampleRate);
  let low = 0;
  for (let i = 0; i < pcm.length; i += 1) {
    const sample = pcm[i] / 32768;
    low += alpha * (sample - low);
    const boosted = sample + low * 1.5;
    out[i] = clamp16(Math.round(Math.tanh(boosted) * 32767));
  }
  return out;
}

function tremolo(pcm, sampleRate) {
  const out = new Int16Array(pcm.length);
  const rate = 0.5;
  const depth = 0.7;
  for (let i = 0; i < pcm.length; i += 1) {
    const lfo = 0.5 * (1 - Math.cos((2 * Math.PI * rate * i) / sampleRate));
    out[i] = clamp16(Math.round(pcm[i] * (1 - depth + depth * lfo)));
  }
  return out;
}

function robot(pcm, sampleRate) {
  const out = new Int16Array(pcm.length);
  const carrier = 45;
  for (let i = 0; i < pcm.length; i += 1) {
    const sample = pcm[i] / 32768;
    const mod = Math.sin((2 * Math.PI * carrier * i) / sampleRate);
    out[i] = clamp16(Math.round(Math.tanh(sample * (0.55 + 0.45 * mod) * 1.2) * 32767));
  }
  return out;
}

const EFFECTS = {
  nightcore: {
    label: 'Nightcore',
    description: 'faster + higher pitch',
    apply: (pcm) => resample(pcm, 1.25)
  },
  slowed: {
    label: 'Slowed + reverb',
    description: 'slower + lower pitch + echo',
    apply: (pcm, sampleRate) => echo(resample(pcm, 0.8), sampleRate)
  },
  bass: {
    label: 'Bass boost',
    description: 'boosted low end with soft clip',
    apply: (pcm, sampleRate) => bassBoost(pcm, sampleRate)
  },
  '8d': {
    label: '8D wobble',
    description: 'rotating tremolo',
    apply: (pcm, sampleRate) => tremolo(pcm, sampleRate)
  },
  robot: {
    label: 'Robot',
    description: 'ring-modulated metallic voice',
    apply: (pcm, sampleRate) => robot(pcm, sampleRate)
  },
  chipmunk: {
    label: 'Chipmunk',
    description: 'much faster + high pitch',
    apply: (pcm) => resample(pcm, 1.4)
  },
  deep: {
    label: 'Deep',
    description: 'slower + very low pitch',
    apply: (pcm) => resample(pcm, 0.72)
  }
};

function normalizeEffect(name) {
  const key = String(name || '').trim().toLowerCase();
  if (key === 'vaporwave') return 'slowed';
  return key;
}

function applyEffect(name, pcm, sampleRate) {
  const key = normalizeEffect(name);
  const effect = EFFECTS[key];
  if (!effect) throw new Error(`Unknown effect "${name}"`);
  if (!pcm?.length) throw new Error('Cannot apply effect to empty audio');
  const out = effect.apply(pcm, sampleRate);
  const maxSamples = MAX_OUTPUT_SECONDS * sampleRate;
  return out.length > maxSamples ? out.subarray(0, maxSamples) : out;
}

function detectContainer(buffer) {
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString('latin1') === 'OggS') return 'ogg';
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) return 'webm';
  return 'unknown';
}

async function transformMedia(buffer, effectName, { output = 'voice' } = {}) {
  const key = normalizeEffect(effectName);
  if (!EFFECTS[key]) throw new Error(`Unknown effect "${effectName}"`);
  if (!buffer?.length) throw new Error('No audio to transform');
  if (buffer.length > MAX_INPUT_BYTES) {
    throw new Error(`Audio too large (${buffer.length} bytes, max ${MAX_INPUT_BYTES})`);
  }

  const container = detectContainer(buffer);
  let decoded;
  if (container === 'ogg') {
    decoded = await youtube.decodeOggOpusToMonoPcm(buffer);
  } else if (container === 'webm') {
    decoded = await youtube.decodeWebmOpusToMonoPcm(buffer);
  } else {
    const magic = buffer.subarray(0, 8).toString('hex');
    throw new Error(`Unsupported audio container (magic=${magic}); reply to a voice note`);
  }

  const seconds = decoded.samples / decoded.sampleRate;
  if (seconds > MAX_OUTPUT_SECONDS) {
    throw new Error(`Audio too long (${seconds.toFixed(1)}s, max ${MAX_OUTPUT_SECONDS}s)`);
  }

  const processed = applyEffect(key, decoded.pcm, decoded.sampleRate);
  const outSeconds = processed.length / decoded.sampleRate;
  if (output === 'audio') {
    const mp3 = await youtube.pcmToMp3(processed, decoded.sampleRate);
    return {
      ...mp3,
      effect: key,
      source: container,
      seconds: outSeconds,
      inputSeconds: seconds
    };
  }

  const ogg = await youtube.pcmToMonoOgg(processed, decoded.sampleRate, decoded.preSkip);
  return {
    ...ogg,
    effect: key,
    source: container,
    seconds: outSeconds,
    inputSeconds: seconds,
    waveform: youtube.pcmToWaveform(processed)
  };
}

function helpText() {
  const lines = Object.entries(EFFECTS).map(([key, effect]) => `• .fx ${key} — ${effect.description}`);
  return [
    '*🎛️ CYPHER FX — voice note effects*',
    '',
    'Reply to a voice note or audio message with:',
    '`.fx <effect>` → returns a voice note',
    '`.fx <effect> audio` → returns an audio file',
    '',
    ...lines,
    '',
    'Limits: 3 min / 16 MB. Use `.fx list` to see this help.'
  ].join('\n');
}

module.exports = {
  EFFECTS,
  normalizeEffect,
  applyEffect,
  transformMedia,
  helpText,
  MAX_INPUT_BYTES,
  MAX_OUTPUT_SECONDS,
  SAMPLE_RATE
};
