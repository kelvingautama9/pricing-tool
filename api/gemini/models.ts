import { GoogleGenAI } from '@google/genai';

export const config = {
  runtime: 'nodejs',
  maxDuration: 30,
};

export const maxDuration = 30;

function resolveServerApiKey(): string {
  const raw =
    process.env.GEMINI_API_KEY ||
    process.env.VITE_GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.API_KEY ||
    process.env.NEXT_PUBLIC_GEMINI_API_KEY ||
    '';
  return raw.replace(/^["']|["']$/g, '').trim();
}

const CURATED_GEMINI_MODELS = [
  { id: 'gemini-3.5-flash-lite', name: 'gemini-3.5-flash-lite', badge: 'Ultra Cepat' },
  { id: 'gemini-2.5-flash', name: 'gemini-2.5-flash', badge: 'Cepat & Stabil' },
  { id: 'gemini-4-hydrogen', name: 'gemini-4-hydrogen', badge: 'Gemini 4 Flash' },
  { id: 'gemini-2.5-pro', name: 'gemini-2.5-pro', badge: 'Deep Reasoning' },
];

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  try {
    const apiKey = resolveServerApiKey();
    if (!apiKey) {
      res.status(200).json({
        connected: false,
        models: CURATED_GEMINI_MODELS,
      });
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    const liveIds: string[] = [];
    try {
      const pager = await ai.models.list({ config: { pageSize: 50 } });
      for await (const m of pager) {
        const rawName = String(m.name || '').replace(/^models\//, '');
        if (!rawName) continue;
        // Skip deprecated/retired, embedding, tts, image-only, audio-only, robotics models
        if (
          /^(gemini-1\.|gemini-2\.0|gemini-2\.5-flash-lite|gemini-pro$|embedding|text-embedding|imagen|veo|lyria|aqa)/i.test(
            rawName
          ) ||
          /(embedding|tts|imagen|image|audio|live|transcribe|robotics|computer-use)/i.test(rawName)
        ) {
          continue;
        }
        if (/^(gemini-|gemma-)/i.test(rawName)) {
          liveIds.push(rawName);
        }
        if (liveIds.length >= 25) break;
      }
    } finally {
      clearTimeout(timer);
    }

    const merged: Array<{ id: string; name: string; badge: string }> = [...CURATED_GEMINI_MODELS];
    const seen = new Set(merged.map((m) => m.id));

    for (const id of liveIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      let badge = 'Gemini Live';
      if (id.includes('flash-lite')) badge = 'Flash Lite';
      else if (id.includes('4-hydrogen')) badge = 'Gemini 4 Flash';
      else if (id.includes('gemma')) badge = 'Gemma Cloud';
      else if (id.includes('pro')) badge = 'Deep Reasoning';
      merged.push({ id, name: id, badge });
    }

    res.status(200).json({
      connected: true,
      models: merged.slice(0, 12),
    });
  } catch {
    res.status(200).json({
      connected: true,
      models: CURATED_GEMINI_MODELS,
    });
  }
}
