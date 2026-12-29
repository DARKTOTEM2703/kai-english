import { MAX_SECONDS } from "./tutor";

const RATE = 16000;
const TICK = 50;
const SILENCE_MS = 1800; // Generoso a propósito: quien aprende hace pausas para pensar.
const NO_SPEECH_MS = 8000;

function rms(data: Float32Array) {
  let sum = 0;
  for (const x of data) sum += x * x;
  return Math.sqrt(sum / data.length);
}

export class Mic {
  private stream?: MediaStream;
  private ctx?: AudioContext;
  private analyser?: AnalyserNode;
  private rec?: MediaRecorder;
  private timer?: ReturnType<typeof setInterval>;
  /** Cambia al cerrar o reabrir: descarta un permiso que llega tarde. */
  private gen = 0;
  private opening?: Promise<boolean>;

  get recording() {
    return this.rec?.state === "recording";
  }

  /** false si se cerró, o se salió de Kai, mientras se pedía permiso: el micrófono queda apagado. */
  open(): Promise<boolean> {
    if (this.stream?.getAudioTracks()[0]?.readyState === "live") return Promise.resolve(true);
    if (this.opening) return this.opening; // Un solo aviso de permiso a la vez.
    this.close();
    const opening = this.request().finally(() => {
      if (this.opening === opening) this.opening = undefined;
    });
    return (this.opening = opening);
  }

  private async request(): Promise<boolean> {
    const mine = this.gen;
    // Los navegadores dentro de otras apps pueden no tener micrófono.
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("Sin acceso al micrófono", "NotSupportedError");
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    if (mine !== this.gen || document.hidden) {
      stream.getTracks().forEach((t) => t.stop());
      return false;
    }
    this.stream = stream;
    this.ctx = new AudioContext();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.ctx.createMediaStreamSource(stream).connect(this.analyser);
    return true;
  }

  /** Graba. onEnd avisa al terminar de hablar (si autoStop() es true) o al llegar al máximo. */
  start(onLevel: (level: number) => void, autoStop: () => boolean, onEnd: () => void) {
    void this.ctx!.resume();
    this.rec = new MediaRecorder(this.stream!, { audioBitsPerSecond: 64_000 });
    this.rec.start();

    const buf = new Float32Array(this.analyser!.fftSize);
    let floor = 0.01;
    let voiced = 0;
    let quiet = 0;
    let elapsed = 0;
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      this.analyser!.getFloatTimeDomainData(buf);
      const level = rms(buf);
      floor = level < floor ? level : Math.min(floor * 1.01, 0.03);
      elapsed += TICK;
      if (level > Math.max(0.012, floor * 2.5)) {
        voiced += TICK;
        quiet = 0;
      } else quiet += TICK;
      onLevel(Math.min(1, level * 6));

      const finished = voiced >= 250 ? quiet >= SILENCE_MS : elapsed >= NO_SPEECH_MS;
      if (elapsed >= MAX_SECONDS * 1000 || (autoStop() && finished)) {
        clearInterval(this.timer);
        onEnd();
      }
    }, TICK);
  }

  /** Devuelve un WAV a 16 kHz sin silencios en los extremos, o null si no hubo voz. */
  async stop(): Promise<Blob | null> {
    clearInterval(this.timer);
    const rec = this.rec;
    if (!rec || rec.state === "inactive") return null;
    const blob = await new Promise<Blob>((resolve) => {
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => resolve(new Blob(chunks, { type: rec.mimeType }));
      rec.stop();
    });
    if (!blob.size) return null;
    const audio = await this.ctx!.decodeAudioData(await blob.arrayBuffer());
    const off = new OfflineAudioContext(1, Math.ceil(audio.duration * RATE), RATE);
    const src = off.createBufferSource();
    src.buffer = audio;
    src.connect(off.destination);
    src.start();
    const samples = trim((await off.startRendering()).getChannelData(0));
    return samples && toWav(samples.subarray(0, MAX_SECONDS * RATE));
  }

  cancel() {
    clearInterval(this.timer);
    if (this.recording) this.rec!.stop();
  }

  /** Al salir de Kai. Un permiso pendiente se deja en paz: la ventana del sistema también puede tapar la página. */
  pause() {
    if (!this.opening) this.close();
  }

  close() {
    this.gen++;
    this.opening = undefined;
    this.cancel();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close();
    this.stream = this.ctx = this.analyser = this.rec = undefined;
  }
}

function trim(data: Float32Array): Float32Array | null {
  const frame = RATE / 50; // 20 ms
  const levels: number[] = [];
  for (let i = 0; i + frame <= data.length; i += frame) levels.push(rms(data.subarray(i, i + frame)));
  const threshold = Math.max(0.008, levels.reduce((a, b) => Math.max(a, b), 0) * 0.08);
  const loud = levels.flatMap((l, i) => (l > threshold ? [i] : []));
  if (loud.length < 8) return null; // Menos de ~160 ms de sonido: ruido o silencio.
  const pad = 12; // Conserva consonantes suaves (th, s, f) en los bordes.
  return data.subarray(Math.max(0, loud[0] - pad) * frame, (loud[loud.length - 1] + pad) * frame);
}

function toWav(samples: Float32Array): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const ascii = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((x, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 0x7fff, true));
  return new Blob([view.buffer as ArrayBuffer], { type: "audio/wav" });
}
