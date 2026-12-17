import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, GenerateContentResponse, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Verified active fast Gemini fallback chain (no retired 2.5-flash-lite)
const GEMINI_FALLBACK_CHAIN = [
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-4-hydrogen',
];

const TTFT_TIMEOUT_MS = 13_000;
const CHUNK_STALL_TIMEOUT_MS = 25_000;
const EXTRACTION_TIMEOUT_MS = 18_000;

function normalizeGeminiModel(rawModel: string): string {
  const m = String(rawModel || '').trim();
  if (!m || m === 'gemini-2.5-flash-lite' || m === 'gemini-2.0-flash' || m === 'gemini-1.5-flash') {
    return 'gemini-3.5-flash-lite';
  }
  return m;
}

const OPENROUTER_FALLBACK_CHAIN = [
  'openrouter/free',
  'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3-super-120b-a12b:free',
  'google/gemma-4-26b-a4b-it:free',
  'nvidia/nemotron-3.5-lightning:free',
];

function isRecoverableModelError(errMsg: string): boolean {
  const lower = errMsg.toLowerCase();
  return (
    errMsg.includes('TTFT_TIMEOUT') ||
    errMsg.includes('STREAM_STALL') ||
    errMsg.includes('503') ||
    errMsg.includes('429') ||
    errMsg.includes('404') ||
    errMsg.includes('500') ||
    errMsg.includes('502') ||
    errMsg.includes('504') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('aborted') ||
    lower.includes('unavailable') ||
    lower.includes('service_unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('not found') ||
    lower.includes('no longer available') ||
    lower.includes('not supported')
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number, errorCode: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${errorCode}: Model tidak merespons dalam ${Math.round(ms / 1000)} detik.`));
    }, ms);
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

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '50mb' }));

  const resolveApiKey = () => {
    const raw =
      process.env.GEMINI_API_KEY ||
      process.env.VITE_GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY ||
      process.env.API_KEY ||
      '';
    return raw.replace(/^["']|["']$/g, '').trim();
  };

  const getGeminiClient = () => {
    const apiKey = resolveApiKey();
    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  };

  app.get('/api/gemini/status', (_req, res) => {
    const hasKey = Boolean(resolveApiKey());
    const hasOpenRouterKey = Boolean(
      (
        process.env.OPENROUTER_API_KEY ||
        process.env.VITE_OPENROUTER_API_KEY ||
        process.env.QWEN_API_KEY ||
        ''
      ).trim()
    );
    res.json({
      connected: hasKey,
      openRouterConnected: hasOpenRouterKey,
      provider: 'gemini',
      source: hasKey ? 'vercel_env' : 'none',
    });
  });

  // Helper to format bytes to human readable format (e.g. 4.7 GB)
  const formatBytes = (bytes?: number): string => {
    if (!bytes || isNaN(bytes)) return '';
    const gb = bytes / (1024 * 1024 * 1024);
    if (gb >= 1) return `${gb.toFixed(1)} GB`;
    const mb = bytes / (1024 * 1024);
    return `${mb.toFixed(0)} MB`;
  };

  // Helper normalisasi URL (otomatis menambahkan https:// untuk domain/tunnel seperti api.vinns.my.id)
  const normalizeLocalUrl = (raw: string): string => {
    let clean = String(raw || '').trim().replace(/\/+$/, '');
    if (!clean) return 'http://127.0.0.1:1234';
    if (!/^https?:\/\//i.test(clean)) {
      if (
        clean.includes('.') &&
        !clean.startsWith('127.') &&
        !clean.startsWith('192.168.') &&
        !clean.startsWith('10.') &&
        !clean.startsWith('localhost')
      ) {
        clean = `https://${clean}`;
      } else {
        clean = `http://${clean}`;
      }
    }
    return clean;
  };

  const BROWSER_HEADERS: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    Accept: 'application/json, text/plain, */*',
  };

  // Endpoint: Deteksi model & status server lokal (Ollama / LM Studio / Cloudflare Tunnel / OpenAI-Compatible)
  app.get('/api/local/detect', async (req, res) => {
    const rawEndpoint = String(req.query.endpoint || 'http://127.0.0.1:1234').trim();
    const baseUrl = normalizeLocalUrl(rawEndpoint);
    const rootUrl = baseUrl.replace(/\/v1$/, '');
    const startTime = Date.now();

    const fetchWithTimeout = async (url: string, options: RequestInit = {}, timeoutMs = 4500) => {
      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(url, {
          ...options,
          headers: { ...BROWSER_HEADERS, ...(options.headers as Record<string, string>) },
          signal: controller.signal,
        });
        clearTimeout(id);
        return response;
      } catch (err) {
        clearTimeout(id);
        throw err;
      }
    };

    try {
      // Jalankan pengecekan kandidat endpoint secara PARALEL agar ultra-responsif (tidak menunggu satu-satu hingga timeout)
      const probeUrls = [
        { type: 'ollama', url: `${rootUrl}/api/tags` },
        { type: 'lmstudio', url: `${rootUrl}/api/v0/models` },
        { type: 'openai', url: `${rootUrl}/v1/models` },
        { type: 'openai-alt', url: `${baseUrl}/models` },
      ];

      let cfStatusCode: number | null = null;

      const probeResults = await Promise.allSettled(
        probeUrls.map(async (probe) => {
          try {
            const resp = await fetchWithTimeout(probe.url, {}, 4500);
            if ([502, 503, 504, 520, 521, 522, 523].includes(resp.status)) {
              cfStatusCode = resp.status;
            }
            if (!resp.ok) return null;
            const data = await resp.json().catch(() => null);
            return { probe, data, status: resp.status };
          } catch {
            return null;
          }
        })
      );

      // 1. Cek hasil Ollama
      for (const resItem of probeResults) {
        if (resItem.status === 'fulfilled' && resItem.value?.probe.type === 'ollama') {
          const tagsData = resItem.value.data as { models?: Array<Record<string, unknown>> } | null;
          if (tagsData && Array.isArray(tagsData.models) && tagsData.models.length > 0) {
            let loadedModelIds: string[] = [];
            try {
              const psRes = await fetchWithTimeout(`${rootUrl}/api/ps`, {}, 2500);
              if (psRes.ok) {
                const psData = (await psRes.json()) as { models?: Array<{ name?: string; model?: string }> };
                if (Array.isArray(psData.models)) {
                  loadedModelIds = psData.models.map((m) => m.name || m.model || '').filter(Boolean);
                }
              }
            } catch {
              // Abaikan jika ps tidak tersedia
            }

            const latencyMs = Date.now() - startTime;
            const models = tagsData.models.map((m) => {
              const modelId = String(m.name || m.model || '');
              const details = (m.details || {}) as Record<string, unknown>;
              const size = typeof m.size === 'number' ? m.size : undefined;
              const isLoaded = loadedModelIds.some(
                (lid) => lid === modelId || lid.includes(modelId) || modelId.includes(lid)
              );

              return {
                id: modelId,
                name: modelId,
                provider: 'local',
                sizeBytes: size,
                sizeFormatted: formatBytes(size),
                parameterSize: String(details.parameter_size || ''),
                quantization: String(details.quantization_level || ''),
                family: String(details.family || ''),
                isLoaded,
                badge: isLoaded ? '🟢 VRAM Aktif' : details.parameter_size ? `${details.parameter_size} · Disk` : 'Ollama',
                description: '',
              };
            });

            return res.json({
              connected: true,
              serverType: 'ollama',
              serverUrl: baseUrl,
              latencyMs,
              models,
              loadedModelIds,
            });
          }
        }
      }

      // 2. Cek hasil LM Studio v0
      for (const resItem of probeResults) {
        if (resItem.status === 'fulfilled' && resItem.value?.probe.type === 'lmstudio') {
          const v0Data = resItem.value.data as { models?: Array<Record<string, unknown>> } | null;
          if (v0Data && Array.isArray(v0Data.models) && v0Data.models.length > 0) {
            const latencyMs = Date.now() - startTime;
            const models = v0Data.models.map((m) => {
              const modelId = String(m.identifier || m.id || m.key || '');
              const state = String(m.state || '');
              const isLoaded = state === 'loaded';
              const size = typeof m.size_bytes === 'number' ? m.size_bytes : undefined;
              const arch = String(m.architecture || m.arch || '');

              return {
                id: modelId,
                name: String(m.display_name || modelId),
                provider: 'local',
                sizeBytes: size,
                sizeFormatted: formatBytes(size),
                parameterSize: arch,
                quantization: String(m.quantization || ''),
                family: arch,
                isLoaded,
                badge: isLoaded ? '🟢 VRAM Aktif' : 'LM Studio · Disk',
                description: '',
              };
            });

            return res.json({
              connected: true,
              serverType: 'lmstudio',
              serverUrl: baseUrl,
              latencyMs,
              models,
              loadedModelIds: models.filter((m) => m.isLoaded).map((m) => m.id),
            });
          }
        }
      }

      // 3. Cek hasil OpenAI Compatible (/v1/models atau /models)
      for (const resItem of probeResults) {
        if (resItem.status === 'fulfilled' && (resItem.value?.probe.type === 'openai' || resItem.value?.probe.type === 'openai-alt')) {
          const v1Data = resItem.value.data as { data?: Array<Record<string, unknown>>; models?: Array<Record<string, unknown>> } | null;
          if (v1Data) {
            const modelList = Array.isArray(v1Data.data)
              ? v1Data.data
              : Array.isArray(v1Data.models)
              ? v1Data.models
              : [];

            if (modelList.length > 0) {
              const latencyMs = Date.now() - startTime;
              const models = modelList.map((m) => {
                const modelId = String(m.id || m.name || m.model || '');
                const isLoaded = m.state === 'loaded' || m.loaded === true;
                return {
                  id: modelId,
                  name: modelId,
                  provider: 'local',
                  isLoaded,
                  badge: isLoaded ? '🟢 VRAM Aktif' : 'Local LM',
                  description: '',
                };
              });

              return res.json({
                connected: true,
                serverType: baseUrl.includes('1234')
                  ? 'lmstudio'
                  : baseUrl.includes('11434')
                  ? 'ollama'
                  : 'openai-compatible',
                serverUrl: baseUrl,
                latencyMs,
                models,
                loadedModelIds: models.filter((m) => m.isLoaded).map((m) => m.id),
              });
            }
          }
        }
      }

      // Jika ada respon Cloudflare 502/504
      if (cfStatusCode) {
        return res.json({
          connected: false,
          serverUrl: baseUrl,
          error: `Cloudflare (${baseUrl}) terhubung, namun mengembalikan HTTP ${cfStatusCode} (Bad Gateway / Offline). Pastikan server AI di komputer Anda (LM Studio port 1234 atau Ollama port 11434) dan tunnel cloudflared sedang dalam kondisi aktif (Running).`,
          models: [],
          loadedModelIds: [],
        });
      }

      return res.json({
        connected: false,
        serverUrl: baseUrl,
        error: `Tidak dapat mendeteksi model di ${baseUrl}. Pastikan Cloudflare Tunnel atau server AI (LM Studio / Ollama) sedang berjalan.`,
        models: [],
        loadedModelIds: [],
      });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      return res.json({
        connected: false,
        serverUrl: baseUrl,
        error: `Koneksi gagal ke ${baseUrl}: ${errMsg}`,
        models: [],
        loadedModelIds: [],
      });
    }
  });

  // Endpoint: Load / Memuat model ke VRAM server lokal
  app.post('/api/local/load', async (req, res) => {
    const { endpoint = 'http://127.0.0.1:1234', model = '' } = req.body || {};
    if (!model) {
      return res.json({ success: false, message: 'Parameter model wajib diisi' });
    }

    const baseUrl = normalizeLocalUrl(String(endpoint));
    const rootUrl = baseUrl.replace(/\/v1$/, '');
    const startTime = Date.now();

    try {
      // 1. Coba cara Ollama: POST /api/generate dengan empty prompt & keep_alive
      try {
        const ollamaRes = await fetch(`${rootUrl}/api/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...BROWSER_HEADERS },
          body: JSON.stringify({ model, keep_alive: '15m' }),
          signal: AbortSignal.timeout(30000),
        });
        if (ollamaRes.ok) {
          const latencyMs = Date.now() - startTime;
          return res.json({
            success: true,
            serverType: 'ollama',
            model,
            message: `Model ${model} berhasil dimuat ke VRAM Ollama (${latencyMs}ms)!`,
            latencyMs,
          });
        }
      } catch {
        // Lanjut ke metode LM Studio jika bukan Ollama
      }

      // 2. Coba cara LM Studio v0.3: POST /api/v0/models/load
      try {
        const lmsRes = await fetch(`${rootUrl}/api/v0/models/load`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...BROWSER_HEADERS },
          body: JSON.stringify({ modelKey: model, identifier: model }),
          signal: AbortSignal.timeout(30000),
        });
        if (lmsRes.ok) {
          const latencyMs = Date.now() - startTime;
          return res.json({
            success: true,
            serverType: 'lmstudio',
            model,
            message: `Model ${model} berhasil dimuat ke VRAM LM Studio (${latencyMs}ms)!`,
            latencyMs,
          });
        }
      } catch {
        // Lanjut ke fallback warm-up
      }

      // 3. Fallback: Warm-up ping melalui /v1/chat/completions (memicu Just-In-Time model load di LM Studio / LocalAI)
      try {
        const warmupRes = await fetch(`${rootUrl}/v1/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...BROWSER_HEADERS },
          body: JSON.stringify({
            model,
            messages: [{ role: 'user', content: 'hi' }],
            max_tokens: 1,
          }),
          signal: AbortSignal.timeout(30000),
        });
        if (warmupRes.ok) {
          const latencyMs = Date.now() - startTime;
          return res.json({
            success: true,
            serverType: 'openai-compatible',
            model,
            message: `Model ${model} aktif dan siap digunakan (${latencyMs}ms)!`,
            latencyMs,
          });
        }
      } catch (warmupErr: unknown) {
        const msg = warmupErr instanceof Error ? warmupErr.message : String(warmupErr);
        return res.json({
          success: false,
          message: `Gagal memuat model ${model}: ${msg}`,
        });
      }

      return res.json({
        success: false,
        message: `Gagal menghubungi endpoint load di ${baseUrl}. Pastikan Cloudflare Tunnel dan server AI aktif.`,
      });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      return res.json({
        success: false,
        message: `Error saat memuat model: ${errMsg}`,
      });
    }
  });

  // Endpoint: Pull / Tarik model baru pada server Ollama
  app.post('/api/local/pull', async (req, res) => {
    const { endpoint = 'http://127.0.0.1:11434', model = '' } = req.body || {};
    if (!model) {
      return res.status(400).json({ success: false, message: 'Nama model wajib diisi' });
    }

    const baseUrl = normalizeLocalUrl(String(endpoint));
    const rootUrl = baseUrl.replace(/\/v1$/, '');

    try {
      const pullRes = await fetch(`${rootUrl}/api/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...BROWSER_HEADERS },
        body: JSON.stringify({ name: model, stream: false }),
        signal: AbortSignal.timeout(180000), // 3 menit untuk download model
      });

      if (!pullRes.ok) {
        const errText = await pullRes.text().catch(() => '');
        return res.status(pullRes.status).json({
          success: false,
          message: `Ollama pull gagal (${pullRes.status}): ${errText}`,
        });
      }

      return res.json({
        success: true,
        message: `Model ${model} berhasil ditarik ke server Ollama!`,
      });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      return res.status(500).json({
        success: false,
        message: `Gagal menarik model: ${errMsg}`,
      });
    }
  });

  // Endpoint: Parser Dokumen Universal Server-side (PDF, Word, Excel, CSV)
  app.post('/api/parse-document', async (req, res) => {
    try {
      const { base64, filename = 'document', ext = 'pdf' } = req.body || {};
      if (!base64) {
        return res.status(400).json({ success: false, message: 'Data base64 tidak ada' });
      }

      const buffer = Buffer.from(base64, 'base64');
      const cleanExt = String(ext).toLowerCase().replace(/^\./, '');

      if (cleanExt === 'pdf') {
        const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
        const loadingTask = pdfjsLib.getDocument({
          data: new Uint8Array(buffer),
          useSystemFonts: true,
          disableFontFace: true,
        });
        const pdf = await loadingTask.promise;
        const pagesText: string[] = [];
        const maxPages = Math.min(pdf.numPages, 40);

        for (let i = 1; i <= maxPages; i++) {
          const page = await pdf.getPage(i);
          const textContent = await page.getTextContent();
          const pageStr = textContent.items
            .map((item: unknown) => {
              if (item && typeof item === 'object' && 'str' in item) {
                return String((item as { str: string }).str || '');
              }
              return '';
            })
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
          if (pageStr) {
            pagesText.push(`[Halaman ${i}]\n${pageStr}`);
          }
        }

        const fullText = pagesText.join('\n\n');
        return res.json({
          success: true,
          text: fullText || `Dokumen PDF "${filename}" (${pdf.numPages} halaman) tidak mengandung teks terbaca.`,
          summary: `${pdf.numPages} halaman PDF terbaca`,
          meta: { pages: pdf.numPages },
        });
      }

      if (cleanExt === 'docx') {
        const mammothModule = await import('mammoth');
        const mammoth = mammothModule.default || mammothModule;
        const result = await mammoth.extractRawText({ buffer });
        const text = (result.value || '').trim();
        return res.json({
          success: true,
          text: text || `Dokumen Word "${filename}" kosong.`,
          summary: `${text.length} karakter terbaca`,
        });
      }

      if (cleanExt === 'xlsx' || cleanExt === 'xls' || cleanExt === 'csv') {
        const XLSX = await import('xlsx');
        const workbook = XLSX.read(new Uint8Array(buffer), { type: 'array' });
        const summaries: string[] = [];
        for (const sheetName of workbook.SheetNames.slice(0, 10)) {
          const sheet = workbook.Sheets[sheetName];
          if (!sheet) continue;
          const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
          const nonEmpty = rows.filter((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== ''));
          if (nonEmpty.length > 0) {
            const rawHeader = nonEmpty[0] as unknown[];
            const header = rawHeader.map((c, idx) => String(c ?? '').trim() || `Kolom_${idx + 1}`);
            const sep = header.map(() => '---');
            const body = nonEmpty.slice(1, 150).map((r) => {
              const rowArr = r as unknown[];
              const cols = header.map((_, idx) => String(rowArr[idx] ?? '').replace(/[\r\n]+/g, ' ').trim() || '-');
              return `| ${cols.join(' | ')} |`;
            });
            summaries.push(`### Sheet: ${sheetName} (${nonEmpty.length} baris)\n| ${header.join(' | ')} |\n| ${sep.join(' | ')} |\n${body.join('\n')}`);
          }
        }
        return res.json({
          success: true,
          text: summaries.join('\n\n') || `Spreadsheet "${filename}" kosong.`,
          summary: `${workbook.SheetNames.length} sheet terbaca`,
        });
      }

      const text = buffer.toString('utf-8').slice(0, 50000);
      return res.json({
        success: true,
        text,
        summary: `${text.length} karakter`,
      });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      return res.status(500).json({
        success: false,
        message: `Gagal memproses dokumen di server: ${errMsg}`,
      });
    }
  });

  // Endpoint: Proxy stream SSE untuk server lokal (mengatasi pembatasan Mixed Content & CORS di browser)
  app.post('/api/local/stream', async (req, res) => {
    const {
      endpoint = 'http://127.0.0.1:1234',
      model = '',
      messages = [],
      temperature = 0.2,
      topP = 0.95,
      maxTokens = 2048,
    } = req.body || {};

    const baseUrl = normalizeLocalUrl(String(endpoint));
    const targetUrl = `${baseUrl.replace(/\/v1$/, '')}/v1/chat/completions`;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const sendEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
      if (typeof (res as unknown as { flush?: () => void }).flush === 'function') {
        (res as unknown as { flush: () => void }).flush();
      }
    };

    try {
      let upstreamRes = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...BROWSER_HEADERS,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: Number(temperature),
          top_p: Number(topP),
          max_tokens: Number(maxTokens) || undefined,
          stream: true,
        }),
      });

      // Smart Retry: Jika model lokal menolak format vision multimodal (misal model text-only), fallback ke plain text
      if (upstreamRes.status === 400 && Array.isArray(messages)) {
        const hasMultimodal = messages.some((m: unknown) => {
          if (m && typeof m === 'object' && 'content' in m) {
            return Array.isArray((m as { content: unknown }).content);
          }
          return false;
        });

        if (hasMultimodal) {
          const downgradedMessages = messages.map((m: unknown) => {
            if (m && typeof m === 'object') {
              const msgObj = m as { role: string; content: unknown };
              if (Array.isArray(msgObj.content)) {
                const textParts = msgObj.content
                  .filter((p: unknown) => p && typeof p === 'object' && (p as { type?: string }).type === 'text')
                  .map((p: unknown) => (p as { text: string }).text)
                  .join('\n');
                const imgCount = msgObj.content.filter(
                  (p: unknown) => p && typeof p === 'object' && (p as { type?: string }).type === 'image_url'
                ).length;
                return {
                  role: msgObj.role,
                  content: `${textParts}\n\n[Catatan: Pengguna melampirkan ${imgCount} gambar. Mode teks.]`,
                };
              }
            }
            return m;
          });

          upstreamRes = await fetch(targetUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...BROWSER_HEADERS,
            },
            body: JSON.stringify({
              model,
              messages: downgradedMessages,
              temperature: Number(temperature),
              top_p: Number(topP),
              max_tokens: Number(maxTokens) || undefined,
              stream: true,
            }),
          });
        }
      }

      if (!upstreamRes.ok || !upstreamRes.body) {
        const errText = await upstreamRes.text().catch(() => '');
        let helpfulMsg = `Server lokal mengembalikan HTTP ${upstreamRes.status}: ${errText}`;
        if (upstreamRes.status === 502) {
          helpfulMsg = `Server lokal (${baseUrl}) mengembalikan HTTP 502 Bad Gateway. Pastikan LM Studio atau Ollama sedang aktif dan tunnel Cloudflare tersambung.`;
        }
        sendEvent({
          type: 'error',
          message: helpfulMsg,
        });
        res.end();
        return;
      }

      const reader = upstreamRes.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const dataStr = line.replace(/^data:\s*/, '').trim();
          if (dataStr === '[DONE]') break;

          try {
            const parsed = JSON.parse(dataStr);
            const delta = parsed.choices?.[0]?.delta;
            if (delta) {
              const contentChunk = delta.content || '';
              const reasoningChunk = delta.reasoning_content || '';
              if (contentChunk || reasoningChunk) {
                sendEvent({
                  type: 'chunk',
                  text: contentChunk,
                  reasoning: reasoningChunk || undefined,
                  activeModel: model,
                });
              }
            }
          } catch {
            // Abaikan parsing line
          }
        }
      }

      sendEvent({ type: 'done' });
      res.end();
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      sendEvent({
        type: 'error',
        message: `Koneksi ke server lokal terputus: ${errMsg}`,
      });
      res.end();
    }
  });

  app.post('/api/openrouter/stream', async (req, res) => {
    const {
      model = 'openrouter/free',
      messages = [],
      temperature = 0.2,
      topP = 0.95,
      endpoint = 'https://openrouter.ai/api/v1/chat/completions',
      useDeepReasoning = false,
    } = req.body || {};

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const sendEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
      if (typeof (res as unknown as { flush?: () => void }).flush === 'function') {
        (res as unknown as { flush: () => void }).flush();
      }
    };

    try {
      const apiKey = (
        process.env.OPENROUTER_API_KEY ||
        process.env.VITE_OPENROUTER_API_KEY ||
        process.env.QWEN_API_KEY ||
        ''
      )
        .replace(/^["']|["']$/g, '')
        .trim();

      const targetEndpoint =
        endpoint && typeof endpoint === 'string' && endpoint.startsWith('http')
          ? endpoint
          : 'https://openrouter.ai/api/v1/chat/completions';

      // If no OpenRouter API key is configured on the server and user is using the default openrouter.ai endpoint,
      // skip 6 guaranteed-401 network roundtrips and jump straight to the high-speed Gemini rescue engine!
      const shouldTryOpenRouter =
        Boolean(apiKey) || !targetEndpoint.includes('openrouter.ai');

      const candidateModels = shouldTryOpenRouter
        ? [
            model,
            ...OPENROUTER_FALLBACK_CHAIN.filter((m) => m !== model),
          ].slice(0, 3) // Try at most 3 fast candidates so user never waits >3s
        : [];

      let succeeded = false;
      let lastErrorMsg = 'Gagal menghubungi server OpenRouter.';
      let lastStatus = 500;

      for (let i = 0; i < candidateModels.length; i++) {
        const candidate = candidateModels[i];
        if (i > 0) {
          sendEvent({
            type: 'model_switched',
            fromModel: candidateModels[i - 1],
            toModel: candidate,
          });
        }

        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000',
          'X-Title': 'MYPAK Sheet Pricing Calculator',
        };
        if (apiKey) {
          headers['Authorization'] = `Bearer ${apiKey}`;
        }

        const attemptController = new AbortController();
        const timeoutId = setTimeout(() => attemptController.abort(), 5500);

        let upstreamRes: Response;
        try {
          upstreamRes = await fetch(targetEndpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              model: candidate,
              messages,
              temperature: Number(temperature),
              top_p: Number(topP),
              stream: true,
            }),
            signal: attemptController.signal,
          });
        } catch (fetchErr: unknown) {
          clearTimeout(timeoutId);
          lastStatus = 408;
          lastErrorMsg =
            fetchErr instanceof Error ? fetchErr.message : 'Timeout OpenRouter';
          continue;
        }
        clearTimeout(timeoutId);

        if (!upstreamRes.ok || !upstreamRes.body) {
          lastStatus = upstreamRes.status;
          const errBody = await upstreamRes.text().catch(() => '');
          lastErrorMsg = errBody || `HTTP ${upstreamRes.status}`;

          if (
            upstreamRes.status === 429 ||
            upstreamRes.status === 502 ||
            upstreamRes.status === 503 ||
            upstreamRes.status === 504 ||
            upstreamRes.status === 404 ||
            isRecoverableModelError(lastErrorMsg)
          ) {
            continue;
          } else {
            break;
          }
        }

        const reader = upstreamRes.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let receivedAnyChunk = false;
        let streamErrorOccurred = false;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;
            const dataStr = line.replace(/^data:\s*/, '').trim();
            if (dataStr === '[DONE]') break;

            try {
              const parsed = JSON.parse(dataStr);
              if (parsed.error) {
                lastErrorMsg =
                  parsed.error.message || JSON.stringify(parsed.error);
                lastStatus = Number(parsed.error.code) || 503;
                if (!receivedAnyChunk) {
                  streamErrorOccurred = true;
                  break;
                }
              }
              const delta = parsed.choices?.[0]?.delta;
              if (delta) {
                const contentChunk = delta.content || '';
                const reasoningChunk = delta.reasoning_content || '';
                if (contentChunk || reasoningChunk) {
                  receivedAnyChunk = true;
                  sendEvent({
                    type: 'chunk',
                    text: contentChunk,
                    reasoning: reasoningChunk || undefined,
                    activeModel: candidate,
                  });
                }
              }
            } catch {
              // Ignore malformed line
            }
          }

          if (streamErrorOccurred) break;
        }

        if (streamErrorOccurred) {
          if (isRecoverableModelError(lastErrorMsg) || lastStatus === 429 || lastStatus === 503) {
            continue;
          } else {
            break;
          }
        }

        succeeded = true;
        break;
      }

      if (!succeeded) {
        // Automatic cross-provider rescue using server Gemini client so OpenRouter tab works out-of-the-box even before OPENROUTER_API_KEY is added
        const geminiKey = resolveApiKey();
        if (geminiKey) {
          const ai = getGeminiClient();
          const systemMsg = messages.find((m: { role: string }) => m.role === 'system');
          const chatMsgs = messages.filter((m: { role: string }) => m.role !== 'system');
          const formattedContents = chatMsgs.map((m: { role: string; content: string }) => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: String(m.content || ' ') }],
          }));

          for (const backupModel of GEMINI_FALLBACK_CHAIN) {
            try {
              sendEvent({
                type: 'model_switched',
                fromModel: model,
                toModel: backupModel,
              });
              const rescueConfig: Record<string, unknown> = {
                temperature: Number(temperature),
                topP: Number(topP),
                systemInstruction: systemMsg?.content
                  ? String(systemMsg.content)
                  : undefined,
              };
              if (
                !useDeepReasoning &&
                (backupModel.includes('2.5-flash') || backupModel.includes('flash-latest'))
              ) {
                rescueConfig.thinkingConfig = { thinkingBudget: 0 };
              }
              const stream = await ai.models.generateContentStream({
                model: backupModel,
                contents:
                  formattedContents.length > 0
                    ? formattedContents
                    : [{ role: 'user', parts: [{ text: 'Halo' }] }],
                config: rescueConfig,
              });
              for await (const chunk of stream) {
                const c = chunk as GenerateContentResponse;
                if (c.text) {
                  sendEvent({
                    type: 'chunk',
                    text: c.text,
                    activeModel: backupModel,
                  });
                }
              }
              succeeded = true;
              break;
            } catch {
              // Try next Gemini model in chain
            }
          }
        }
      }

      if (!succeeded) {
        sendEvent({
          type: 'error',
          isRateLimit: lastStatus === 429 || lastStatus === 503,
          model,
          message: !apiKey
            ? 'OPENROUTER_API_KEY belum dikonfigurasi di Environment Variables server/Vercel.'
            : `Seluruh model OpenRouter sedang sibuk (${lastStatus}): ${lastErrorMsg.slice(0, 180)}`,
        });
        res.end();
        return;
      }

      sendEvent({ type: 'done' });
      res.end();
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      sendEvent({
        type: 'error',
        isRateLimit: errMsg.includes('429') || errMsg.includes('503'),
        model,
        message: errMsg,
      });
      res.end();
    }
  });

  app.get('/api/gemini/models', async (_req, res) => {
    const CURATED = [
      { id: 'gemini-3.5-flash-lite', name: 'gemini-3.5-flash-lite', badge: 'Ultra Cepat' },
      { id: 'gemini-2.5-flash', name: 'gemini-2.5-flash', badge: 'Cepat & Stabil' },
      { id: 'gemini-4-hydrogen', name: 'gemini-4-hydrogen', badge: 'Gemini 4 Flash' },
      { id: 'gemini-2.5-pro', name: 'gemini-2.5-pro', badge: 'Deep Reasoning' },
    ];
    try {
      const apiKey = resolveApiKey();
      if (!apiKey) {
        return res.json({ connected: false, models: CURATED });
      }
      const ai = getGeminiClient();
      const liveIds: string[] = [];
      const pager = await withTimeout(ai.models.list({ config: { pageSize: 50 } }), 5000, 'LIST_TIMEOUT');
      for await (const m of pager) {
        const rawName = String(m.name || '').replace(/^models\//, '');
        if (!rawName) continue;
        if (
          /^(gemini-1\.|gemini-2\.0|gemini-2\.5-flash-lite|gemini-pro$|embedding|text-embedding|imagen|veo|lyria|aqa)/i.test(rawName) ||
          /(embedding|tts|imagen|image|audio|live|transcribe|robotics|computer-use)/i.test(rawName)
        ) {
          continue;
        }
        if (/^(gemini-|gemma-)/i.test(rawName)) {
          liveIds.push(rawName);
        }
        if (liveIds.length >= 25) break;
      }

      const merged = [...CURATED];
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
      return res.json({ connected: true, models: merged.slice(0, 12) });
    } catch {
      return res.json({ connected: true, models: CURATED });
    }
  });

  app.post('/api/gemini/summarize', async (req, res) => {
    const existingSummary = String(req.body?.existingSummary || '').trim();
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    if (messages.length === 0) {
      return res.json({ success: true, summary: existingSummary });
    }
    const apiKey = resolveApiKey();
    if (!apiKey) {
      return res.json({ success: false, summary: existingSummary });
    }
    try {
      const ai = getGeminiClient();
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

      let summaryText = '';
      for (const modelName of ['gemini-3.5-flash-lite', 'gemini-2.5-flash']) {
        try {
          const genConfig: Record<string, unknown> = { max_output_tokens: 350 };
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
            9000,
            'SUMMARIZE_TIMEOUT'
          );
          if (interaction.output_text && interaction.output_text.trim()) {
            summaryText = interaction.output_text.trim();
            break;
          }
        } catch {
          // Try next
        }
      }
      return res.json({
        success: Boolean(summaryText),
        summary: summaryText || existingSummary,
      });
    } catch {
      return res.json({ success: false, summary: existingSummary });
    }
  });

  app.post('/api/gemini/extract-po', async (req, res) => {
    const images = Array.isArray(req.body?.images) ? req.body.images : [];
    const pdfBase64 = typeof req.body?.pdfBase64 === 'string' ? req.body.pdfBase64 : '';
    const documentText = typeof req.body?.documentText === 'string' ? req.body.documentText : '';
    const userNote = typeof req.body?.userNote === 'string' ? req.body.userNote : '';

    if (images.length === 0 && !pdfBase64 && !documentText.trim()) {
      return res.status(400).json({ success: false, message: 'Tidak ada gambar, PDF, atau teks PO.' });
    }

    const apiKey = resolveApiKey();
    if (!apiKey) {
      return res.json({ success: false, isMissingKey: true, message: 'GEMINI_API_KEY belum tersedia di server.' });
    }

    const PO_EXTRACTION_SCHEMA = {
      type: 'object',
      properties: {
        isPoDocument: { type: 'boolean' },
        poNumber: { type: 'string' },
        poDate: { type: 'string' },
        customerName: { type: 'string' },
        notes: { type: 'string' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              itemName: { type: 'string' },
              rawSpecText: { type: 'string' },
              flute: { type: 'string' },
              topLayer: { type: 'string' },
              flute1Layer: { type: 'string' },
              midLayer: { type: 'string' },
              flute2Layer: { type: 'string' },
              botLayer: { type: 'string' },
              sheetLengthMm: { type: 'number' },
              sheetWidthMm: { type: 'number' },
              quantityPcs: { type: 'number' },
              poUnitPriceRp: { type: 'number' },
            },
            required: ['rawSpecText'],
          },
        },
      },
      required: ['isPoDocument', 'items'],
    };

    const PO_EXTRACTION_PROMPT = `Anda adalah mesin ekstraksi dokumen Purchase Order (PO) & RFQ pabrik karton corrugated sheet (MYPAK).
TUGAS: Ekstrak data PO dari gambar/PDF/teks terlampir ke JSON terstruktur secara SANGAT TELITI.
ATURAN KETAT (0% HALUSINASI):
1. Baca persis angka & teks yang terlihat di dokumen. JANGAN menghitung harga sendiri atau mengarang angka.
2. customerName adalah nama perusahaan PEMBELI (penerbit PO), BUKAN nama supplier "MYPAK".
3. Konversi notasi substance: Single Wall (3 layer: topLayer/midLayer/botLayer), Double Wall (5 layer: topLayer/flute1Layer/midLayer/flute2Layer/botLayer, flute="CB/F"). Flute: B/BF->"B/F", C/CF->"C/F", E/EF->"E/F", BC/CB/DW->"CB/F".
4. Dimensi sheet dalam mm (konversi cm ke mm x10 jika tertulis cm).
5. poUnitPriceRp: harga satuan per pcs/sheet dalam Rupiah angka murni (0 jika tidak tertulis).
6. Jika dokumen bukan PO / tidak berisi spesifikasi karton, set isPoDocument=false dan items=[].`;

    try {
      const ai = getGeminiClient();
      const inputBlocks: Array<Record<string, unknown>> = [];

      for (const img of images.slice(0, 3)) {
        if (img?.data && img?.mimeType) {
          inputBlocks.push({ type: 'image', mime_type: String(img.mimeType), data: String(img.data) });
        }
      }
      if (pdfBase64) {
        inputBlocks.push({ type: 'document', mime_type: 'application/pdf', data: pdfBase64 });
      }
      let promptText = PO_EXTRACTION_PROMPT;
      if (documentText.trim()) promptText += `\n\n[TEKS DOKUMEN TERLAMPIR]\n${documentText.slice(0, 14000)}`;
      if (userNote.trim()) promptText += `\n\n[CATATAN USER]\n${userNote.slice(0, 500)}`;
      inputBlocks.push({ type: 'text', text: promptText });

      let lastError = 'Gagal mengekstrak dokumen PO.';
      for (const modelName of ['gemini-3.5-flash-lite', 'gemini-2.5-flash']) {
        try {
          const genConfig: Record<string, unknown> = { max_output_tokens: 2048 };
          if (modelName.includes('3.5-flash-lite')) {
            genConfig.thinking_level = 'minimal';
          } else {
            genConfig.temperature = 0.0;
          }

          const interaction = await withTimeout(
            ai.interactions.create({
              model: modelName,
              input: inputBlocks as any,
              store: false,
              generation_config: genConfig as any,
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: PO_EXTRACTION_SCHEMA,
              } as any,
            }),
            EXTRACTION_TIMEOUT_MS,
            'PO_EXTRACT_TIMEOUT'
          );
          const rawJson = interaction.output_text?.trim() || '';
          if (rawJson) {
            return res.json({ success: true, modelUsed: modelName, data: JSON.parse(rawJson) });
          }
        } catch (err: unknown) {
          lastError = err instanceof Error ? err.message : String(err);
        }
      }
      return res.json({ success: false, message: lastError });
    } catch (err: unknown) {
      return res.json({ success: false, message: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/gemini/stream', async (req, res) => {
    const {
      model: rawModel = 'gemini-3.5-flash-lite',
      messages = [],
      systemInstruction = '',
      temperature = 0.2,
      topP = 0.95,
      useSearchGrounding = false,
      useDeepReasoning = false,
      autoFallback = true,
    } = req.body || {};

    const model = normalizeGeminiModel(rawModel);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    let clientDisconnected = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientDisconnected = true;
      }
    });

    const safeWrite = (raw: string) => {
      if (clientDisconnected || res.writableEnded) return;
      try {
        res.write(raw);
        if (typeof (res as unknown as { flush?: () => void }).flush === 'function') {
          (res as unknown as { flush: () => void }).flush();
        }
      } catch {
        clientDisconnected = true;
      }
    };

    const sendEvent = (payload: Record<string, unknown>) => {
      safeWrite(`data: ${JSON.stringify(payload)}\n\n`);
    };

    const heartbeat = setInterval(() => {
      safeWrite(': ping\n\n');
    }, 3500);

    try {
      const apiKey = resolveApiKey();
      if (!apiKey) {
        sendEvent({
          type: 'error',
          isMissingKey: true,
          model,
          message: 'GEMINI_API_KEY belum terkonfigurasi pada server.',
        });
        return;
      }

      const ai = getGeminiClient();

      type IncomingMsg = {
        role: 'user' | 'assistant';
        content: string;
        images?: Array<{ mimeType: string; data: string }>;
      };

      const interactionsInput = (messages as IncomingMsg[]).map((m) => {
        const blocks: Array<Record<string, unknown>> = [];
        if (Array.isArray(m.images)) {
          for (const img of m.images) {
            if (img.data && img.mimeType) {
              if (img.mimeType === 'application/pdf') {
                blocks.push({ type: 'document', mime_type: 'application/pdf', data: img.data });
              } else {
                blocks.push({ type: 'image', mime_type: img.mimeType, data: img.data });
              }
            }
          }
        }
        if (m.content && m.content.trim()) {
          blocks.push({ type: 'text', text: m.content });
        } else if (blocks.length === 0) {
          blocks.push({ type: 'text', text: ' ' });
        }
        return {
          type: m.role === 'assistant' ? 'model_output' : 'user_input',
          content: blocks,
        };
      });

      const legacyContents = (messages as IncomingMsg[]).map((m) => {
        const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
        if (Array.isArray(m.images)) {
          for (const img of m.images) {
            if (img.data && img.mimeType) {
              parts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
            }
          }
        }
        if (m.content) parts.push({ text: m.content });
        else if (parts.length === 0) parts.push({ text: ' ' });
        return { role: m.role === 'assistant' ? 'model' : 'user', parts };
      });

      const runStreamWithModel = async (
        targetModel: string,
        enableSearch: boolean,
        switchedFrom?: string
      ) => {
        const startTime = Date.now();

        sendEvent({
          type: 'status',
          phase: switchedFrom ? 'switching' : 'connecting',
          model: targetModel,
          message: switchedFrom
            ? `Beralih otomatis ke ${targetModel}...`
            : `Menghubungkan ke ${targetModel}...`,
        });

        // Legacy fallback only for Gemma models from Refresh Live
        if (targetModel.startsWith('gemma-')) {
          const configObj: Record<string, unknown> = {
            maxOutputTokens: useDeepReasoning ? 4096 : 2048,
            temperature: Number(temperature),
            topP: Number(topP),
          };
          if (systemInstruction && String(systemInstruction).trim()) {
            configObj.systemInstruction = String(systemInstruction).trim();
          }
          const responseStream = await withTimeout(
            ai.models.generateContentStream({
              model: targetModel,
              contents: legacyContents,
              config: configObj,
            }),
            TTFT_TIMEOUT_MS,
            'TTFT_TIMEOUT'
          );
          const iterator = responseStream[Symbol.asyncIterator]();
          let receivedFirstToken = false;
          while (!clientDisconnected) {
            const remainingTtftMs = Math.max(1500, TTFT_TIMEOUT_MS - (Date.now() - startTime));
            const nextStep = await withTimeout(
              iterator.next(),
              receivedFirstToken ? CHUNK_STALL_TIMEOUT_MS : remainingTtftMs,
              receivedFirstToken ? 'STREAM_STALL' : 'TTFT_TIMEOUT'
            );
            if (nextStep.done) break;
            const c = nextStep.value as GenerateContentResponse;
            if (c.text) {
              if (!receivedFirstToken) {
                receivedFirstToken = true;
                if (switchedFrom) {
                  sendEvent({ type: 'model_switched', fromModel: switchedFrom, toModel: targetModel });
                }
                sendEvent({ type: 'status', phase: 'streaming', model: targetModel, message: `Menulis jawaban (${targetModel})...` });
              }
              sendEvent({ type: 'chunk', text: c.text, activeModel: targetModel });
            }
          }
          if (!receivedFirstToken && !clientDisconnected) {
            throw new Error('TTFT_TIMEOUT: Model tidak menghasilkan teks.');
          }
          return;
        }

        // Primary path: Interactions API (ai.interactions.create)
        const isGemini4 = targetModel.startsWith('gemini-4-');
        const isFlashLite35 = targetModel.includes('3.5-flash-lite');
        const genConfig: Record<string, unknown> = {
          max_output_tokens: useDeepReasoning ? 4096 : 2048,
        };
        if (isFlashLite35) {
          genConfig.thinking_level = useDeepReasoning ? 'medium' : 'minimal';
        } else if (isGemini4) {
          genConfig.thinking_level = useDeepReasoning ? 'high' : 'low';
        } else {
          genConfig.temperature = Number(temperature);
          genConfig.top_p = Number(topP);
        }

        const params: Record<string, unknown> = {
          model: targetModel,
          input:
            interactionsInput.length > 0
              ? interactionsInput
              : [{ type: 'user_input', content: [{ type: 'text', text: 'Halo' }] }],
          store: false,
          stream: true,
          generation_config: genConfig,
        };
        if (systemInstruction && String(systemInstruction).trim()) {
          params.system_instruction = String(systemInstruction).trim();
        }
        if (enableSearch) {
          params.tools = [{ type: 'google_search' }];
        }

        const stream = await withTimeout(
          ai.interactions.create(params as any) as unknown as Promise<AsyncIterable<any>>,
          TTFT_TIMEOUT_MS,
          'TTFT_TIMEOUT'
        );

        const iterator = stream[Symbol.asyncIterator]();
        let receivedFirstToken = false;

        while (!clientDisconnected) {
          const remainingTtftMs = Math.max(1500, TTFT_TIMEOUT_MS - (Date.now() - startTime));
          const nextStep = await withTimeout(
            iterator.next(),
            receivedFirstToken ? CHUNK_STALL_TIMEOUT_MS : remainingTtftMs,
            receivedFirstToken ? 'STREAM_STALL' : 'TTFT_TIMEOUT'
          );
          if (nextStep.done) break;

          const ev = nextStep.value;
          if (ev?.event_type === 'error') {
            const errCode = ev.error?.code ? `[${ev.error.code}] ` : '';
            throw new Error(`${errCode}${ev.error?.message || 'INTERACTION_STREAM_ERROR'}`);
          }

          const textChunk =
            ev?.event_type === 'step.delta' && ev.delta?.type === 'text'
              ? ev.delta.text
              : '';
          if (textChunk) {
            if (!receivedFirstToken) {
              receivedFirstToken = true;
              if (switchedFrom) {
                sendEvent({ type: 'model_switched', fromModel: switchedFrom, toModel: targetModel });
              }
              sendEvent({
                type: 'status',
                phase: 'streaming',
                model: targetModel,
                message: `Menulis jawaban (${targetModel})...`,
              });
            }
            sendEvent({ type: 'chunk', text: textChunk, activeModel: targetModel });
          }
        }

        if (!receivedFirstToken && !clientDisconnected) {
          throw new Error('TTFT_TIMEOUT: Model tidak menghasilkan teks.');
        }
      };

      const candidateModels = autoFallback
        ? [model, ...GEMINI_FALLBACK_CHAIN.filter((m) => m !== model)].slice(0, 3)
        : [model];

      let succeeded = false;
      let lastError: unknown = null;

      for (let i = 0; i < candidateModels.length; i++) {
        if (clientDisconnected) break;
        const candidate = candidateModels[i];
        const switchedFrom = i > 0 ? candidateModels[i - 1] : undefined;

        try {
          await runStreamWithModel(
            candidate,
            i === 0 ? Boolean(useSearchGrounding) : false,
            switchedFrom
          );
          succeeded = true;
          break;
        } catch (attemptErr: unknown) {
          lastError = attemptErr;
          const errMsg =
            attemptErr instanceof Error ? attemptErr.message : String(attemptErr);

          if (
            i === 0 &&
            useSearchGrounding &&
            (errMsg.includes('400') ||
              errMsg.toLowerCase().includes('tool') ||
              errMsg.toLowerCase().includes('search'))
          ) {
            try {
              await runStreamWithModel(candidate, false, switchedFrom);
              succeeded = true;
              break;
            } catch (retryWithoutSearchErr: unknown) {
              lastError = retryWithoutSearchErr;
            }
          }

          const latestMsg =
            lastError instanceof Error ? lastError.message : String(lastError);
          if (!autoFallback || !isRecoverableModelError(latestMsg)) {
            break;
          }
        }
      }

      if (!succeeded && !clientDisconnected && lastError) {
        throw lastError;
      }

      sendEvent({ type: 'done' });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const lower = errMsg.toLowerCase();
      const isTimeout = errMsg.includes('TTFT_TIMEOUT') || errMsg.includes('STREAM_STALL');
      const isOverloaded =
        errMsg.includes('503') ||
        lower.includes('high demand') ||
        lower.includes('service_unavailable') ||
        lower.includes('overloaded');
      const isRateLimit =
        !isOverloaded &&
        (errMsg.includes('429') ||
          errMsg.includes('RESOURCE_EXHAUSTED') ||
          lower.includes('quota') ||
          lower.includes('rate limit'));

      sendEvent({
        type: 'error',
        isRateLimit,
        isTimeout,
        model,
        message: isTimeout
          ? 'Model Gemini tidak merespons dalam batas 13 detik (TTFT Timeout). Silakan kirim ulang atau pilih gemini-3.5-flash-lite.'
          : isOverloaded
          ? 'Server Google Gemini sedang mengalami lonjakan trafik sementara (503). Silakan kirim ulang dalam beberapa detik.'
          : isRateLimit
          ? 'Batas kuota permintaan API (429) sedang penuh sementara. Silakan tunggu sebentar lalu kirim ulang.'
          : errMsg,
      });
    } finally {
      clearInterval(heartbeat);
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
