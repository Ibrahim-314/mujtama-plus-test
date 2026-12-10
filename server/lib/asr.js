/* Speech-to-text adapter (Phase 14): Arabic transcription through an OpenAI-compatible /audio/transcriptions endpoint.
 * v2.188.1 «AI Core» close-out: the app-key path (OPENAI_API_KEY / WHISPER_API_KEY → api.openai.com) is OFF — the app pays no AI
 * provider for member content. Only a self-hosted, keyless faster-whisper / whisper.cpp server (WHISPER_URL, operator infrastructure)
 * is used; without it, transcription is "unavailable". Member-paid transcription comes later as an AI Core tool (docs/AI-CORE.md). */
const fs = require("node:fs");
function createASR() {
  const url = process.env.WHISPER_URL || null;
  const key = null; // never an app key
  return {
    available: !!url,
    async transcribe(file, { lang = "ar" } = {}) {
      if (!url) return null;
      const form = new FormData();
      form.append("file", new Blob([fs.readFileSync(file)]), "audio.m4a"); form.append("model", process.env.WHISPER_MODEL || "whisper-1"); form.append("language", lang); form.append("response_format", "verbose_json");
      const r = await fetch(url, { method: "POST", body: form, headers: key ? { Authorization: "Bearer " + key } : {} });
      if (!r.ok) throw new Error("asr " + r.status);
      const j = await r.json();
      return { text: j.text || "", segments: (j.segments || []).map(s => ({ start: s.start, end: s.end, text: s.text })) };
    }
  };
}
module.exports = { createASR };
