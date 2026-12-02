/**
 * Signed-in playback through YouTube's TV client, run in Glint's hidden youtube.com page (this
 * page has the TV user agent). YouTube serves TV audio over SABR, its streaming protocol, so the
 * googlevideo library reads it and the whole song goes back to Glint.
 */
import { SabrStream } from "googlevideo/sabr-stream";
import { VideoPlaybackAbrRequest } from "googlevideo/protos";
import { base64ToU8, buildSabrFormat, EnabledTrackTypes } from "googlevideo/utils";
import type { FormatStream } from "googlevideo/shared-types";
import { getTvSession, resetTvSession } from "./tv-session";
import { solveN } from "./n-solver";

const TV_CLIENT_INFO = { hl: "en_US", deviceMake: "Unknown", deviceModel: "Unknown", osName: "Unknown_0" };
const CPN_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const MAX_BYTES = 200 * 1024 * 1024;

type Json = Record<string, unknown>;
const rec = (v: unknown) => (v && typeof v === "object" ? (v as Json) : undefined);
const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v ? Number(v) : undefined);

const cpn = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => CPN_ALPHABET[b & 63]).join("");

function readFormat(raw: unknown): FormatStream | null {
  const f = rec(raw);
  const itag = num(f?.itag);
  const bitrate = num(f?.bitrate);
  if (!f || itag === undefined || bitrate === undefined) return null;
  const audioTrackId = str(rec(f.audioTrack)?.id);
  return {
    itag,
    bitrate,
    mimeType: str(f.mimeType),
    lastModified: str(f.lastModified),
    xtags: str(f.xtags),
    audioQuality: str(f.audioQuality),
    averageBitrate: num(f.averageBitrate),
    contentLength: str(f.contentLength),
    approxDurationMs: str(f.approxDurationMs),
    audioChannels: num(f.audioChannels),
    width: num(f.width),
    height: num(f.height),
    qualityLabel: str(f.qualityLabel),
    isDrc: f.isDrc === true,
    ...(audioTrackId ? { audioTrackId } : {}),
  } as FormatStream;
}

/** The TV client adds its device info to every SABR request. */
function withClientInfo(body: BodyInit | null | undefined) {
  if (!(body instanceof Uint8Array)) return body;
  const req = VideoPlaybackAbrRequest.decode(body);
  req.streamerContext = { sabrContexts: [], unsentSabrContexts: [], ...req.streamerContext, clientInfo: { ...req.streamerContext?.clientInfo, ...TV_CLIENT_INFO } };
  return VideoPlaybackAbrRequest.encode(req).finish();
}

/** The page's own fetch already speaks as the TV app (user agent, youtube.com origin). */
const tvFetch: typeof fetch = (input, init = {}) => fetch(input, { ...init, body: withClientInfo(init.body) as BodyInit });

/** The whole song (opus in webm, or aac in mp4) for a signed-in account. */
export async function resolveTvAudio(videoId: string, auth: string): Promise<Uint8Array> {
  const { session } = await getTvSession();
  const { signatureTimestamp } = await solveN(session.playerId, []);
  const c = cpn();

  const res = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: auth,
      "x-youtube-client-name": "7",
      "x-youtube-client-version": session.clientVersion,
      "x-goog-visitor-id": session.visitorData,
    },
    body: JSON.stringify({
      videoId,
      cpn: c,
      contentCheckOk: true,
      racyCheckOk: true,
      context: {
        client: { clientName: "TVHTML5", clientVersion: session.clientVersion, hl: "en", gl: "US", userAgent: navigator.userAgent, visitorData: session.visitorData, tvAppInfo: { livingRoomPoTokenId: session.livingRoomPoTokenId } },
        user: { lockedSafetyMode: false },
      },
      playbackContext: { contentPlaybackContext: { html5Preference: "HTML5_PREF_WANTS", signatureTimestamp } },
    }),
  });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) resetTvSession();
    throw new Error(`YouTube TV player answered HTTP ${res.status}`);
  }
  const body = (await res.json()) as Json;
  const play = rec(body.playabilityStatus);
  if (str(play?.status) !== "OK") throw new Error(str(play?.reason) ?? str(play?.status) ?? "YouTube TV refused it");
  const streaming = rec(body.streamingData);
  const abrUrl = str(streaming?.serverAbrStreamingUrl);
  const ustreamer = str(rec(rec(rec(body.playerConfig)?.mediaCommonConfig)?.mediaUstreamerRequestConfig)?.videoPlaybackUstreamerConfig);
  const formats = (Array.isArray(streaming?.adaptiveFormats) ? streaming.adaptiveFormats : []).map(readFormat).filter((f): f is FormatStream => !!f);
  if (!abrUrl || !ustreamer || !formats.length) throw new Error("YouTube TV gave no stream");

  const url = new URL(abrUrl);
  const n = url.searchParams.get("n");
  if (n) {
    const [fixed] = (await solveN(session.playerId, [n])).values;
    if (fixed) url.searchParams.set("n", fixed);
  }
  url.searchParams.set("cpn", c);
  url.searchParams.set("alr", "yes");

  const po = base64ToU8(session.poToken);
  const stream = new SabrStream({
    videoId,
    formats: formats.map(buildSabrFormat),
    serverAbrStreamingUrl: url.toString(),
    videoPlaybackUstreamerConfig: ustreamer,
    clientInfo: { clientName: 7, clientVersion: session.clientVersion },
    poToken: session.poToken,
    fetchFunction: tvFetch,
    callbacks: { onMintPoToken: () => Promise.resolve(po) },
  } as ConstructorParameters<typeof SabrStream>[0]);
  const { audioStream } = stream.start({ enabledTrackTypes: EnabledTrackTypes.AUDIO_ONLY, audioPreferences: { container: "webm" }, isPostLiveDvr: false } as Parameters<SabrStream["start"]>[0]);
  const reader = audioStream.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = new Uint8Array(value.byteLength);
      chunk.set(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
      parts.push(chunk);
      total += chunk.byteLength;
      if (total > MAX_BYTES) throw new Error("song is too large");
    }
  } catch (e) {
    void stream.abort();
    throw e;
  }
  if (!total) throw new Error("YouTube TV stream returned no audio");
  const bytes = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    bytes.set(p, off);
    off += p.byteLength;
  }
  return bytes;
}
