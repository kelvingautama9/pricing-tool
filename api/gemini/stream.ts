import { GoogleGenAI, GenerateContentResponse } from '@google/genai';

export const config = {
  runtime: 'nodejs',
  maxDuration: 60,
};

export const maxDuration = 60;

// Fast, verified, high-quota Gemini fallback chain (no slow Pro or broken preview aliases in auto-fallback)
const GEMINI_FALLBACK_CHAIN = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-4-hydrogen',
];

// Strict 13-second Time-To-First-Token (TTFT) timeout per model
const TTFT_TIMEOUT_MS = 13_000;
// Inter-chunk stall protection once streaming has started
const CHUNK_STALL_TIMEOUT_MS = 25_000;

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
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('not found') ||
    lower.includes('not supported')
  );
}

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

function buildModelConfig(
  targetModel: string,
  opts: {
    temperature: number;
    topP: number;
    systemInstruction: string;
    enableSearch: boolean;
    useDeepReasoning: boolean;
  }
): Record<string, unknown> {
  const isGemini4 = targetModel.startsWith('gemini-4-');
  const configObj: Record<string, unknown> = {
    maxOutputTokens: opts.useDeepReasoning ? 4096 : 2048,
  };

  if (!isGemini4) {
    configObj.temperature = Number(opts.temperature);
    configObj.topP = Number(opts.topP);
  }

  if (opts.systemInstruction && opts.systemInstruction.trim()) {
    configObj.systemInstruction = opts.systemInstruction.trim();
  }

  if (opts.enableSearch) {
    configObj.tools = [{ googleSearch: {} }];
  }

  // Disable hidden thinking latency on 2.5 Flash/Flash-Lite unless Deep Reasoning is explicitly enabled
  if (!opts.useDeepReasoning && targetModel.includes('2.5-flash')) {
    configObj.thinkingConfig = { thinkingBudget: 0 };
  }

  return configObj;
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  const parsedBody =
    typeof req.body === 'string'
      ? (() => {
          try {
            return JSON.parse(req.body);
          } catch {
            return {};
          }
        })()
      : req.body || {};

  const {
    model = 'gemini-2.5-flash',
    messages = [],
    systemInstruction = '',
    temperature = 0.2,
    topP = 0.95,
    useSearchGrounding = false,
    useDeepReasoning = false,
    autoFallback = true,
  } = parsedBody;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  let clientDisconnected = false;
  req.on?.('close', () => {
    clientDisconnected = true;
  });

  const safeWrite = (raw: string) => {
    if (clientDisconnected || res.writableEnded) return;
    try {
      res.write(raw);
      if (typeof res.flush === 'function') {
        res.flush();
      }
    } catch {
      clientDisconnected = true;
    }
  };

  const sendEvent = (payload: Record<string, unknown>) => {
    safeWrite(`data: ${JSON.stringify(payload)}\n\n`);
  };

  // Heartbeat keep-alive comment every 3.5s so mobile networks & reverse proxies never close the stream prematurely
  const heartbeat = setInterval(() => {
    safeWrite(': ping\n\n');
  }, 3500);

  try {
    const apiKey = resolveServerApiKey();
    if (!apiKey) {
      sendEvent({
        type: 'error',
        isMissingKey: true,
        model,
        message:
          'Variabel GEMINI_API_KEY belum terbaca pada deployment Vercel ini. Pastikan GEMINI_API_KEY sudah diatur di Settings > Environment Variables lalu lakukan Redeploy.',
      });
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const formattedContents = messages.map(
      (m: {
        role: 'user' | 'assistant';
        content: string;
        images?: Array<{ mimeType: string; data: string }>;
      }) => {
        const parts: Array<
          | { text: string }
          | { inlineData: { mimeType: string; data: string } }
        > = [];

        if (Array.isArray(m.images)) {
          for (const img of m.images) {
            if (img.data && img.mimeType) {
              parts.push({
                inlineData: {
                  mimeType: img.mimeType,
                  data: img.data,
                },
              });
            }
          }
        }

        if (m.content) {
          parts.push({ text: m.content });
        } else if (parts.length === 0) {
          parts.push({ text: ' ' });
        }

        return {
          role: m.role === 'assistant' ? 'model' : 'user',
          parts,
        };
      }
    );

    const runStreamWithModel = async (
      targetModel: string,
      enableSearch: boolean
    ): Promise<boolean> => {
      const startTime = Date.now();
      const configObj = buildModelConfig(targetModel, {
        temperature,
        topP,
        systemInstruction,
        enableSearch,
        useDeepReasoning: Boolean(useDeepReasoning),
      });

      sendEvent({
        type: 'status',
        phase: 'connecting',
        model: targetModel,
        message: `Menghubungkan ke ${targetModel}...`,
      });

      // Enforce 13-second TTFT budget across both connection setup AND arrival of first text token
      const responseStream = await withTimeout(
        ai.models.generateContentStream({
          model: targetModel,
          contents: formattedContents,
          config: configObj,
        }),
        TTFT_TIMEOUT_MS,
        'TTFT_TIMEOUT'
      );

      const iterator = responseStream[Symbol.asyncIterator]();
      let receivedFirstToken = false;

      while (!clientDisconnected) {
        const remainingTtftMs = Math.max(
          1500,
          TTFT_TIMEOUT_MS - (Date.now() - startTime)
        );
        const stepTimeoutMs = receivedFirstToken
          ? CHUNK_STALL_TIMEOUT_MS
          : remainingTtftMs;

        const nextStep = await withTimeout(
          iterator.next(),
          stepTimeoutMs,
          receivedFirstToken ? 'STREAM_STALL' : 'TTFT_TIMEOUT'
        );

        if (nextStep.done) {
          break;
        }

        const c = nextStep.value as GenerateContentResponse;
        const textChunk = c.text;
        if (textChunk) {
          if (!receivedFirstToken) {
            receivedFirstToken = true;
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

      return receivedFirstToken;
    };

    const candidateModels = autoFallback
      ? [
          model,
          ...GEMINI_FALLBACK_CHAIN.filter((m) => m !== model),
        ].slice(0, 3)
      : [model];

    let succeeded = false;
    let lastError: unknown = null;

    for (let i = 0; i < candidateModels.length; i++) {
      if (clientDisconnected) break;
      const candidate = candidateModels[i];
      const isFallbackAttempt = i > 0;

      try {
        if (isFallbackAttempt) {
          sendEvent({
            type: 'status',
            phase: 'switching',
            model: candidate,
            message: `Beralih otomatis ke ${candidate}...`,
          });
          sendEvent({
            type: 'model_switched',
            fromModel: candidateModels[i - 1],
            toModel: candidate,
          });
        }

        await runStreamWithModel(
          candidate,
          i === 0 ? Boolean(useSearchGrounding) : false
        );
        succeeded = true;
        break;
      } catch (attemptErr: unknown) {
        lastError = attemptErr;
        const errMsg =
          attemptErr instanceof Error ? attemptErr.message : String(attemptErr);

        // If search grounding caused a 400 on primary model, retry same model without search
        if (
          i === 0 &&
          useSearchGrounding &&
          (errMsg.includes('400') ||
            errMsg.toLowerCase().includes('tool') ||
            errMsg.toLowerCase().includes('search'))
        ) {
          try {
            await runStreamWithModel(candidate, false);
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
    const isTimeout = errMsg.includes('TTFT_TIMEOUT') || errMsg.includes('STREAM_STALL');
    const isRateLimit =
      errMsg.includes('429') ||
      errMsg.includes('503') ||
      errMsg.includes('RESOURCE_EXHAUSTED') ||
      errMsg.toLowerCase().includes('quota') ||
      errMsg.toLowerCase().includes('high demand');

    sendEvent({
      type: 'error',
      isRateLimit,
      isTimeout,
      model,
      message: isTimeout
        ? 'Model Gemini tidak merespons dalam batas 13 detik (TTFT Timeout). Silakan kirim ulang atau pilih gemini-2.5-flash-lite.'
        : isRateLimit
        ? 'Seluruh model cadangan sedang mengalami antrean tinggi (429/503). Silakan coba beberapa saat lagi.'
        : errMsg,
    });
  } finally {
    clearInterval(heartbeat);
    if (!res.writableEnded) {
      res.end();
    }
  }
}
