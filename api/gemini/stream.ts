import { GoogleGenAI, GenerateContentResponse } from '@google/genai';

export const config = {
  runtime: 'nodejs',
  maxDuration: 60,
};

export const maxDuration = 60;

// Verified active fast Gemini fallback chain (no retired 2.5-flash-lite)
const GEMINI_FALLBACK_CHAIN = [
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-4-hydrogen',
];

// Strict 13-second Time-To-First-Token (TTFT) timeout per model
const TTFT_TIMEOUT_MS = 13_000;
// Inter-chunk stall protection once streaming has started
const CHUNK_STALL_TIMEOUT_MS = 25_000;

function normalizeGeminiModel(rawModel: string): string {
  const m = String(rawModel || '').trim();
  if (!m || m === 'gemini-2.5-flash-lite' || m === 'gemini-2.0-flash' || m === 'gemini-1.5-flash') {
    return 'gemini-3.5-flash-lite';
  }
  return m;
}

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

type IncomingChatMessage = {
  role: 'user' | 'assistant';
  content: string;
  images?: Array<{ mimeType: string; data: string }>;
};

function buildInteractionsInput(messages: IncomingChatMessage[]) {
  const turns = messages.map((m) => {
    const blocks: Array<Record<string, unknown>> = [];
    if (Array.isArray(m.images)) {
      for (const img of m.images) {
        if (img.data && img.mimeType) {
          if (img.mimeType === 'application/pdf') {
            blocks.push({
              type: 'document',
              mime_type: 'application/pdf',
              data: img.data,
            });
          } else {
            blocks.push({
              type: 'image',
              mime_type: img.mimeType,
              data: img.data,
            });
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

  return turns.length > 0
    ? turns
    : [{ type: 'user_input', content: [{ type: 'text', text: 'Halo' }] }];
}

function buildLegacyContents(messages: IncomingChatMessage[]) {
  return messages.map((m) => {
    const parts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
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
  });
}

function shouldPreferLegacyGenerate(targetModel: string): boolean {
  return targetModel.startsWith('gemma-');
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
    model: rawModel = 'gemini-3.5-flash-lite',
    messages = [],
    systemInstruction = '',
    temperature = 0.2,
    topP = 0.95,
    useSearchGrounding = false,
    useDeepReasoning = false,
    autoFallback = true,
  } = parsedBody;

  const model = normalizeGeminiModel(rawModel);

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  let clientDisconnected = false;
  res.on?.('close', () => {
    if (!res.writableEnded) {
      clientDisconnected = true;
    }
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
          'Variabel GEMINI_API_KEY belum terbaca pada server. Pastikan GEMINI_API_KEY sudah diatur di Settings > Environment Variables lalu Redeploy.',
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

    const interactionsInput = buildInteractionsInput(messages);
    const legacyContents = buildLegacyContents(messages);

    const runInteractionsStream = async (
      targetModel: string,
      enableSearch: boolean,
      switchedFrom?: string
    ): Promise<boolean> => {
      const startTime = Date.now();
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
        input: interactionsInput,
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

      sendEvent({
        type: 'status',
        phase: switchedFrom ? 'switching' : 'connecting',
        model: targetModel,
        message: switchedFrom
          ? `Beralih otomatis ke ${targetModel}...`
          : `Menghubungkan ke ${targetModel}...`,
      });

      const stream = await withTimeout(
        ai.interactions.create(params as any) as unknown as Promise<AsyncIterable<any>>,
        TTFT_TIMEOUT_MS,
        'TTFT_TIMEOUT'
      );

      const iterator = stream[Symbol.asyncIterator]();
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
              sendEvent({
                type: 'model_switched',
                fromModel: switchedFrom,
                toModel: targetModel,
              });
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

      return receivedFirstToken;
    };

    const runLegacyStream = async (
      targetModel: string,
      enableSearch: boolean,
      switchedFrom?: string
    ): Promise<boolean> => {
      const startTime = Date.now();
      const configObj: Record<string, unknown> = {
        maxOutputTokens: useDeepReasoning ? 4096 : 2048,
        temperature: Number(temperature),
        topP: Number(topP),
      };
      if (systemInstruction && String(systemInstruction).trim()) {
        configObj.systemInstruction = String(systemInstruction).trim();
      }
      if (enableSearch) {
        configObj.tools = [{ googleSearch: {} }];
      }

      sendEvent({
        type: 'status',
        phase: switchedFrom ? 'switching' : 'connecting',
        model: targetModel,
        message: switchedFrom
          ? `Beralih otomatis ke ${targetModel}...`
          : `Menghubungkan ke ${targetModel}...`,
      });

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

        if (nextStep.done) break;

        const c = nextStep.value as GenerateContentResponse;
        const textChunk = c.text;
        if (textChunk) {
          if (!receivedFirstToken) {
            receivedFirstToken = true;
            if (switchedFrom) {
              sendEvent({
                type: 'model_switched',
                fromModel: switchedFrom,
                toModel: targetModel,
              });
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

      return receivedFirstToken;
    };

    const runStreamWithModel = async (
      targetModel: string,
      enableSearch: boolean,
      switchedFrom?: string
    ): Promise<boolean> => {
      if (shouldPreferLegacyGenerate(targetModel)) {
        return runLegacyStream(targetModel, enableSearch, switchedFrom);
      }
      return runInteractionsStream(targetModel, enableSearch, switchedFrom);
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

        // If search grounding caused a 400 on primary model, retry same model without search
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
}
