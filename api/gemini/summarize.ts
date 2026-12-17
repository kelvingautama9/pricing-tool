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

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('SUMMARIZE_TIMEOUT')), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  const body =
    typeof req.body === 'string'
      ? (() => {
          try {
            return JSON.parse(req.body);
          } catch {
            return {};
          }
        })()
      : req.body || {};

  const existingSummary = String(body.existingSummary || '').trim();
  const messages = Array.isArray(body.messages) ? body.messages : [];

  if (messages.length === 0) {
    res.status(200).json({ success: true, summary: existingSummary });
    return;
  }

  const apiKey = resolveServerApiKey();
  if (!apiKey) {
    res.status(200).json({ success: false, summary: existingSummary });
    return;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const transcript = messages
      .slice(-20)
      .map(
        (m: { role: string; content: string }) =>
          `${m.role === 'user' ? 'USER' : 'AI'}: ${String(m.content || '').slice(0, 600)}`
      )
      .join('\n');

    const prompt = `Ringkas percakapan berikut menjadi memori singkat (maksimal 6 poin bullet, Bahasa Indonesia, padat & faktual) agar AI tetap mengingat konteks penting tanpa perlu membaca riwayat lama.
WAJIB pertahankan jika ada: nama customer/PT, spesifikasi bahan karton (mis. K150/M125/K125, flute), ukuran P×L mm, qty, harga/diskon/keputusan terakhir, dan nomor PO.
${existingSummary ? `\n[RINGKASAN SEBELUMNYA]\n${existingSummary}\n` : ''}
[PESAN BARU YANG AKAN DIRINGKAS]
${transcript}

Tulis HANYA poin ringkasannya tanpa pembuka/penutup:`;

    const candidates = ['gemini-3.5-flash-lite', 'gemini-2.5-flash'];
    let summaryText = '';

    for (const modelName of candidates) {
      try {
        const genConfig: Record<string, unknown> = {
          max_output_tokens: 350,
        };
        if (modelName.includes('3.5-flash-lite')) {
          genConfig.thinking_level = 'minimal';
        } else {
          genConfig.temperature = 0.1;
        }

        const interaction = await withTimeout(
          ai.interactions.create({
            model: modelName,
            input: prompt,
            store: false,
            generation_config: genConfig as any,
          }),
          9000
        );
        if (interaction.output_text && interaction.output_text.trim()) {
          summaryText = interaction.output_text.trim();
          break;
        }
      } catch {
        // Try next candidate
      }
    }

    res.status(200).json({
      success: Boolean(summaryText),
      summary: summaryText || existingSummary,
    });
  } catch {
    res.status(200).json({ success: false, summary: existingSummary });
  }
}
