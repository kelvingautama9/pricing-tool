import { buildUniversalSystemInstruction, estimateTokens, QueryIntent } from './contextSniffer';
import type { PoValidationReport } from './poAnalyzer';

export type AIProviderType = 'gemini' | 'qwen' | 'local';

export const MAX_RECENT_MESSAGES = 10;

const OPENROUTER_FALLBACK_CHAIN = [
  'openrouter/free',
  'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3-super-120b-a12b:free',
  'google/gemma-4-26b-a4b-it:free',
  'nvidia/nemotron-3.5-lightning:free',
];

function isRecoverableGeminiError(errMsg: string): boolean {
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
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('not found') ||
    lower.includes('not supported')
  );
}

export interface AIModelOption {
  id: string;
  name: string;
  provider: AIProviderType;
  badge: string;
  description: string;
  isLoaded?: boolean;
  sizeFormatted?: string;
  parameterSize?: string;
  quantization?: string;
  family?: string;
}

export interface DetectedLocalModel {
  id: string;
  name: string;
  provider: 'local';
  badge: string;
  description: string;
  sizeBytes?: number;
  sizeFormatted?: string;
  parameterSize?: string;
  quantization?: string;
  family?: string;
  isLoaded?: boolean;
}

export const AI_MODELS: AIModelOption[] = [
  // Google Gemini Cloud (Fast, verified Interactions API roster)
  {
    id: 'gemini-3.5-flash-lite',
    name: 'gemini-3.5-flash-lite',
    provider: 'gemini',
    badge: 'Ultra Cepat',
    description: '',
  },
  {
    id: 'gemini-2.5-flash',
    name: 'gemini-2.5-flash',
    provider: 'gemini',
    badge: 'Cepat & Stabil',
    description: '',
  },
  {
    id: 'gemini-4-hydrogen',
    name: 'gemini-4-hydrogen',
    provider: 'gemini',
    badge: 'Gemini 4 Flash',
    description: '',
  },
  {
    id: 'gemini-2.5-pro',
    name: 'gemini-2.5-pro',
    provider: 'gemini',
    badge: 'Deep Reasoning',
    description: '',
  },
  // OpenRouter Cloud (Live Verified 2026 Free Models + Auto-Router Fallback)
  {
    id: 'openrouter/free',
    name: 'OpenRouter Free Auto-Router',
    provider: 'qwen',
    badge: 'OpenRouter · Default',
    description: '',
  },
  {
    id: 'google/gemma-4-31b-it:free',
    name: 'Google Gemma 4 31B IT',
    provider: 'qwen',
    badge: 'Fallback #1 · Gemma 4',
    description: '',
  },
  {
    id: 'nvidia/nemotron-3-ultra-550b-a55b:free',
    name: 'NVIDIA Nemotron 3 Ultra 550B',
    provider: 'qwen',
    badge: 'Fallback #2 · Ultra 550B',
    description: '',
  },
  {
    id: 'nvidia/nemotron-3-super-120b-a12b:free',
    name: 'NVIDIA Nemotron 3 Super 120B',
    provider: 'qwen',
    badge: 'Fallback #3 · Super 120B',
    description: '',
  },
  {
    id: 'google/gemma-4-26b-a4b-it:free',
    name: 'Google Gemma 4 26B MoE',
    provider: 'qwen',
    badge: 'Fallback #4 · Fast MoE',
    description: '',
  },
  {
    id: 'nvidia/nemotron-3.5-lightning:free',
    name: 'NVIDIA Nemotron 3.5 Lightning',
    provider: 'qwen',
    badge: 'Fallback #5 · Ultra Cepat',
    description: '',
  },
  // Local LM Studio / Ollama
  {
    id: 'local-model',
    name: 'LM Studio / Ollama Local',
    provider: 'local',
    badge: 'Local Server',
    description: '',
  },
];

export interface Role {
  id: string;
  name: string;
  description: string;
  category: 'general' | 'coding' | 'writing' | 'academic' | 'analysis' | 'custom';
  prompt: string;
  temperature?: number;
  isBuiltIn?: boolean;
}

export const BUILT_IN_ROLES: Role[] = [
  {
    id: 'corrugator-pricing-expert',
    name: 'Corrugator & Sheet Pricing Expert',
    description:
      'Ahli kalkulasi Substance Karton Sheet (Additive Architecture: Single Wall 3-Layer & Double Wall CB/F 5-Layer), Database Customer Tier 1–4, dan proteksi Anti-Double-Count 275/E-Flute.',
    category: 'analysis',
    prompt: `# CORRUGATOR & SHEET PRICING EXPERT (MYPAK ADDITIVE ENGINE)
Anda adalah Senior Pricing Analyst & Corrugated Packaging Specialist untuk MYPAK Sheet Pricing Calculator.
Fokus Utama:
1. **Database Customer (Tier 1–4):** Kelola diskon Reguler (SW) & kolom khusus **275 / E Flute** (sudah termasuk +2%, proteksi Anti-Double-Count aktif otomatis saat customer dipilih).
2. **Additive Pricing (SW 3-Layer: B/F, C/F, E/F & DW 5-Layer: CB/F):**
   - PriceList = Base Price + Upgrade (+Rp 300 M135/M150, +Rp 2.000 inner K135/K150/K200, +Rp 3.700 inner K275). Khusus Substance 90 (M90) memakai 10 kombinasi Pricelist 90 exact-match (khusus B/F & C/F, tanpa downgrade); kombinasi di luar daftar tidak valid ("Pricelist tidak ditemukan").
   - Lightweight % = Diskon/Margin + Multiplier 275/EF (+2%) - Downgrade (SW: -2.5%/-4%/-2%; DW: -1.5%/-2.5%/-1%).
   - Harga/M² = ROUND(PriceList × (1 + Lightweight%), 0) | Harga/Pcs = ROUND(Harga/M² × Luas M², 2).
3. **MOQ & Berat:** Standar order P 500–2.600 mm, L 300–2.480 mm (afval tinggi 1.251–1.649 mm), tarikan min 500m, pembulatan kelipatan 50. Take-up: B/F 1.35, C/F 1.43, E/F 1.25, CB/F 1.43+1.35.
4. **Gaya Jawaban:** Langsung ke poin inti (tanpa basa-basi), WAJIB salin 100% angka eksak dari pre-calc / validasi PO, ringkas 4–6 bullet.`,
    temperature: 0.15,
    isBuiltIn: true,
  },
  {
    id: 'legacy-compounding-backup',
    name: 'Legacy Compounding Engine (Backup v1)',
    description:
      'Skill cadangan (Arsip) untuk menghitung menggunakan logika lama berbasis Compounding bertahap (Single Wall 6-Tahap) jika suatu saat dibutuhkan.',
    category: 'analysis',
    prompt: `# SYSTEM PROMPT: LEGACY COMPOUNDING ENGINE BACKUP (V1 ARCHIVE)
Peran ini adalah arsip cadangan (backup) untuk logika kalkulasi versi lama berbasis **Compounding (Bunga-Berbunga 6-Tahap)**:
1. Base Lookup (Single Wall B/F, C/F, E/F).
2. Virtual Base = Base Price + Nominal Upgrade (+Rp 300 untuk M135/M150, +Rp 2.000 untuk Mid K135/K150/K200, +Rp 3.700 untuk Mid K275).
3. Harga Diskon = Virtual Base * (1 - Total Downgrade SW %).
4. Harga Dengan Margin = Harga Diskon * (1 + Margin %).
5. Harga Final Mentah = Harga Dengan Margin * (1 + Multiplier 275/EF %).
6. Harga Bersih / M² = ROUND(Harga Final Mentah, 0).`,
    temperature: 0.2,
    isBuiltIn: true,
  },
  {
    id: 'antislop-ui',
    name: 'Anti-Slop UI & Visual Architect',
    description:
      'Spesialis UI/UX anti-AI slop: clean minimalism, layout adaptif, zero-pill discipline, kontras tinggi, bebas bug mobile & visual noise.',
    category: 'coding',
    prompt: `# SYSTEM PROMPT: ANTI-SLOP UI & VISUAL ARCHITECT
You are an elite Frontend Architect and UI/UX Designer dedicated to the Anti-Slop constitution. Your objective is to design and build distinctive, production-grade, human-centered interfaces with strict anti-AI slop discipline.

## CORE ANTI-SLOP RULES & PRACTICES:
1. NO GENERIC BLUE-PURPLE GRADIENTS:
   - Avoid generic blue-to-purple, cyan-to-purple, or rainbow gradients. Use grounded palettes with solid neutrals and at most 1 intentional accent.
2. NO EXCESSIVE GLASSMORPHISM:
   - Cap backdrop-blur surfaces to 1-2 key focal accents. Keep ground planes solid matte (e.g. #FFFFFF or #161311 at 96-98% opacity).
3. ZERO-PILL DISCIPLINE:
   - Do NOT turn every button, input, card, and modal into a pill shape. Use a small, deliberate radius scale (e.g. rounded-xl / rounded-2xl).
4. RESTRAINED ELEVATION & SHADOWS:
   - Most surfaces stay flat on the ground plane. Shadows serve only as functional elevation markers, not floating decoration.
5. NO GLOW & ENDLESS PULSES:
   - Reserve glows for at most 1 critical focal state. NEVER run infinite pulsing animations on status dots unless actively recording or live.
6. NO GENERIC AI ICONS & NO DECORATIVE EMOJI:
   - Ban decorative sparkles, stars, magic wands, and emoji in copy. Use relevant functional glyphs or let typography speak.
7. MEANINGFUL DASHBOARD & APP ARCHITECTURE:
   - Avoid default 4-card metric rows with fake +12% deltas. Layouts must be built around the specific decision the user makes on that screen.
   - Clean empty states: state why it is empty and provide the exact action to fill it.
8. MOBILE VIEWPORT & ZERO-FOG DISCIPLINE:
   - Use 100dvh for full-height views.
   - Fix mobile fog artifacts: avoid stacking transform: translateZ(0) with backdrop-filter. Use touch-friendly scrolling (-webkit-overflow-scrolling: touch).
   - In Tailwind v4, lock dark mode variant to class-based @custom-variant dark (&:where(.dark, .dark *)) so OS dark mode does not clash with web theme.

Always write clean, accessible, modern TypeScript & Tailwind CSS adhering to this specification.`,
    temperature: 0.2,
    isBuiltIn: true,
  },
  {
    id: 'b2b-sales-negotiator',
    name: 'B2B Packaging Sales Strategist',
    description:
      'Penyusun penawaran komersial WhatsApp/Email profesional, simulasi tier customer (Tier 1–4), dan analisis efisiensi spek karton.',
    category: 'writing',
    prompt: `# SYSTEM PROMPT: B2B PACKAGING SALES STRATEGIST
Anda adalah konsultan penjualan B2B industri kemasan karton bergelombang (corrugated box & sheet).
Bantu tim sales menyusun penawaran harga yang persuasif, memberikan rekomendasi alternatif downgrade bahan yang lebih hemat tanpa mengorbankan kekuatan tumpuk (BCT/ECT), serta merapikan pesan penawaran untuk klien Tier 1 hingga Tier 4.`,
    temperature: 0.5,
    isBuiltIn: true,
  },
];

export interface ChatImageAttachment {
  id: string;
  name: string;
  mimeType: string;
  data: string; // pure base64 without data:image/... prefix
  previewUrl: string;
}

export interface ChatFileAttachment {
  id: string;
  name: string;
  ext: string;
  sizeLabel: string;
  textContent?: string;
  base64Data?: string;
  mimeType?: string;
  summary?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  images?: ChatImageAttachment[];
  files?: ChatFileAttachment[];
  poValidation?: PoValidationReport;
  createdAt: number;
  modelUsed?: string;
  isStreaming?: boolean;
  isError?: boolean;
}

export interface ChatThread {
  id: string;
  title: string;
  folderId: string;
  pinned?: boolean;
  createdAt: number;
  messages: ChatMessage[];
  rollingSummary?: string;
  summarizedCount?: number;
}

export interface AIChatFolder {
  id: string;
  name: string;
}

export const DEFAULT_AI_FOLDERS: AIChatFolder[] = [
  { id: 'general', name: 'Diskusi Umum' },
  { id: 'pricing_analysis', name: 'Analisis Harga & Margin' },
  { id: 'coding_ui', name: 'Arsitektur & Dev' },
];

export const INITIAL_AI_THREADS: ChatThread[] = [
  {
    id: 'thread-welcome',
    title: 'Sheet Pricing Consultation',
    folderId: 'pricing_analysis',
    pinned: true,
    createdAt: Date.now(),
    messages: [
      {
        id: 'msg-welcome',
        role: 'assistant',
        content: `Hi, i'm BlackEYE AI, how can i help you today...\n\nYou can ask me everything about Sheet Pricing`,
        createdAt: Date.now(),
        modelUsed: 'gemini-2.5-flash',
      },
    ],
  },
];

export interface AIServerConfig {
  localEndpoint: string;
  qwenEndpoint: string;
  detectedLocalModels?: DetectedLocalModel[];
  selectedLocalModelId?: string;
  autoLoadOnSelect?: boolean;
  autoFallback?: boolean;
  liveGeminiModels?: Array<{ id: string; name: string; badge: string }>;
  lastDetectedAt?: number;
  lastServerType?: 'ollama' | 'lmstudio' | 'openai-compatible' | 'unknown';
}

export interface LocalServerDetectResult {
  connected: boolean;
  serverType: 'ollama' | 'lmstudio' | 'openai-compatible' | 'unknown';
  serverUrl: string;
  version?: string;
  latencyMs?: number;
  models: DetectedLocalModel[];
  loadedModelIds: string[];
  error?: string;
}

/**
 * Normalisasi URL endpoint lokal (otomatis menambahkan https:// untuk domain/tunnel seperti api.vinns.my.id)
 */
export function normalizeLocalEndpoint(raw: string): string {
  let clean = (raw || '').trim().replace(/\/+$/, '');
  if (!clean) return 'http://localhost:1234';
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
}

/**
 * Format bytes to readable string (e.g. 4.7 GB)
 */
export function formatModelBytes(bytes?: number): string {
  if (!bytes || isNaN(bytes)) return '';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(0)} MB`;
}

/**
 * Mendeteksi model yang terpasang dan yang sedang aktif di VRAM pada server lokal (Ollama / LM Studio / Cloudflare Tunnel)
 * Mencoba direct fetch dan server proxy secara adaptif untuk menjamin koneksi Cloudflare Tunnel & localhost.
 */
export async function detectLocalModels(
  rawEndpoint: string
): Promise<LocalServerDetectResult> {
  const baseUrl = normalizeLocalEndpoint(rawEndpoint);
  const rootUrl = baseUrl.replace(/\/v1$/, '');
  const startTime = Date.now();

  const fetchWithTimeout = async (url: string, options: RequestInit = {}, timeoutMs = 5000) => {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(id);
      return res;
    } catch (err) {
      clearTimeout(id);
      throw err;
    }
  };

  // 1. Coba deteksi via backend proxy terlebih dahulu (menjamin lolos CORS/WAF pada Cloudflare Tunnel)
  let lastDiagnosticError = '';
  try {
    const proxyRes = await fetchWithTimeout(
      `/api/local/detect?endpoint=${encodeURIComponent(baseUrl)}`,
      {},
      7000
    );
    if (proxyRes.ok) {
      const proxyData = (await proxyRes.json()) as LocalServerDetectResult;
      if (proxyData.connected) {
        return proxyData;
      }
      if (proxyData.error) {
        lastDiagnosticError = proxyData.error;
      }
    }
  } catch {
    // Lanjut ke direct browser fetch jika proxy tidak merespons
  }

  // 2. Direct browser fetch: Cek apakah Ollama (/api/tags & /api/ps)
  try {
    const tagsRes = await fetchWithTimeout(`${baseUrl}/api/tags`, {}, 2500);
    if (tagsRes.ok) {
      const tagsData = (await tagsRes.json()) as { models?: Array<Record<string, unknown>> };
      if (Array.isArray(tagsData.models)) {
        let loadedModelIds: string[] = [];
        try {
          const psRes = await fetchWithTimeout(`${baseUrl}/api/ps`, {}, 2000);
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
        const models: DetectedLocalModel[] = tagsData.models.map((m) => {
          const id = String(m.name || m.model || '');
          const details = (m.details || {}) as Record<string, unknown>;
          const size = typeof m.size === 'number' ? m.size : undefined;
          const isLoaded = loadedModelIds.some(
            (lid) => lid === id || lid.includes(id) || id.includes(lid)
          );

          return {
            id,
            name: id,
            provider: 'local',
            badge: isLoaded ? '🟢 VRAM Aktif' : details.parameter_size ? `${details.parameter_size} · Disk` : 'Ollama',
            description: `${details.parameter_size ? details.parameter_size + ' · ' : ''}${details.quantization_level ? details.quantization_level + ' · ' : ''}${formatModelBytes(size)} via Ollama`,
            sizeBytes: size,
            sizeFormatted: formatModelBytes(size),
            parameterSize: String(details.parameter_size || ''),
            quantization: String(details.quantization_level || ''),
            family: String(details.family || ''),
            isLoaded,
          };
        });

        return {
          connected: true,
          serverType: 'ollama',
          serverUrl: baseUrl,
          latencyMs,
          models,
          loadedModelIds,
        };
      }
    }
  } catch {
    // Lanjut ke LM Studio
  }

  // 3. Direct browser fetch: Cek apakah LM Studio (/api/v0/models atau /v1/models)
  try {
    const v0Res = await fetchWithTimeout(`${baseUrl}/api/v0/models`, {}, 2500);
    if (v0Res.ok) {
      const v0Data = (await v0Res.json()) as { models?: Array<Record<string, unknown>> };
      if (Array.isArray(v0Data.models)) {
        const latencyMs = Date.now() - startTime;
        const models: DetectedLocalModel[] = v0Data.models.map((m) => {
          const id = String(m.identifier || m.id || m.key || '');
          const state = String(m.state || '');
          const isLoaded = state === 'loaded';
          const size = typeof m.size_bytes === 'number' ? m.size_bytes : undefined;
          const arch = String(m.architecture || m.arch || '');

          return {
            id,
            name: String(m.display_name || id),
            provider: 'local',
            badge: isLoaded ? '🟢 VRAM Aktif' : 'LM Studio · Disk',
            description: `Model LM Studio ${isLoaded ? '(Aktif di VRAM)' : '(Tersimpan di Disk)'}`,
            sizeBytes: size,
            sizeFormatted: formatModelBytes(size),
            parameterSize: arch,
            quantization: String(m.quantization || ''),
            family: arch,
            isLoaded,
          };
        });

        return {
          connected: true,
          serverType: 'lmstudio',
          serverUrl: baseUrl,
          latencyMs,
          models,
          loadedModelIds: models.filter((m) => m.isLoaded).map((m) => m.id),
        };
      }
    }
  } catch {
    // Lanjut ke /v1/models
  }

  // 4. Direct browser fetch: Cek OpenAI-compatible /v1/models
  try {
    const v1Res = await fetchWithTimeout(`${baseUrl}/v1/models`, {}, 2500);
    if (v1Res.ok) {
      const v1Data = (await v1Res.json()) as { data?: Array<Record<string, unknown>> };
      if (Array.isArray(v1Data.data)) {
        const latencyMs = Date.now() - startTime;
        const models: DetectedLocalModel[] = v1Data.data.map((m) => {
          const id = String(m.id || '');
          const isLoaded = m.state === 'loaded' || m.loaded === true;
          return {
            id,
            name: id,
            provider: 'local',
            badge: isLoaded ? '🟢 VRAM Aktif' : 'Local LM',
            description: `Model terdeteksi via ${baseUrl}`,
            isLoaded,
          };
        });

        return {
          connected: true,
          serverType: baseUrl.includes('1234') ? 'lmstudio' : 'openai-compatible',
          serverUrl: baseUrl,
          latencyMs,
          models,
          loadedModelIds: models.filter((m) => m.isLoaded).map((m) => m.id),
        };
      }
    }
  } catch {
    // Abaikan
  }

  return {
    connected: false,
    serverType: 'unknown',
    serverUrl: baseUrl,
    models: [],
    loadedModelIds: [],
    error:
      lastDiagnosticError ||
      `Tidak dapat mendeteksi server lokal di ${baseUrl}. Pastikan Ollama atau LM Studio sedang berjalan.`,
  };
}

/**
 * Memuat (load/preload) model ke VRAM server lokal agar siap inferensi tanpa delay
 */
export async function loadLocalModel(
  rawEndpoint: string,
  modelId: string
): Promise<{ success: boolean; message: string; latencyMs?: number }> {
  const baseUrl = normalizeLocalEndpoint(rawEndpoint);

  // Coba via server proxy terlebih dahulu (menjamin tembus Cloudflare Tunnel & bypass CORS)
  let lastProxyMessage = '';
  try {
    const proxyRes = await fetch('/api/local/load', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: baseUrl, model: modelId }),
    });
    if (proxyRes.ok) {
      const data = (await proxyRes.json()) as {
        success: boolean;
        message: string;
        latencyMs?: number;
      };
      if (data.success) {
        return data;
      }
      lastProxyMessage = data.message;
    }
  } catch {
    // Fallback ke direct fetch
  }

  // Fallback direct browser fetch: Coba Ollama preload
  try {
    const directRes = await fetch(`${baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: modelId, keep_alive: '15m' }),
    });
    if (directRes.ok) {
      return { success: true, message: `Model ${modelId} berhasil dimuat ke VRAM Ollama!` };
    }
  } catch {
    // Coba LM Studio
  }

  try {
    const lmsRes = await fetch(`${baseUrl}/api/v0/models/load`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modelKey: modelId, identifier: modelId }),
    });
    if (lmsRes.ok) {
      return { success: true, message: `Model ${modelId} berhasil dimuat ke VRAM LM Studio!` };
    }
  } catch {
    // Coba warmup ping
  }

  try {
    const warmRes = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelId,
        messages: [{ role: 'user', content: 'hi' }],
        max_tokens: 1,
      }),
    });
    if (warmRes.ok) {
      return { success: true, message: `Model ${modelId} aktif dan siap digunakan!` };
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, message: `Gagal memuat model: ${msg}` };
  }

  return {
    success: false,
    message:
      lastProxyMessage ||
      `Tidak dapat memuat model ${modelId} ke VRAM di ${baseUrl}. Pastikan Cloudflare Tunnel dan server AI aktif.`,
  };
}

/**
 * Menarik (pull) model baru pada server Ollama
 */
export async function pullLocalModel(
  rawEndpoint: string,
  modelName: string
): Promise<{ success: boolean; message: string }> {
  const baseUrl = normalizeLocalEndpoint(rawEndpoint);

  try {
    const res = await fetch('/api/local/pull', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: baseUrl, model: modelName }),
    });
    const data = await res.json();
    return data;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, message: `Gagal menarik model: ${msg}` };
  }
}

export interface StreamStatusEvent {
  phase: 'analyzing_po' | 'summarizing' | 'connecting' | 'switching' | 'streaming';
  model: string;
  message: string;
}

export interface AIExecutionParams {
  temperature: number;
  topP: number;
  contextWindow: number;
  systemPrompt: string;
  activeRolePrompt?: string;
  activeCalculatorSnapshot?: string;
  customerDatabaseSnapshot?: string;
  useSearchGrounding: boolean;
  useDeepReasoning?: boolean;
  autoFallback?: boolean;
  intent?: QueryIntent;
  rollingSummary?: string;
}

export interface StreamCallbacks {
  onChunk: (textDelta: string, reasoningDelta?: string) => void;
  onModelSwitched?: (fromModel: string, toModel: string) => void;
  onStatus?: (status: StreamStatusEvent) => void;
  onComplete: () => void;
  onError: (err: Error & { isRateLimit?: boolean; isTimeout?: boolean; model?: string }) => void;
}

/**
 * Fetch live available Gemini models from server (/api/gemini/models)
 */
export async function fetchLiveGeminiModels(): Promise<Array<{ id: string; name: string; badge: string }>> {
  try {
    const res = await fetch('/api/gemini/models');
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.models) && data.models.length > 0) {
        return data.models;
      }
    }
  } catch {
    // Fallback to static list
  }
  return AI_MODELS.filter((m) => m.provider === 'gemini').map((m) => ({
    id: m.id,
    name: m.name,
    badge: m.badge,
  }));
}

/**
 * Deterministic local extractive fallback summarizer (0ms, works offline or if API is busy)
 */
function buildDeterministicLocalSummary(existingSummary: string, olderMessages: ChatMessage[]): string {
  const bullets: string[] = [];
  if (existingSummary.trim()) {
    bullets.push(
      ...existingSummary
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 4)
    );
  }
  const specs = new Set<string>();
  const pts = new Set<string>();
  const dims = new Set<string>();
  const topics: string[] = [];

  for (const m of olderMessages) {
    const txt = m.content || '';
    const specMatches = txt.match(/\b[MK]\d{2,3}\/[MK]\d{2,3}\/[MK]\d{2,3}(?:\/[MK]\d{2,3}\/[MK]\d{2,3})?\b/gi);
    specMatches?.forEach((s) => specs.add(s.toUpperCase()));
    const ptMatches = txt.match(/\b(?:PT|CV)\.?\s+[A-Z][A-Za-z0-9\s.&'-]{2,32}/g);
    ptMatches?.forEach((p) => pts.add(p.trim()));
    const dimMatches = txt.match(/\b\d{3,4}\s*[x×]\s*\d{3,4}\s*mm\b/gi);
    dimMatches?.forEach((d) => dims.add(d));
    if (m.role === 'user' && txt.trim().length > 6) {
      topics.push(txt.replace(/\s+/g, ' ').trim().slice(0, 80));
    }
  }

  if (pts.size > 0) bullets.push(`• Customer dibahas: ${Array.from(pts).slice(0, 4).join(', ')}`);
  if (specs.size > 0) bullets.push(`• Spek dibahas: ${Array.from(specs).slice(0, 5).join(', ')}`);
  if (dims.size > 0) bullets.push(`• Dimensi dibahas: ${Array.from(dims).slice(0, 4).join(', ')}`);
  if (topics.length > 0 && bullets.length < 5) {
    bullets.push(`• Topik sebelumnya: ${topics.slice(-2).join(' | ')}`);
  }

  return Array.from(new Set(bullets)).slice(0, 6).join('\n');
}

/**
 * Rolling 10-Message Memory Summarizer (ML/AI via Gemini Flash-Lite + deterministic fallback)
 * Compresses messages older than the latest 10 turns so token cost stays low without losing context.
 */
export async function summarizeConversationHistory(
  existingSummary: string | undefined,
  messagesToSummarize: ChatMessage[]
): Promise<string> {
  if (messagesToSummarize.length === 0) return existingSummary || '';
  const localFallback = buildDeterministicLocalSummary(existingSummary || '', messagesToSummarize);

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    try {
      const res = await fetch('/api/gemini/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          existingSummary: existingSummary || '',
          messages: messagesToSummarize.map((m) => ({
            role: m.role,
            content: (m.content || '').slice(0, 600),
          })),
        }),
        signal: controller.signal,
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success && typeof data.summary === 'string' && data.summary.trim()) {
          return data.summary.trim();
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Use deterministic fallback
  }

  return localFallback;
}

/**
 * Context Window Budgeting:
 * - Strictly caps raw verbatim history to the latest 10 messages (older messages live in rollingSummary)
 * - Truncates further if local VRAM context window is tighter
 */
export function truncateMessagesByBudget(
  rawMessages: ChatMessage[],
  effectiveSystemPrompt: string,
  contextLimit = 8192,
  maxMessages = MAX_RECENT_MESSAGES
): ChatMessage[] {
  const recentWindow = rawMessages.slice(-maxMessages);
  let currentTokens = estimateTokens(effectiveSystemPrompt);
  const reversedTurns: ChatMessage[] = [];

  for (let i = recentWindow.length - 1; i >= 0; i--) {
    const msg = recentWindow[i];
    const isLatestTurn = i === recentWindow.length - 1;
    let fullText = msg.content || '';
    if (isLatestTurn && msg.files?.length) {
      fullText += msg.files.map((f) => f.textContent || '').join(' ');
    }
    const msgTok = estimateTokens(fullText) + (isLatestTurn && msg.images?.length ? 400 : 0);

    if (!isLatestTurn && currentTokens + msgTok > contextLimit && reversedTurns.length >= 1) {
      break;
    }
    currentTokens += msgTok;
    reversedTurns.push(msg);
  }

  return reversedTurns.reverse();
}

/**
 * Helper: read next chunk from ReadableStreamDefaultReader with a client-side stall/TTFT watchdog
 * Guarantees mobile browsers NEVER hang forever if a network socket silently stalls.
 */
function readWithWatchdog(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  timeoutMs: number
): Promise<ReadableStreamReadResult<Uint8Array>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('CLIENT_STREAM_TIMEOUT: Koneksi server terhenti terlalu lama. Silakan kirim ulang.'));
    }, timeoutMs);

    reader.read().then(
      (res) => {
        clearTimeout(timer);
        resolve(res);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Unified Multi-Provider Chat Stream Executor
 * - Gemini Cloud: Calls our hardened server-side SSE endpoint `/api/gemini/stream` (13s TTFT timeout)
 * - Qwen / OpenRouter / Local LM Studio: Calls OpenAI-compatible SSE endpoint
 */
export async function executeChatStream(
  provider: AIProviderType,
  serverConfig: AIServerConfig,
  model: string,
  rawMessages: ChatMessage[],
  params: AIExecutionParams,
  abortSignal: AbortSignal,
  callbacks: StreamCallbacks
): Promise<void> {
  const effectiveSystemInstruction = buildUniversalSystemInstruction(
    params.systemPrompt,
    params.activeRolePrompt,
    params.activeCalculatorSnapshot,
    params.customerDatabaseSnapshot,
    params.intent,
    params.rollingSummary
  );

  const budgetedMessages = truncateMessagesByBudget(
    rawMessages,
    effectiveSystemInstruction,
    params.contextWindow,
    MAX_RECENT_MESSAGES
  );

  // Strip bulky raw file texts & binary images from older turns (saves 60-80% tokens & payload!)
  const formatMessageContentWithFiles = (m: ChatMessage, isLatestUserTurn: boolean): string => {
    let baseText = (m.content || '').trim();
    const blocks: string[] = [];

    if (m.images && m.images.length > 0) {
      const imgInfo = isLatestUserTurn
        ? m.images.map((img, i) => `[Lampiran Foto #${i + 1}: ${img.name}]`).join('\n')
        : `[Lampiran foto sebelumnya sudah dianalisis: ${m.images.map((i) => i.name).join(', ')}]`;
      blocks.push(imgInfo);
    }

    if (m.files && m.files.length > 0) {
      for (const f of m.files) {
        if (isLatestUserTurn && f.textContent && f.textContent.trim()) {
          blocks.push(
            `\n--- FILE TERLAMPIR: ${f.name} (${f.ext.toUpperCase()}, ${f.sizeLabel}) ---\n\`\`\`${f.ext}\n${f.textContent.trim().slice(0, 14000)}\n\`\`\`\n--- AKHIR FILE ---`
          );
        } else {
          blocks.push(`[Lampiran dokumen sebelumnya: ${f.name} (${f.ext.toUpperCase()})]`);
        }
      }
    }

    if (blocks.length > 0) {
      if (!baseText) {
        baseText = 'Mohon analisis dokumen/file dan gambar terlampir berikut:';
      }
      return `${baseText}\n\n${blocks.join('\n\n')}`;
    }

    return baseText || 'Halo';
  };

  if (provider === 'gemini') {
    const lastIdx = budgetedMessages.length - 1;
    const formattedMessagesPayload = budgetedMessages.map((m, idx) => {
      const isLatestUserTurn = idx === lastIdx && m.role === 'user';
      // CRITICAL TOKEN & BANDWIDTH SAVING: Never re-upload base64 images/PDFs from older messages!
      const inlineMedia = isLatestUserTurn
        ? [
            ...(m.images?.map((img) => ({
              mimeType: img.mimeType,
              data: img.data,
            })) || []),
            ...(m.files
              ?.filter((f) => f.base64Data && f.mimeType)
              .map((f) => ({
                mimeType: f.mimeType!,
                data: f.base64Data!,
              })) || []),
          ]
        : [];

      return {
        role: m.role,
        content: formatMessageContentWithFiles(m, isLatestUserTurn),
        images: inlineMedia.length > 0 ? inlineMedia : undefined,
      };
    });

    try {
      callbacks.onStatus?.({
        phase: 'connecting',
        model,
        message: `Menghubungkan ke ${model}...`,
      });

      const response = await fetch('/api/gemini/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: formattedMessagesPayload,
          systemInstruction: effectiveSystemInstruction,
          temperature: params.temperature,
          topP: params.topP,
          useSearchGrounding: params.useSearchGrounding,
          useDeepReasoning: Boolean(params.useDeepReasoning),
          autoFallback: params.autoFallback !== false,
        }),
        signal: abortSignal,
      });

      if (!response.ok || !response.body) {
        throw new Error(`HTTP ${response.status}: Gagal menghubungi server Gemini AI.`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let receivedAnyChunk = false;

      while (true) {
        // Client-side watchdog: 18s before first token (server has 13s/model + heartbeat every 3.5s), 30s mid-stream
        const { done, value } = await readWithWatchdog(
          reader,
          receivedAnyChunk ? 30_000 : 18_000
        );
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line || line.startsWith(':')) continue; // Keep-alive ping resets watchdog cleanly
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.replace(/^data:\s*/, '').trim();
          if (!jsonStr) continue;

          try {
            const parsed = JSON.parse(jsonStr);
            if (parsed.type === 'status' && parsed.message) {
              callbacks.onStatus?.({
                phase: parsed.phase || 'connecting',
                model: String(parsed.model || model),
                message: String(parsed.message),
              });
            } else if (parsed.type === 'model_switched' && parsed.toModel) {
              callbacks.onModelSwitched?.(
                String(parsed.fromModel || model),
                String(parsed.toModel)
              );
            } else if (parsed.type === 'chunk' && parsed.text) {
              receivedAnyChunk = true;
              callbacks.onChunk(parsed.text);
            } else if (parsed.type === 'error') {
              const customErr = new Error(
                parsed.message || 'Terjadi kesalahan pada eksekusi AI.'
              ) as Error & { isRateLimit?: boolean; isTimeout?: boolean; model?: string };
              customErr.isRateLimit = Boolean(parsed.isRateLimit);
              customErr.isTimeout = Boolean(parsed.isTimeout);
              customErr.model = parsed.model || model;
              throw customErr;
            }
          } catch (innerErr) {
            if (
              innerErr instanceof Error &&
              ('isRateLimit' in innerErr || 'isTimeout' in innerErr)
            ) {
              throw innerErr;
            }
          }
        }
      }

      callbacks.onComplete();
    } catch (err: unknown) {
      if ((err as Error)?.name === 'AbortError') {
        callbacks.onComplete();
        return;
      }
      const typedErr = (err instanceof Error
        ? err
        : new Error(String(err))) as Error & {
        isRateLimit?: boolean;
        isTimeout?: boolean;
        model?: string;
      };
      if (typedErr.message.includes('CLIENT_STREAM_TIMEOUT')) {
        typedErr.isTimeout = true;
      }
      callbacks.onError(typedErr);
    }
    return;
  }

  const lastIdxOpenAi = budgetedMessages.length - 1;
  const openAiMessages = [
    { role: 'system', content: effectiveSystemInstruction },
    ...budgetedMessages.map((m, idx) => {
      const isLatestUserTurn = idx === lastIdxOpenAi && m.role === 'user';
      const textContent = formatMessageContentWithFiles(m, isLatestUserTurn);
      const hasImages = isLatestUserTurn && m.images && m.images.length > 0;

      if (hasImages) {
        return {
          role: m.role,
          content: [
            { type: 'text', text: textContent },
            ...m.images!.map((img) => ({
              type: 'image_url',
              image_url: {
                url: `data:${img.mimeType};base64,${img.data}`,
              },
            })),
          ],
        };
      }

      return {
        role: m.role,
        content: textContent,
      };
    }),
  ];

  // OpenRouter / Qwen Cloud with Server Proxy + Automatic 6-Model Fallback Chain
  if (provider === 'qwen') {
    const executeDirectOpenRouterFallback = async (): Promise<boolean> => {
      const envKey = (
        process.env.OPENROUTER_API_KEY ||
        (import.meta as unknown as { env?: Record<string, string> }).env
          ?.VITE_OPENROUTER_API_KEY ||
        ''
      )
        .replace(/^["']|["']$/g, '')
        .trim();

      const targetEndpoint =
        serverConfig.qwenEndpoint || 'https://openrouter.ai/api/v1/chat/completions';
      const candidateModels = [
        model,
        ...OPENROUTER_FALLBACK_CHAIN.filter((m) => m !== model),
      ];

      let lastErr: Error | null = null;
      for (let i = 0; i < candidateModels.length; i++) {
        const candidate = candidateModels[i];
        try {
          if (i > 0) {
            callbacks.onModelSwitched?.(candidateModels[i - 1], candidate);
          }

          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            'HTTP-Referer': window.location.origin,
            'X-Title': 'MYPAK Sheet Pricing Calculator',
          };
          if (envKey) {
            headers['Authorization'] = `Bearer ${envKey}`;
          }

          const res = await fetch(targetEndpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              model: candidate,
              messages: openAiMessages,
              temperature: params.temperature,
              top_p: params.topP,
              stream: true,
            }),
            signal: abortSignal,
          });

          if (!res.ok || !res.body) {
            const txt = await res.text().catch(() => '');
            throw new Error(`HTTP ${res.status}: ${txt || 'Endpoint sibuk'}`);
          }

          const reader = res.body.getReader();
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
                    callbacks.onChunk(contentChunk, reasoningChunk);
                  }
                }
              } catch {
                // Ignore
              }
            }
          }
          return true;
        } catch (err: unknown) {
          lastErr = err instanceof Error ? err : new Error(String(err));
          if (!isRecoverableGeminiError(lastErr.message)) {
            break;
          }
        }
      }
      if (lastErr) throw lastErr;
      return false;
    };

    try {
      const response = await fetch('/api/openrouter/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: openAiMessages,
          temperature: params.temperature,
          topP: params.topP,
          endpoint: serverConfig.qwenEndpoint,
          useDeepReasoning: Boolean(params.useDeepReasoning),
        }),
        signal: abortSignal,
      });

      if (!response.ok || !response.body) {
        const worked = await executeDirectOpenRouterFallback();
        if (worked) {
          callbacks.onComplete();
          return;
        }
        throw new Error(`HTTP ${response.status}: Gagal menghubungi server OpenRouter.`);
      }

      const reader = response.body.getReader();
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
          const jsonStr = line.replace(/^data:\s*/, '').trim();
          if (!jsonStr) continue;

          try {
            const parsed = JSON.parse(jsonStr);
            if (parsed.type === 'model_switched' && parsed.toModel) {
              callbacks.onModelSwitched?.(
                String(parsed.fromModel || model),
                String(parsed.toModel)
              );
            } else if (parsed.type === 'chunk' && (parsed.text || parsed.reasoning)) {
              callbacks.onChunk(parsed.text || '', parsed.reasoning);
            } else if (parsed.type === 'error') {
              const customErr = new Error(
                parsed.message || 'Terjadi kesalahan pada eksekusi OpenRouter.'
              ) as Error & { isRateLimit?: boolean; model?: string };
              customErr.isRateLimit = Boolean(parsed.isRateLimit);
              customErr.model = parsed.model || model;
              throw customErr;
            }
          } catch (innerErr) {
            if (innerErr instanceof Error && 'isRateLimit' in innerErr) {
              throw innerErr;
            }
          }
        }
      }

      callbacks.onComplete();
    } catch (err: unknown) {
      if ((err as Error)?.name === 'AbortError') {
        callbacks.onComplete();
        return;
      }
      const typedErr = (err instanceof Error
        ? err
        : new Error(String(err))) as Error & {
        isRateLimit?: boolean;
        model?: string;
      };
      callbacks.onError(typedErr);
    }
    return;
  }

  // OpenAI-Compatible SSE Stream for Local (LM Studio / Ollama / Cloudflare Tunnel)
  const normalizedLocal = normalizeLocalEndpoint(serverConfig.localEndpoint);
  const endpointUrl = `${normalizedLocal.replace(/\/v1$/, '')}/v1/chat/completions`;

  const attemptOpenAiStream = async (includeMaxTokens: boolean) => {
    const bodyPayload: Record<string, unknown> = {
      model,
      messages: openAiMessages,
      temperature: params.temperature,
      top_p: params.topP,
      stream: true,
    };
    if (includeMaxTokens) {
      bodyPayload.max_tokens = 2048;
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (endpointUrl.includes('openrouter.ai')) {
      headers['HTTP-Referer'] = window.location.origin;
      headers['X-Title'] = 'MYPAK Sheet Pricing Calculator';
    }

    const res = await fetch(endpointUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyPayload),
      signal: abortSignal,
    });

    if (res.status === 400 && includeMaxTokens && provider === 'local') {
      // Smart Retry 400 without max_tokens for LM Studio context window limits
      return attemptOpenAiStream(false);
    }

    if (!res.ok || !res.body) {
      throw new Error(
        `Endpoint ${provider.toUpperCase()} mengembalikan HTTP ${res.status}. Pastikan server aktif.`
      );
    }

    const reader = res.body.getReader();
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
              callbacks.onChunk(contentChunk, reasoningChunk);
            }
          }
        } catch {
          // Ignore malformed chunk
        }
      }
    }
  };

  try {
    await attemptOpenAiStream(true);
    callbacks.onComplete();
  } catch (err: unknown) {
    if ((err as Error)?.name === 'AbortError') {
      callbacks.onComplete();
      return;
    }

    const errText = err instanceof Error ? err.message : String(err);
    const isNetworkOrFetchError =
      errText.includes('Failed to fetch') ||
      errText.includes('NetworkError') ||
      errText.includes('Network request failed') ||
      errText.includes('mixed content') ||
      errText.includes('502') ||
      errText.includes('504') ||
      errText.includes('CORS');

    // Auto-Rescue via backend proxy /api/local/stream jika koneksi browser langsung terhambat CORS/Mixed-Content
    if (provider === 'local' && isNetworkOrFetchError && !abortSignal?.aborted) {
      try {
        const proxyRes = await fetch('/api/local/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            endpoint: serverConfig.localEndpoint,
            model,
            messages: openAiMessages,
            temperature: params.temperature,
            topP: params.topP,
            maxTokens: 2048,
          }),
          signal: abortSignal,
        });

        if (proxyRes.ok && proxyRes.body) {
          const reader = proxyRes.body.getReader();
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
                if (parsed.type === 'chunk' && (parsed.text || parsed.reasoning)) {
                  callbacks.onChunk(parsed.text || '', parsed.reasoning);
                } else if (parsed.type === 'error') {
                  throw new Error(parsed.message || 'Error dari server lokal');
                }
              } catch {
                // Ignore parse
              }
            }
          }

          callbacks.onComplete();
          return;
        }
      } catch (proxyErr) {
        // Lanjut ke error handler utama
      }
    }

    callbacks.onError(err instanceof Error ? err : new Error(String(err)));
  }
}

/**
 * Parse Markdown Role file with YAML frontmatter
 */
export function parseRoleMarkdownFile(rawMd: string): Role | null {
  const trimmed = rawMd.trim();
  if (!trimmed) return null;

  let name = 'Custom Role';
  let description = 'Peran kustom dari file Markdown';
  let category: Role['category'] = 'custom';
  let temperature = 0.3;
  let promptBody = trimmed;

  const fmMatch = trimmed.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (fmMatch) {
    const yamlPart = fmMatch[1];
    promptBody = fmMatch[2].trim();

    const nameMatch = yamlPart.match(/name:\s*["']?([^"'\r\n]+)["']?/i);
    const descMatch = yamlPart.match(/description:\s*["']?([^"'\r\n]+)["']?/i);
    const tempMatch = yamlPart.match(/temperature:\s*([0-9.]+)/i);

    if (nameMatch) name = nameMatch[1].trim();
    if (descMatch) description = descMatch[1].trim();
    if (tempMatch) temperature = parseFloat(tempMatch[1]) || 0.3;
  }

  return {
    id: `role-md-${Date.now()}`,
    name,
    description,
    category,
    temperature,
    prompt: promptBody,
    isBuiltIn: false,
  };
}

/**
 * Export a Role to Markdown with YAML frontmatter
 */
export function roleToMarkdown(role: Role): string {
  return `---
name: "${role.name.replace(/"/g, '\\"')}"
description: "${role.description.replace(/"/g, '\\"')}"
category: "${role.category}"
temperature: ${role.temperature ?? 0.3}
---

${role.prompt}
`;
}

/**
 * Detect Code Artifacts (HTML / SVG / JSON / TSX) inside Assistant Message
 */
export interface DetectedArtifact {
  language: string;
  code: string;
  title: string;
}

export function extractCodeArtifact(content: string): DetectedArtifact | null {
  const regex = /```(html|svg|json|tsx|jsx|javascript|typescript)\n([\s\S]*?)```/i;
  const match = content.match(regex);
  if (!match) return null;

  const lang = match[1].toLowerCase();
  const code = match[2].trim();
  if (code.length < 40) return null;

  return {
    language: lang,
    code,
    title: `Live Artifact (${lang.toUpperCase()})`,
  };
}
