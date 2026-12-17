import React, { useState, useRef, useEffect, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  Plus,
  X,
  ChevronDown,
  Trash2,
  Edit3,
  Send,
  Paperclip,
  Globe,
  Sliders,
  Code2,
  AlertTriangle,
  Zap,
  RotateCcw,
  FileDown,
  FileUp,
  Copy,
  Check,
  Square,
  BookOpen,
  ImagePlus,
  Camera,
  Brain,
  Palette,
  FileText,
  FileSpreadsheet,
  RefreshCw,
  ArrowDown,
  Server,
  Cpu,
  HardDrive,
  Download,
  Mic,
  MicOff,
  ScanLine,
} from 'lucide-react';
import { parseDocumentFile } from '../utils/documentParser';
import {
  AI_MODELS,
  AIModelOption,
  AIProviderType,
  BUILT_IN_ROLES,
  Role,
  ChatThread,
  ChatMessage,
  ChatImageAttachment,
  ChatFileAttachment,
  AIServerConfig,
  MAX_RECENT_MESSAGES,
  StreamStatusEvent,
  executeChatStream,
  fetchLiveGeminiModels,
  summarizeConversationHistory,
  parseRoleMarkdownFile,
  roleToMarkdown,
  extractCodeArtifact,
  DetectedArtifact,
  detectLocalModels,
  loadLocalModel,
  pullLocalModel,
  DetectedLocalModel,
  formatModelBytes,
  normalizeLocalEndpoint,
} from '../utils/aiEngine';
import {
  estimateTokens,
  classifyQueryIntent,
  buildSmartRagAndPreCalcContext,
  getCachedAIResponse,
  setCachedAIResponse,
  compressImageFileToBase64,
  extractSpecsFromText,
  DetectedSpecAction,
} from '../utils/contextSniffer';
import {
  analyzePoAttachments,
  formatPoReportForAiPrompt,
  PoValidationReport,
} from '../utils/poAnalyzer';
import { triggerHaptic } from '../utils/hapticsAndImport';
import {
  PricingCalculationResult,
  PricingInput,
  CustomerDiscountItem,
  formatRupiah,
} from '../utils/pricingEngine';
import { RichMessageContent } from './RichMessageContent';
import { PoValidationCard } from './PoValidationCard';
import type { BatchRowItem } from './BatchCalculator';

interface AIChatWorkspaceProps {
  activeCalculation: PricingCalculationResult;
  customers: CustomerDiscountItem[];
  selectedCustomerId: string | null;
  activeThread: ChatThread;
  onUpdateThread: (updater: (thread: ChatThread) => ChatThread) => void;
  onApplySpecToCalculator?: (spec: Partial<PricingInput>, customerId?: string | null, title?: string) => void;
  onApplyPoToBatch?: (items: BatchRowItem[], customerId?: string | null) => void;
}

const STORAGE_KEY_AI_ROLES = 'mypak_ai_roles_v2';
const STORAGE_KEY_AI_SERVER = 'mypak_ai_server_config_v1';

export const AIChatWorkspace: React.FC<AIChatWorkspaceProps> = ({
  activeCalculation,
  customers,
  selectedCustomerId,
  activeThread,
  onUpdateThread,
  onApplySpecToCalculator,
  onApplyPoToBatch,
}) => {
  // 1. Model & Provider State
  const [selectedModelId, setSelectedModelId] = useState<string>('gemini-3.5-flash-lite');
  const [modelPopoverOpen, setModelPopoverOpen] = useState<boolean>(false);
  const [providerTab, setProviderTab] = useState<AIProviderType>('gemini');

  // 2. Roles Library State (Auto-syncs built-in roles with latest definitions while keeping custom roles)
  const [roles, setRoles] = useState<Role[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_AI_ROLES);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const builtInIds = new Set(BUILT_IN_ROLES.map((r) => r.id));
          const customRoles = parsed.filter((r: Role) => !builtInIds.has(r.id));
          return [...BUILT_IN_ROLES, ...customRoles];
        }
      }
    } catch {
      // Fallback
    }
    return BUILT_IN_ROLES;
  });
  const [activeRoleId, setActiveRoleId] = useState<string>('corrugator-pricing-expert');
  const [isRoleModalOpen, setIsRoleModalOpen] = useState<boolean>(false);
  const [editingRole, setEditingRole] = useState<Role | null>(null);
  const [roleFormName, setRoleFormName] = useState('');
  const [roleFormDesc, setRoleFormDesc] = useState('');
  const [roleFormCategory, setRoleFormCategory] = useState<Role['category']>('analysis');
  const [roleFormTemp, setRoleFormTemp] = useState<number>(0.2);
  const [roleFormPrompt, setRoleFormPrompt] = useState('');

  // 3. Server & Engine Parameters State
  const [serverModalOpen, setServerModalOpen] = useState<boolean>(false);
  const [serverConfig, setServerConfig] = useState<AIServerConfig>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_AI_SERVER);
      if (raw) return JSON.parse(raw);
    } catch {
      // Ignore
    }
    return {
      localEndpoint: 'http://localhost:1234',
      qwenEndpoint: 'https://openrouter.ai/api/v1/chat/completions',
      autoFallback: true,
    };
  });
  const [temperature, setTemperature] = useState<number>(0.2);
  const [contextWindow, setContextWindow] = useState<number>(8192);
  const [useSearchGrounding, setUseSearchGrounding] = useState<boolean>(false);
  const [useDeepReasoning, setUseDeepReasoning] = useState<boolean>(false);
  const [useCanvasMode, setUseCanvasMode] = useState<boolean>(false);

  // Local Model Detection & Auto-Load State
  const [isDetectingModels, setIsDetectingModels] = useState<boolean>(false);
  const [detectionStatus, setDetectionStatus] = useState<string | null>(null);
  const [isLoadingLocalModel, setIsLoadingLocalModel] = useState<boolean>(false);
  const [loadingLocalModelId, setLoadingLocalModelId] = useState<string | null>(null);
  const [modelLoadBanner, setModelLoadBanner] = useState<{
    active: boolean;
    message: string;
    isError?: boolean;
  }>({ active: false, message: '' });
  const [isPullingModel, setIsPullingModel] = useState<boolean>(false);
  const [pullModelInput, setPullModelInput] = useState<string>('');
  const [pullModelStatus, setPullModelStatus] = useState<string>('');
  const [manualModelInput, setManualModelInput] = useState<string>('');

  // 4. Input, Attachments, Plus Menu & Camera State
  const [inputText, setInputText] = useState<string>('');
  const [attachedImages, setAttachedImages] = useState<ChatImageAttachment[]>([]);
  const [attachedFiles, setAttachedFiles] = useState<ChatFileAttachment[]>([]);
  const [plusMenuOpen, setPlusMenuOpen] = useState<boolean>(false);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);

  // Voice to Text / Microphone State
  const [isListening, setIsListening] = useState<boolean>(false);
  const [voiceLang, setVoiceLang] = useState<'id-ID' | 'en-US'>('id-ID');
  const [voiceInterim, setVoiceInterim] = useState<string>('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const speechRecognitionRef = useRef<any>(null);
  const voiceBaseTextRef = useRef<string>('');

  // Live Camera Modal State
  const [cameraModalOpen, setCameraModalOpen] = useState<boolean>(false);
  const [cameraFacingMode, setCameraFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [liveStreamStatus, setLiveStreamStatus] = useState<StreamStatusEvent | null>(null);
  const [streamElapsedSec, setStreamElapsedSec] = useState<number>(0);
  const [isRefreshingGeminiModels, setIsRefreshingGeminiModels] = useState<boolean>(false);
  const [rateLimitBanner, setRateLimitBanner] = useState<{
    active: boolean;
    failedModel: string;
  }>({ active: false, failedModel: '' });

  // 5. Live Artifact Panel State
  const [activeArtifact, setActiveArtifact] = useState<DetectedArtifact | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesScrollContainerRef = useRef<HTMLDivElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const userScrolledUpRef = useRef<boolean>(false);
  const [showScrollToBottomBtn, setShowScrollToBottomBtn] = useState<boolean>(false);
  const fileAttachInputRef = useRef<HTMLInputElement>(null);
  const galleryAttachInputRef = useRef<HTMLInputElement>(null);
  const cameraNativeInputRef = useRef<HTMLInputElement>(null);
  const poScanInputRef = useRef<HTMLInputElement>(null);
  const roleImportInputRef = useRef<HTMLInputElement>(null);

  // Live streaming elapsed timer (tracks seconds against 13s TTFT budget)
  useEffect(() => {
    if (!isStreaming) {
      setStreamElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setStreamElapsedSec((Date.now() - startedAt) / 1000);
    }, 100);
    return () => window.clearInterval(timer);
  }, [isStreaming]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_AI_ROLES, JSON.stringify(roles));
    } catch {
      // Ignore
    }
  }, [roles]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_AI_SERVER, JSON.stringify(serverConfig));
    } catch {
      // Ignore
    }
  }, [serverConfig]);

  // Gabungkan model statis dengan model Live Gemini & seluruh model lokal yang terdeteksi
  const allAvailableModels = useMemo<AIModelOption[]>(() => {
    const baseNonLocal = AI_MODELS.filter((m) => m.provider !== 'local');
    const existingIds = new Set(baseNonLocal.map((m) => m.id));
    const extraGemini: AIModelOption[] = (serverConfig.liveGeminiModels || [])
      .filter(
        (m) =>
          !existingIds.has(m.id) &&
          m.id !== 'gemini-2.5-flash-lite' &&
          !m.id.includes('flash-image')
      )
      .map((m) => ({
        id: m.id,
        name: m.name || m.id,
        provider: 'gemini' as const,
        badge: m.badge || 'Gemini Live',
        description: '',
      }));
    const nonLocal: AIModelOption[] = [...baseNonLocal, ...extraGemini];

    const localDetected = (serverConfig.detectedLocalModels || []).map((dm) => ({
      id: dm.id,
      name: dm.name || dm.id,
      provider: 'local' as const,
      badge: dm.isLoaded
        ? '🟢 VRAM Aktif'
        : dm.parameterSize
        ? `${dm.parameterSize} · Di Disk`
        : 'Local Server',
      description: '',
      isLoaded: dm.isLoaded,
      sizeFormatted: dm.sizeFormatted,
      parameterSize: dm.parameterSize,
      quantization: dm.quantization,
      family: dm.family,
    }));

    if (localDetected.length > 0) {
      return [...nonLocal, ...localDetected];
    }

    return [
      ...nonLocal,
      {
        id: 'local-model',
        name: 'LM Studio / Ollama Local',
        provider: 'local',
        badge: 'Local Server',
        description: '',
      },
    ];
  }, [
    serverConfig.detectedLocalModels,
    serverConfig.localEndpoint,
    serverConfig.liveGeminiModels,
  ]);

  const activeModelObj: AIModelOption =
    allAvailableModels.find((m) => m.id === selectedModelId) ||
    allAvailableModels[0];
  const activeRoleObj: Role =
    roles.find((r) => r.id === activeRoleId) || roles[0] || BUILT_IN_ROLES[0];

  // Handler: Refresh Live daftar model Google Gemini dari API server
  const handleRefreshGeminiModels = async () => {
    if (isRefreshingGeminiModels) return;
    triggerHaptic('light');
    setIsRefreshingGeminiModels(true);
    try {
      const liveModels = await fetchLiveGeminiModels();
      if (liveModels.length > 0) {
        setServerConfig((prev) => ({
          ...prev,
          liveGeminiModels: liveModels,
          lastGeminiRefreshAt: Date.now(),
        }));
      }
    } finally {
      setIsRefreshingGeminiModels(false);
    }
  };

  // Handler: Deteksi model dari server lokal (Ollama / LM Studio / Cloudflare Tunnel)
  const handleDetectLocalModels = async (endpointToTest?: string) => {
    const rawTarget =
      endpointToTest || serverConfig.localEndpoint || 'https://api.vinns.my.id';
    const targetEndpoint = normalizeLocalEndpoint(rawTarget);
    setIsDetectingModels(true);
    setDetectionStatus(`Memindai ${targetEndpoint} dan mendeteksi model...`);
    try {
      const result = await detectLocalModels(targetEndpoint);
      if (result.connected && result.models.length > 0) {
        setServerConfig((prev) => ({
          ...prev,
          localEndpoint: targetEndpoint,
          detectedLocalModels: result.models,
          lastDetectedAt: Date.now(),
          lastServerType: result.serverType,
        }));
        setDetectionStatus(
          `Terhubung ke ${result.serverType.toUpperCase()} (${result.models.length} model terdeteksi, ${
            result.loadedModelIds.length
          } aktif di VRAM · ${result.latencyMs || 0}ms)`
        );

        if (providerTab === 'local' || selectedModelId === 'local-model') {
          const preferred =
            result.models.find((m) => m.isLoaded) || result.models[0];
          if (preferred) {
            setSelectedModelId(preferred.id);
          }
        }
      } else if (result.connected) {
        setDetectionStatus(
          `Terhubung ke ${result.serverType.toUpperCase()}, namun belum ada model yang terpasang di server.`
        );
        setServerConfig((prev) => ({
          ...prev,
          localEndpoint: targetEndpoint,
          detectedLocalModels: [],
          lastDetectedAt: Date.now(),
          lastServerType: result.serverType,
        }));
      } else {
        setDetectionStatus(
          result.error ||
            `Server lokal tidak merespons di ${targetEndpoint}. Pastikan aplikasi sudah berjalan.`
        );
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setDetectionStatus(`Gagal mendeteksi: ${msg}`);
    } finally {
      setIsDetectingModels(false);
    }
  };

  // Handler: Pilih model (dengan auto-load otomatis ke VRAM jika model lokal belum aktif)
  const handleSelectModel = async (model: AIModelOption) => {
    triggerHaptic('light');
    setSelectedModelId(model.id);

    if (model.provider === 'local') {
      const autoLoad = serverConfig.autoLoadOnSelect !== false; // default true
      const localModel = serverConfig.detectedLocalModels?.find(
        (m) => m.id === model.id
      );

      // Jika auto-load aktif dan model belum aktif di VRAM
      if (autoLoad && localModel && !localModel.isLoaded) {
        setIsLoadingLocalModel(true);
        setLoadingLocalModelId(model.id);
        setModelLoadBanner({
          active: true,
          message: `Sedang memuat ${model.id} ke VRAM server lokal...`,
          isError: false,
        });

        try {
          const res = await loadLocalModel(
            serverConfig.localEndpoint,
            model.id
          );
          if (res.success) {
            setServerConfig((prev) => ({
              ...prev,
              detectedLocalModels: (prev.detectedLocalModels || []).map((m) =>
                m.id === model.id
                  ? { ...m, isLoaded: true, badge: '🟢 VRAM Aktif' }
                  : m
              ),
            }));
            setModelLoadBanner({
              active: true,
              message: `Model ${model.id} berhasil dimuat ke VRAM! Siap inferensi.`,
              isError: false,
            });
            setTimeout(() => {
              setModelLoadBanner((prev) =>
                prev.message.includes('berhasil')
                  ? { active: false, message: '' }
                  : prev
              );
            }, 3500);
          } else {
            setModelLoadBanner({
              active: true,
              message: `Peringatan: ${res.message || 'Gagal memuat model'}`,
              isError: true,
            });
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          setModelLoadBanner({
            active: true,
            message: `Gagal memuat ${model.id}: ${msg}`,
            isError: true,
          });
        } finally {
          setIsLoadingLocalModel(false);
          setLoadingLocalModelId(null);
        }
      }
    }
  };

  // Handler: Muat model tertentu secara manual
  const handleLoadSpecificModel = async (modelId: string) => {
    setIsLoadingLocalModel(true);
    setLoadingLocalModelId(modelId);
    setModelLoadBanner({
      active: true,
      message: `Sedang memuat ${modelId} ke VRAM server lokal...`,
      isError: false,
    });

    try {
      const res = await loadLocalModel(serverConfig.localEndpoint, modelId);
      if (res.success) {
        setServerConfig((prev) => ({
          ...prev,
          detectedLocalModels: (prev.detectedLocalModels || []).map((m) =>
            m.id === modelId
              ? { ...m, isLoaded: true, badge: '🟢 VRAM Aktif' }
              : m
          ),
        }));
        setModelLoadBanner({
          active: true,
          message: `Model ${modelId} berhasil dimuat ke VRAM!`,
          isError: false,
        });
        setTimeout(() => {
          setModelLoadBanner((prev) =>
            prev.message.includes('berhasil')
              ? { active: false, message: '' }
              : prev
          );
        }, 3500);
      } else {
        setModelLoadBanner({
          active: true,
          message: `Peringatan: ${res.message}`,
          isError: true,
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setModelLoadBanner({
        active: true,
        message: `Gagal memuat ${modelId}: ${msg}`,
        isError: true,
      });
    } finally {
      setIsLoadingLocalModel(false);
      setLoadingLocalModelId(null);
    }
  };

  // Handler: Tarik (pull) model baru di server Ollama
  const handlePullModel = async () => {
    if (!pullModelInput.trim()) return;
    const modelToPull = pullModelInput.trim();
    setIsPullingModel(true);
    setPullModelStatus(`Sedang menarik model "${modelToPull}" ke Ollama... Mohon tunggu.`);
    try {
      const res = await pullLocalModel(serverConfig.localEndpoint, modelToPull);
      if (res.success) {
        setPullModelStatus(`Model "${modelToPull}" berhasil ditarik!`);
        setPullModelInput('');
        await handleDetectLocalModels();
      } else {
        setPullModelStatus(`Gagal menarik model: ${res.message}`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setPullModelStatus(`Error: ${msg}`);
    } finally {
      setIsPullingModel(false);
    }
  };

  // Auto-detect model lokal saat tab 'local' dibuka pertama kali jika belum ada model tersimpan
  useEffect(() => {
    if (
      providerTab === 'local' &&
      (!serverConfig.detectedLocalModels ||
        serverConfig.detectedLocalModels.length === 0) &&
      !isDetectingModels
    ) {
      handleDetectLocalModels();
    }
  }, [providerTab]);

  // Active customer reference (synced with Kalkulator Utama & Multi-Item)
  const activeCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  // Snapshot of the active calculator state for zero-hallucination grounding
  const calculatorSnapshot = useMemo(() => {
    if (!activeCalculation.success) {
      return `Invalid Input (${activeCalculation.errorMessage || 'Error'})`;
    }
    const modSign = activeCalculation.totalAdditiveModifierPercent > 0 ? '+' : '';
    const multLabel = activeCalculation.input.customerSpecial275EfOverrideActive
      ? '0% [Override 275/EF Customer Aktif]'
      : `+${activeCalculation.totalMultiplierPercent}%`;
    const pcsPart =
      activeCalculation.hargaPerSheetRp !== undefined && activeCalculation.areaPerSheetM2
        ? `, Uk=${activeCalculation.input.sheetLengthMm}x${activeCalculation.input.sheetWidthMm}mm (${activeCalculation.areaPerSheetM2.toFixed(5)} M²), Harga/Pcs=${formatRupiah(activeCalculation.hargaPerSheetRp)}`
        : '';
    const moqPart =
      activeCalculation.moqResult && activeCalculation.moqResult.roundedMoq > 0
        ? `, MOQ=${activeCalculation.moqResult.roundedMoq.toLocaleString('id-ID')} pcs (${activeCalculation.moqResult.out} Out)`
        : '';
    const weightPart =
      activeCalculation.weightResult && activeCalculation.weightResult.totalGsm > 0
        ? `, GSM=${activeCalculation.weightResult.totalGsm.toLocaleString('id-ID', { maximumFractionDigits: 2 })} g/m², Berat/Pcs=${activeCalculation.weightResult.beratPerPcsGram.toLocaleString('id-ID', { maximumFractionDigits: 2 })}g, Rp/Kg=Rp ${activeCalculation.weightResult.rpPerKg.toLocaleString('id-ID')}`
        : '';
    const custPart = activeCustomer
      ? `Customer=${activeCustomer.name} (${activeCustomer.tier})`
      : 'Customer=Manual';

    return `${custPart}, Spek=${activeCalculation.inputSubstanceString} (${activeCalculation.input.flute}), Acuan=#${activeCalculation.baseRowNo} ${activeCalculation.mappedReferenceSubstance} (${formatRupiah(
      activeCalculation.basePrice
    )}), VBase=${formatRupiah(
      activeCalculation.virtualBase
    )}, TotalMod=${modSign}${activeCalculation.totalAdditiveModifierPercent}% (Diskon/Margin=${
      activeCalculation.marginPercent
    }% + Mult275/EF=${multLabel} - Downgrade=${
      activeCalculation.totalDowngradePercent
    }%), Decimal=${activeCalculation.hargaFinalMentah.toFixed(
      2
    )}, Harga/M2=${formatRupiah(activeCalculation.hargaBersihPerM2)}${pcsPart}${moqPart}${weightPart}`;
  }, [activeCalculation, activeCustomer]);

  // Estimate current token usage
  const estimatedActiveTokens = useMemo(() => {
    const msgTokens = (activeThread?.messages || []).reduce(
      (acc, m) => acc + estimateTokens(m.content) + (m.images?.length ? 300 : 0),
      0
    );
    const sysTokens = estimateTokens(activeRoleObj?.prompt || '');
    const draftTokens = estimateTokens(inputText);
    return msgTokens + sysTokens + draftTokens;
  }, [activeThread, activeRoleObj, inputText]);

  const scrollToBottom = (smooth = true, force = false) => {
    const container = messagesScrollContainerRef.current;
    if (!container) return;
    if (force) {
      userScrolledUpRef.current = false;
      setShowScrollToBottomBtn(false);
    }
    if (!force && userScrolledUpRef.current) return;

    const targetTop = container.scrollHeight - container.clientHeight;
    if (targetTop <= 0) return;

    if (smooth) {
      container.scrollTo({
        top: targetTop,
        behavior: 'smooth',
      });
    } else {
      // Immersive 120Hz camera-follow: smoothly glides down and locks to the newest generated line
      const distance = targetTop - container.scrollTop;
      if (distance > 0.5) {
        if (distance > 260) {
          container.scrollTop = targetTop - 40;
        } else {
          container.scrollTop += Math.max(4, distance * 0.48);
        }
      }
    }
  };

  // Only pause auto-follow when the user physically scrolls UP with mouse wheel or touch
  const handleUserWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const container = messagesScrollContainerRef.current;
    if (!container) return;
    if (e.deltaY < -4) {
      userScrolledUpRef.current = true;
      setShowScrollToBottomBtn(true);
    } else if (e.deltaY > 4) {
      const distanceFromBottom =
        container.scrollHeight - container.scrollTop - container.clientHeight;
      if (distanceFromBottom < 80) {
        userScrolledUpRef.current = false;
        setShowScrollToBottomBtn(false);
      }
    }
  };

  const handleMessagesScroll = () => {
    const container = messagesScrollContainerRef.current;
    if (!container) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;

    // While streaming, never let layout expansion falsely trigger userScrolledUpRef
    if (!isStreaming) {
      const isUp = distanceFromBottom > 120;
      userScrolledUpRef.current = isUp;
      setShowScrollToBottomBtn(isUp);
    } else if (distanceFromBottom < 45 && userScrolledUpRef.current) {
      userScrolledUpRef.current = false;
      setShowScrollToBottomBtn(false);
    }
  };

  const lastMessage = activeThread?.messages[activeThread.messages.length - 1];
  const lastMessageContentLen = lastMessage?.content?.length || 0;
  const lastMessageReasoningLen = lastMessage?.reasoning?.length || 0;

  // Scroll smoothly when switching thread or adding a new message
  useEffect(() => {
    userScrolledUpRef.current = false;
    setShowScrollToBottomBtn(false);
    const id = requestAnimationFrame(() => scrollToBottom(true, true));
    return () => cancelAnimationFrame(id);
  }, [activeThread?.id, activeThread?.messages.length]);

  // Continuously follow the typing output in real time as content grows
  useEffect(() => {
    if (isStreaming && !userScrolledUpRef.current) {
      scrollToBottom(false, false);
    }
  }, [lastMessageContentLen, lastMessageReasoningLen, isStreaming]);

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  // Universal File, Document & Photo Processor (Excel, Word, PDF, CSV, Text, Gallery, Camera, Drag & Drop)
  const processIncomingFiles = (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    triggerHaptic('light');

    files.forEach((file) => {
      // 1. Image / Photo from Gallery or Camera -> Auto-Resize & Crisp PO Compression (1400px / 0.84)
      if (file.type.startsWith('image/')) {
        compressImageFileToBase64(file, 1400, 0.84)
          .then((compressed) => {
            if (compressed.base64Data) {
              setAttachedImages((prev) => [
                ...prev,
                {
                  id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  name: file.name,
                  mimeType: compressed.mimeType,
                  data: compressed.base64Data,
                  previewUrl: compressed.previewUrl,
                },
              ]);
            }
          })
          .catch(() => {
            // Ignore
          });
        return;
      }

      // 2. Documents: Excel (.xlsx, .xls), Word (.docx, .doc), PDF (.pdf), CSV, Text, Code
      parseDocumentFile(file)
        .then((parsed) => {
          setAttachedFiles((prev) => [
            ...prev,
            {
              id: parsed.id,
              name: parsed.name,
              ext: parsed.ext,
              sizeLabel: parsed.sizeLabel,
              textContent: parsed.textContent,
              base64Data: parsed.base64Data,
              mimeType: parsed.mimeType,
              summary: parsed.summary,
            },
          ]);
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : String(err);
          const ext = file.name.split('.').pop()?.toLowerCase() || 'txt';
          setAttachedFiles((prev) => [
            ...prev,
            {
              id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: file.name,
              ext,
              sizeLabel: formatFileSize(file.size),
              textContent: `Dokumen "${file.name}" terlampir (${msg}).`,
            },
          ]);
        });
    });
  };

  // Voice to Text / Microphone Recognition Handlers (Web Speech API)
  const stopVoiceListening = () => {
    if (speechRecognitionRef.current) {
      try {
        speechRecognitionRef.current.stop();
      } catch {
        // Ignore
      }
      speechRecognitionRef.current = null;
    }
    setIsListening(false);
    setVoiceInterim('');
  };

  const startVoiceListening = () => {
    stopVoiceListening();
    setVoiceError(null);

    // Simpan teks input saat ini sebagai baseline agar tidak terjadi duplikasi saat dikte
    voiceBaseTextRef.current = inputText.trim();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setVoiceError(
        'Browser ini belum mendukung Web Speech API langsung. Disarankan menggunakan Google Chrome, Microsoft Edge, atau Safari.'
      );
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = voiceLang;

      recognition.onstart = () => {
        setIsListening(true);
        triggerHaptic('light');
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      recognition.onresult = (event: any) => {
        let allFinalText = '';
        let allInterimText = '';

        // Hitung transcript dari indeks 0 hingga akhir untuk mencegah bug duplikasi kata pada Android/Webkit
        for (let i = 0; i < event.results.length; ++i) {
          const res = event.results[i];
          const transcript = (res[0]?.transcript || '').trim();
          if (!transcript) continue;

          if (res.isFinal) {
            allFinalText += (allFinalText ? ' ' : '') + transcript;
          } else {
            allInterimText += (allInterimText ? ' ' : '') + transcript;
          }
        }

        const base = voiceBaseTextRef.current;
        const spoken = [allFinalText, allInterimText].filter(Boolean).join(' ').trim();
        const fullMessage = base ? `${base} ${spoken}` : spoken;

        setInputText(fullMessage);
        setVoiceInterim(allInterimText || allFinalText || '');
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      recognition.onerror = (event: any) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setVoiceError('Izin mikrofon tidak diberikan. Silakan izinkan akses mikrofon di pengaturan browser Anda.');
        } else if (event.error !== 'no-speech') {
          setVoiceError(`Error mikrofon: ${event.error}`);
        }
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
        setVoiceInterim('');
      };

      speechRecognitionRef.current = recognition;
      recognition.start();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setVoiceError(`Gagal mengaktifkan mikrofon: ${msg}`);
      setIsListening(false);
    }
  };

  const toggleVoiceListening = () => {
    if (isListening) {
      stopVoiceListening();
    } else {
      startVoiceListening();
    }
  };

  // File & Image Attachment Handler
  const handleAttachmentUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processIncomingFiles(e.target.files);
    }
    e.target.value = '';
  };

  // Dedicated 1-Click Scan PO Upload Handler (Foto / PDF / Excel / Word -> auto-analyze & validate)
  const handleScanPoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';

    triggerHaptic('medium');
    setPlusMenuOpen(false);

    const newImages: ChatImageAttachment[] = [];
    const newFiles: ChatFileAttachment[] = [];

    for (const file of files) {
      if (file.type.startsWith('image/')) {
        try {
          const compressed = await compressImageFileToBase64(file, 1400, 0.84);
          if (compressed.base64Data) {
            newImages.push({
              id: `po-img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: file.name,
              mimeType: compressed.mimeType,
              data: compressed.base64Data,
              previewUrl: compressed.previewUrl,
            });
          }
        } catch {
          // Ignore single image failure
        }
      } else {
        try {
          const parsed = await parseDocumentFile(file);
          newFiles.push({
            id: parsed.id,
            name: parsed.name,
            ext: parsed.ext,
            sizeLabel: parsed.sizeLabel,
            textContent: parsed.textContent,
            base64Data: parsed.base64Data,
            mimeType: parsed.mimeType,
            summary: parsed.summary,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const ext = file.name.split('.').pop()?.toLowerCase() || 'txt';
          newFiles.push({
            id: `po-file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            ext,
            sizeLabel: formatFileSize(file.size),
            textContent: `Dokumen PO "${file.name}" terlampir (${msg}).`,
          });
        }
      }
    }

    if (newImages.length > 0 || newFiles.length > 0) {
      const promptNote =
        inputText.trim() ||
        'Tolong scan & validasi dokumen PO terlampir, cocokkan customer dan bandingkan harga dengan sistem MYPAK.';
      await handleSendMessage(promptNote, undefined, newImages, newFiles);
    }
  };

  // Live Camera Modal Lifecycle
  const stopCameraStream = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
  };

  const startCameraStream = async (facing: 'environment' | 'user') => {
    stopCameraStream();
    setCameraError(null);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Browser tidak mendukung akses kamera langsung.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      cameraStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err: unknown) {
      setCameraError(
        err instanceof Error
          ? err.message
          : 'Tidak dapat mengakses kamera. Gunakan tombol Kamera Perangkat di bawah.'
      );
    }
  };

  const handleOpenCameraModal = () => {
    setPlusMenuOpen(false);
    setCameraModalOpen(true);
    setTimeout(() => {
      startCameraStream(cameraFacingMode);
    }, 80);
  };

  const handleCloseCameraModal = () => {
    stopCameraStream();
    setCameraModalOpen(false);
  };

  const handleSwitchCameraFacing = () => {
    const nextFacing = cameraFacingMode === 'environment' ? 'user' : 'environment';
    setCameraFacingMode(nextFacing);
    startCameraStream(nextFacing);
  };

  const handleCaptureCameraPhoto = () => {
    const videoEl = videoRef.current;
    if (!videoEl || !videoEl.videoWidth) return;
    triggerHaptic('success');

    const maxDim = 1280;
    let width = videoEl.videoWidth;
    let height = videoEl.videoHeight;
    if (width > maxDim || height > maxDim) {
      if (width >= height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx !== -1) {
      setAttachedImages((prev) => [
        ...prev,
        {
          id: `cam-${Date.now()}`,
          name: `camera-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.jpg`,
          mimeType: 'image/jpeg',
          data: dataUrl.slice(commaIdx + 1),
          previewUrl: dataUrl,
        },
      ]);
    }
    handleCloseCameraModal();
  };

  // Clipboard Paste Image Support (with Smart Compression)
  const handleTextareaPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const blob = item.getAsFile();
        if (!blob) continue;

        compressImageFileToBase64(blob, 1280, 0.82)
          .then((compressed) => {
            if (compressed.base64Data) {
              setAttachedImages((prev) => [
                ...prev,
                {
                  id: `paste-${Date.now()}`,
                  name: 'clipboard-screenshot.jpg',
                  mimeType: compressed.mimeType,
                  data: compressed.base64Data,
                  previewUrl: compressed.previewUrl,
                },
              ]);
            }
          })
          .catch(() => {
            // Ignore
          });
      }
    }
  };

  // Send Chat Message Lifecycle
  const handleSendMessage = async (
    overrideText?: string,
    overrideModelId?: string,
    overrideImages?: ChatImageAttachment[],
    overrideFiles?: ChatFileAttachment[]
  ) => {
    if (isListening) {
      stopVoiceListening();
    }
    const textToSend = (overrideText ?? inputText).trim();
    const effectiveImages = overrideImages ?? attachedImages;
    const effectiveFiles = overrideFiles ?? attachedFiles;

    if (
      (!textToSend && effectiveImages.length === 0 && effectiveFiles.length === 0) ||
      isStreaming
    )
      return;

    triggerHaptic('medium');
    setPlusMenuOpen(false);
    setRateLimitBanner({ active: false, failedModel: '' });
    userScrolledUpRef.current = false;
    setShowScrollToBottomBtn(false);

    const targetModelId = overrideModelId || selectedModelId;
    const targetModelObj =
      allAvailableModels.find((m) => m.id === targetModelId) || activeModelObj;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content:
        textToSend ||
        (effectiveImages.length > 0
          ? 'Tolong analisis foto/gambar PO terlampir.'
          : `Tolong analisis file (${effectiveFiles.map((f) => f.name).join(', ')}) terlampir.`),
      images: effectiveImages.length > 0 ? [...effectiveImages] : undefined,
      files: effectiveFiles.length > 0 ? [...effectiveFiles] : undefined,
      createdAt: Date.now(),
    };

    const assistantSlotId = `asst-${Date.now() + 1}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantSlotId,
      role: 'assistant',
      content: '',
      createdAt: Date.now() + 1,
      modelUsed: targetModelObj.id,
      isStreaming: true,
    };

    const updatedHistory = [...(activeThread?.messages || []), userMsg];

    const shouldAutoTitle =
      activeThread.title === 'Percakapan Baru' ||
      activeThread.messages.length <= 1;
    const nextTitle =
      shouldAutoTitle && textToSend
        ? textToSend.replace(/\s+/g, ' ').slice(0, 38)
        : activeThread.title;

    onUpdateThread((t) => ({
      ...t,
      title: nextTitle,
      messages: [...updatedHistory, assistantPlaceholder],
    }));

    if (!overrideText || overrideImages || overrideFiles) {
      setInputText('');
      setAttachedImages([]);
      setAttachedFiles([]);
    }

    const hasAttachments = Boolean(
      (userMsg.images && userMsg.images.length > 0) ||
        (userMsg.files && userMsg.files.length > 0)
    );

    // 1. INSTANT RESPONSE CACHE CHECK (0ms Latency for repeated text-only queries)
    const canUseCache =
      Boolean(textToSend) &&
      !hasAttachments &&
      !useSearchGrounding;
    const cachedHit = canUseCache
      ? getCachedAIResponse(textToSend, calculatorSnapshot, activeRoleObj.id)
      : null;

    if (cachedHit) {
      setIsStreaming(true);
      let idx = 0;
      const fullText = cachedHit.content;
      const tickCached = () => {
        idx = Math.min(fullText.length, idx + 110);
        onUpdateThread((t) => ({
          ...t,
          messages: t.messages.map((m) =>
            m.id === assistantSlotId
              ? {
                  ...m,
                  content: fullText.slice(0, idx),
                  reasoning: cachedHit.reasoning,
                  modelUsed: `${cachedHit.modelUsed} · Instant Cache`,
                  isStreaming: idx < fullText.length,
                }
              : m
          ),
        }));
        if (!userScrolledUpRef.current) {
          scrollToBottom(false, false);
        }
        if (idx < fullText.length) {
          requestAnimationFrame(tickCached);
        } else {
          setIsStreaming(false);
          setLiveStreamStatus(null);
          triggerHaptic('success');
        }
      };
      requestAnimationFrame(tickCached);
      return;
    }

    setIsStreaming(true);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    // 2. LAZY INTENT CLASSIFIER (Hemat 60–80% token untuk chitchat & pertanyaan umum)
    const queryIntent = classifyQueryIntent(userMsg.content, customers, hasAttachments);

    // 3. ROLLING 10-MESSAGE ML MEMORY SUMMARIZER
    let activeRollingSummary = activeThread.rollingSummary || '';
    const prevSummarizedCount = activeThread.summarizedCount || 0;
    const overflowCount = updatedHistory.length - MAX_RECENT_MESSAGES;

    if (overflowCount > prevSummarizedCount && !controller.signal.aborted) {
      setLiveStreamStatus({
        phase: 'summarizing',
        model: 'gemini-3.5-flash-lite',
        message: `Meringkas ${overflowCount - prevSummarizedCount} pesan lama ke memori ringkas...`,
      });
      const sliceToSummarize = updatedHistory.slice(prevSummarizedCount, overflowCount);
      try {
        activeRollingSummary = await summarizeConversationHistory(
          activeRollingSummary,
          sliceToSummarize
        );
        onUpdateThread((t) => ({
          ...t,
          rollingSummary: activeRollingSummary,
          summarizedCount: overflowCount,
        }));
      } catch {
        // Proceed smoothly if summarizer fails
      }
    }

    // 4. NATIVE PO IMAGE / PDF / DOCUMENT ANALYZER & DETERMINISTIC CALCULATOR VALIDATION
    let poReport: PoValidationReport | null = null;
    if (hasAttachments && !controller.signal.aborted) {
      setLiveStreamStatus({
        phase: 'analyzing_po',
        model: 'gemini-3.5-flash-lite',
        message: 'Mengekstrak & memvalidasi harga PO ke kalkulator...',
      });
      try {
        const pdfFile = (userMsg.files || []).find(
          (f) => f.ext === 'pdf' && Boolean(f.base64Data)
        );
        const combinedDocText = (userMsg.files || [])
          .map((f) => f.textContent || '')
          .filter(Boolean)
          .join('\n\n');
        const primarySourceName =
          userMsg.files?.[0]?.name || userMsg.images?.[0]?.name || 'Dokumen PO';

        poReport = await analyzePoAttachments({
          images: userMsg.images?.map((img) => ({
            mimeType: img.mimeType,
            data: img.data,
            name: img.name,
          })),
          pdfBase64: pdfFile?.base64Data,
          documentText: combinedDocText || undefined,
          sourceFileName: primarySourceName,
          userNote: userMsg.content,
          customers,
          selectedCustomerId,
          fallbackMarginPercent: activeCalculation.input.marginPercent,
          defaultFlute: activeCalculation.input.flute,
          signal: controller.signal,
        });

        if (poReport && poReport.items.length > 0) {
          onUpdateThread((t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.id === assistantSlotId ? { ...m, poValidation: poReport! } : m
            ),
          }));
        }
      } catch {
        // Continue to standard streaming response if PO analyzer errors
      }
    }

    if (controller.signal.aborted) {
      setIsStreaming(false);
      setLiveStreamStatus(null);
      return;
    }

    // 5. SMART CONTEXT ROUTER (MINI-RAG) + DETERMINISTIC PRE-CALCULATION + PO REPORT GROUNDING
    const baseDynamicContext = buildSmartRagAndPreCalcContext(
      userMsg.content,
      customers,
      selectedCustomerId,
      activeCalculation.input,
      queryIntent
    );
    const poGroundingBlock = poReport ? formatPoReportForAiPrompt(poReport) : '';
    const smartDynamicContext = [baseDynamicContext, poGroundingBlock]
      .filter(Boolean)
      .join('\n\n');

    setLiveStreamStatus({
      phase: 'connecting',
      model: targetModelObj.id,
      message: `Menghubungkan ke ${targetModelObj.id}...`,
    });

    let targetText = '';
    let displayedText = '';
    let accumulatedReasoning = '';
    let networkStreamDone = false;
    let streamHasError = false;
    let rafId: number | null = null;

    // 120Hz Smooth Real-Time Streaming Typewriter Drain Loop
    const tickSmoothStream = () => {
      if (controller.signal.aborted || streamHasError) {
        if (rafId !== null) cancelAnimationFrame(rafId);
        return;
      }

      if (displayedText.length < targetText.length) {
        const backlog = targetText.length - displayedText.length;
        // Ultra-snappy adaptive step size: instant response feel with zero lag behind network stream
        const step = Math.max(8, Math.min(96, Math.ceil(backlog / 2)));
        displayedText = targetText.slice(0, displayedText.length + step);

        onUpdateThread((t) => ({
          ...t,
          messages: t.messages.map((m) =>
            m.id === assistantSlotId
              ? {
                  ...m,
                  content: displayedText,
                  reasoning: accumulatedReasoning || undefined,
                  isStreaming: true,
                }
              : m
          ),
        }));

        if (!userScrolledUpRef.current) {
          scrollToBottom(false, false);
        }

        rafId = requestAnimationFrame(tickSmoothStream);
      } else if (networkStreamDone) {
        setIsStreaming(false);
        setLiveStreamStatus(null);
        triggerHaptic('success');
        onUpdateThread((t) => ({
          ...t,
          messages: t.messages.map((m) =>
            m.id === assistantSlotId
              ? {
                  ...m,
                  content:
                    targetText ||
                    displayedText ||
                    'Maaf, server sedang sibuk atau koneksi terputus. Silakan klik Kirim sekali lagi.',
                  reasoning: accumulatedReasoning || undefined,
                  isStreaming: false,
                }
              : m
          ),
        }));
        if (!userScrolledUpRef.current) {
          requestAnimationFrame(() => scrollToBottom(false, false));
        }
        rafId = null;
        if (useCanvasMode) {
          const detected = extractCodeArtifact(targetText);
          if (detected) {
            setActiveArtifact(detected);
          }
        }
      } else {
        rafId = requestAnimationFrame(tickSmoothStream);
      }
    };

    rafId = requestAnimationFrame(tickSmoothStream);

    const effectiveTemperature =
      targetModelObj.provider === 'local'
        ? temperature
        : activeRoleObj.temperature ?? 0.2;
    const effectiveContextWindow =
      targetModelObj.provider === 'local' ? contextWindow : 32768;

    const modeDirectives = [
      useDeepReasoning
        ? '\n[DEEP RESEARCH & REASONING MODE ACTIVE]\nBerikan analisis mendalam secara sistematis dan bertahap (step-by-step), validasi setiap rumus dan asumsi matematika secara menyeluruh, serta sertakan tabel perbandingan jika relevan.'
        : '',
      useCanvasMode
        ? '\n[CANVAS & INTERACTIVE CODE PREVIEW ACTIVE]\nSertakan blok kode interaktif (```html atau ```svg atau ```chart) yang bersih agar dapat langsung dirender secara visual di panel Canvas Workspace.'
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    await executeChatStream(
      targetModelObj.provider,
      serverConfig,
      targetModelObj.id,
      updatedHistory,
      {
        temperature: effectiveTemperature,
        topP: 0.95,
        contextWindow: effectiveContextWindow,
        systemPrompt: `${activeRoleObj.prompt}${modeDirectives}`,
        activeRolePrompt: `${activeRoleObj.prompt}${modeDirectives}`,
        activeCalculatorSnapshot: calculatorSnapshot,
        customerDatabaseSnapshot: smartDynamicContext,
        useSearchGrounding,
        useDeepReasoning,
        autoFallback: serverConfig.autoFallback !== false,
        intent: queryIntent,
        rollingSummary: activeRollingSummary || undefined,
      },
      controller.signal,
      {
        onStatus: (statusEvent) => {
          setLiveStreamStatus(statusEvent);
        },
        onModelSwitched: (_fromModel, toModel) => {
          // Only tag the assistant message badge; keep the user's preferred selectedModelId intact
          onUpdateThread((t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.id === assistantSlotId
                ? {
                    ...m,
                    modelUsed: `${toModel} (Auto-Fallback)`,
                  }
                : m
            ),
          }));
        },
        onChunk: (textDelta, reasoningDelta) => {
          const wasEmpty = targetText.length === 0;
          if (textDelta) targetText += textDelta;
          if (reasoningDelta) accumulatedReasoning += reasoningDelta;

          if (wasEmpty && targetText.length > 0) {
            setLiveStreamStatus((prev) => ({
              phase: 'streaming',
              model: prev?.model || targetModelObj.id,
              message: `Menulis jawaban (${prev?.model || targetModelObj.id})...`,
            }));
            displayedText = targetText.slice(0, Math.min(48, targetText.length));
            onUpdateThread((t) => ({
              ...t,
              messages: t.messages.map((m) =>
                m.id === assistantSlotId
                  ? {
                      ...m,
                      content: displayedText,
                      reasoning: accumulatedReasoning || undefined,
                      isStreaming: true,
                    }
                  : m
              ),
            }));
          }
        },
        onComplete: () => {
          networkStreamDone = true;
          if (canUseCache && targetText.length > 20) {
            setCachedAIResponse(textToSend, calculatorSnapshot, activeRoleObj.id, {
              content: targetText,
              reasoning: accumulatedReasoning || undefined,
              modelUsed: targetModelObj.id,
            });
          }
          if (controller.signal.aborted || targetText.length === 0) {
            if (rafId !== null) cancelAnimationFrame(rafId);
            setIsStreaming(false);
            setLiveStreamStatus(null);
            onUpdateThread((t) => ({
              ...t,
              messages: t.messages.map((m) =>
                m.id === assistantSlotId
                  ? {
                      ...m,
                      content:
                        displayedText ||
                        targetText ||
                        (poReport
                          ? 'Hasil validasi PO sudah ditampilkan pada kartu di atas.'
                          : 'Maaf, server sedang antrean penuh. Silakan kirim ulang pesan Anda.'),
                      isStreaming: false,
                    }
                  : m
              ),
            }));
          } else {
            // Fast settle timer in case requestAnimationFrame is throttled by background tab
            setTimeout(() => {
              if (rafId !== null) cancelAnimationFrame(rafId);
              setIsStreaming(false);
              setLiveStreamStatus(null);
              onUpdateThread((t) => ({
                ...t,
                messages: t.messages.map((m) =>
                  m.id === assistantSlotId
                    ? {
                        ...m,
                        content: targetText,
                        reasoning: accumulatedReasoning || undefined,
                        isStreaming: false,
                      }
                    : m
                ),
              }));
              if (!userScrolledUpRef.current) {
                scrollToBottom(false, false);
              }
            }, 120);
          }
        },
        onError: (err) => {
          streamHasError = true;
          if (rafId !== null) cancelAnimationFrame(rafId);
          setIsStreaming(false);
          setLiveStreamStatus(null);
          if (err.isRateLimit) {
            setRateLimitBanner({
              active: true,
              failedModel: err.model || targetModelObj.id,
            });
          }

          const friendlyMessage = err.isRateLimit
            ? `Batas kuota RPM pada model **${
                err.model || targetModelObj.id
              }** tercapai (HTTP 429). Silakan tunggu 30–60 detik atau klik tombol **Beralih ke Flash-Lite** di bawah untuk melanjutkan secara instan.`
            : err.isTimeout
            ? `Model **${
                err.model || targetModelObj.id
              }** melewati batas tunggu 13 detik (TTFT timeout). ${
                poReport
                  ? 'Namun hasil validasi PO deterministik sudah siap di kartu atas.'
                  : 'Silakan kirim ulang atau aktifkan Auto-Fallback Cerdas di menu model.'
              }`
            : `Gagal memproses permintaan: ${err.message}`;

          onUpdateThread((t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.id === assistantSlotId
                ? {
                    ...m,
                    content: friendlyMessage,
                    isStreaming: false,
                    isError: !poReport,
                  }
                : m
            ),
          }));
        },
      }
    );
  };

  const handleStopStream = () => {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
    setLiveStreamStatus(null);
  };

  const handleSwitchToFlashLite = () => {
    triggerHaptic('medium');
    const liteModel = 'gemini-3.5-flash-lite';
    setSelectedModelId(liteModel);
    setRateLimitBanner({ active: false, failedModel: '' });

    const lastUserMsg = [...(activeThread?.messages || [])]
      .reverse()
      .find((m) => m.role === 'user');
    if (lastUserMsg && lastUserMsg.content) {
      handleSendMessage(lastUserMsg.content, liteModel);
    }
  };

  // Role Management Handlers
  const openCreateRoleForm = () => {
    setEditingRole(null);
    setRoleFormName('');
    setRoleFormDesc('');
    setRoleFormCategory('custom');
    setRoleFormTemp(0.3);
    setRoleFormPrompt('');
  };

  const openEditRoleForm = (role: Role) => {
    setEditingRole(role);
    setRoleFormName(role.name);
    setRoleFormDesc(role.description);
    setRoleFormCategory(role.category);
    setRoleFormTemp(role.temperature ?? 0.3);
    setRoleFormPrompt(role.prompt);
  };

  const handleSaveRoleForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleFormName.trim() || !roleFormPrompt.trim()) return;
    triggerHaptic('success');

    if (editingRole) {
      setRoles((prev) =>
        prev.map((r) =>
          r.id === editingRole.id
            ? {
                ...r,
                name: roleFormName.trim(),
                description: roleFormDesc.trim(),
                category: roleFormCategory,
                temperature: roleFormTemp,
                prompt: roleFormPrompt.trim(),
              }
            : r
        )
      );
      setEditingRole(null);
    } else {
      const created: Role = {
        id: `role-${Date.now()}`,
        name: roleFormName.trim(),
        description: roleFormDesc.trim() || 'Peran kustom',
        category: roleFormCategory,
        temperature: roleFormTemp,
        prompt: roleFormPrompt.trim(),
        isBuiltIn: false,
      };
      setRoles((prev) => [...prev, created]);
      setActiveRoleId(created.id);
      setTemperature(created.temperature ?? 0.3);
    }

    setRoleFormName('');
    setRoleFormDesc('');
    setRoleFormPrompt('');
  };

  const handleDeleteRole = (id: string) => {
    triggerHaptic('light');
    setRoles((prev) => {
      const remaining = prev.filter((r) => r.id !== id);
      if (activeRoleId === id && remaining.length > 0) {
        setActiveRoleId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleResetDefaultRoles = () => {
    triggerHaptic('medium');
    setRoles(BUILT_IN_ROLES);
    setActiveRoleId(BUILT_IN_ROLES[0].id);
    setTemperature(BUILT_IN_ROLES[0].temperature ?? 0.2);
  };

  const handleExportRolesJson = () => {
    const blob = new Blob([JSON.stringify(roles, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mypak-ai-roles.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportSingleRoleMd = (role: Role) => {
    const md = roleToMarkdown(role);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${role.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportRoleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (ev) => {
      const raw = String(ev.target?.result || '');
      if (file.name.endsWith('.json')) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            setRoles((prev) => [...prev, ...parsed]);
            triggerHaptic('success');
          }
        } catch {
          // Ignore
        }
      } else {
        const role = parseRoleMarkdownFile(raw);
        if (role) {
          setRoles((prev) => [...prev, role]);
          setActiveRoleId(role.id);
          triggerHaptic('success');
        }
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const getProviderStatusDot = () => {
    if (rateLimitBanner.active) return 'bg-rose-600';
    if (activeModelObj.provider === 'local') return 'bg-emerald-600';
    if (activeModelObj.provider === 'qwen') return 'bg-cyan-600';
    return 'bg-amber-600';
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDraggingOver) setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
          processIncomingFiles(e.dataTransfer.files);
        }
      }}
      className="flex-1 min-h-0 h-full w-full flex rounded-lg bg-[#FFFFFF] dark:bg-[#161311] border border-black/8 dark:border-white/10 overflow-hidden relative"
    >
      {/* Drag & Drop Overlay */}
      {isDraggingOver && (
        <div className="absolute inset-0 z-50 bg-[#C65D3B]/15 backdrop-blur-[2px] border-2 border-dashed border-[#C65D3B] rounded-lg flex flex-col items-center justify-center gap-2 pointer-events-none">
          <div className="w-12 h-12 rounded-xl bg-[#C65D3B] text-white flex items-center justify-center shadow-lg">
            <ImagePlus className="w-6 h-6" />
          </div>
          <div className="text-sm font-display font-bold text-[#1C1B1A] dark:text-white">
            Lepaskan Foto, Excel, PDF, atau Dokumen di sini
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-300">
            Mendukung Gambar, .XLSX, .PDF, .CSV, .MD, .JSON, & Kode
          </p>
        </div>
      )}

      {/* MAIN CHAT STAGE (No duplicate internal sidebar — managed via main left Sidebar) */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full bg-[#FFFFFF] dark:bg-[#161311]">
        {/* Topbar Island: [Model Dropdown] [Role Library] [Server/Engine] — Pinned at top, never scrolls out */}
        <div className="h-11 px-3 bg-[#FFFFFF] dark:bg-[#161311] border-b border-black/8 dark:border-white/10 flex items-center justify-between gap-2 shrink-0 relative z-30">
          <div className="flex items-center gap-2 min-w-0">
            {/* Unified Floating Model & Provider Picker */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setModelPopoverOpen(!modelPopoverOpen);
                }}
                className="h-7 px-2.5 rounded-xs bg-[#F3F1ED] dark:bg-[#22201E] border border-black/8 dark:border-white/10 flex items-center gap-1.5 text-[11px] font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] cursor-pointer"
              >
                <span className={`w-2 h-2 rounded-xs ${getProviderStatusDot()}`} />
                <span className="truncate max-w-[140px] sm:max-w-[200px]">
                  {activeModelObj.name}
                </span>
                <ChevronDown className="w-3 h-3 text-neutral-400 shrink-0" />
              </button>

              {modelPopoverOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setModelPopoverOpen(false)}
                  />
                  <div className="absolute left-0 mt-1.5 w-[calc(100vw-2rem)] sm:w-96 max-w-[380px] max-h-[82dvh] flex flex-col z-50 rounded-xl p-2.5 bg-[#FFFFFF]/98 dark:bg-[#161311]/98 border border-black/15 dark:border-white/15 shadow-2xl text-xs overflow-hidden">
                    {/* Segmented Provider Tabs */}
                    <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xs bg-[#F3F1ED] dark:bg-[#22201E] mb-2">
                      {(
                        [
                          { id: 'gemini', label: 'Google Gemini' },
                          { id: 'qwen', label: 'OpenRouter' },
                          { id: 'local', label: 'Local LM' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setProviderTab(tab.id)}
                          className={`py-1 px-1.5 rounded-xs text-[10px] font-medium transition-colors cursor-pointer ${
                            providerTab === tab.id
                              ? 'bg-[#C65D3B] text-white font-semibold'
                              : 'text-neutral-500 hover:text-[#1C1B1A] dark:hover:text-white'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    {/* Header Row: DAFTAR MODEL + Refresh Live / Pindai */}
                    <div className="flex items-center justify-between px-1 pb-1.5 text-[10px] font-display font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                      <div className="flex items-center gap-1.5">
                        <span>DAFTAR MODEL:</span>
                        {providerTab === 'gemini' && (
                          <span className="px-1.5 py-0.5 rounded-xs bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 font-mono text-[9.5px] lowercase font-semibold">
                            gemini
                          </span>
                        )}
                        {providerTab === 'local' && serverConfig.lastServerType && (
                          <span className="px-1.5 py-0.5 rounded-xs bg-emerald-600/10 text-emerald-600 dark:text-emerald-400 font-mono text-[9px] lowercase font-normal">
                            {serverConfig.lastServerType}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {providerTab === 'gemini' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRefreshGeminiModels();
                            }}
                            disabled={isRefreshingGeminiModels}
                            title="Muat daftar model Gemini terbaru langsung dari API"
                            className="font-sans font-semibold normal-case tracking-normal text-neutral-600 dark:text-neutral-300 hover:text-[#C65D3B] flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw
                              className={`w-3 h-3 ${
                                isRefreshingGeminiModels ? 'animate-spin text-[#C65D3B]' : ''
                              }`}
                            />
                            <span>
                              {isRefreshingGeminiModels ? 'Memuat...' : 'Refresh Live'}
                            </span>
                          </button>
                        )}
                        {providerTab === 'local' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDetectLocalModels();
                            }}
                            disabled={isDetectingModels}
                            title="Pindai ulang model dari server lokal"
                            className="font-sans font-semibold normal-case tracking-normal text-neutral-500 hover:text-[#C65D3B] flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw
                              className={`w-2.5 h-2.5 ${
                                isDetectingModels ? 'animate-spin text-[#C65D3B]' : ''
                              }`}
                            />
                            <span>{isDetectingModels ? 'Memindai...' : 'Pindai'}</span>
                          </button>
                        )}
                        {providerTab !== 'gemini' && (
                          <button
                            type="button"
                            onClick={() => {
                              setModelPopoverOpen(false);
                              setServerModalOpen(true);
                            }}
                            className="font-sans font-semibold normal-case tracking-normal text-[#C65D3B] hover:underline cursor-pointer"
                          >
                            Atur Server
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1 max-h-64 overflow-y-auto custom-scrollbar">
                      {allAvailableModels.filter((m) => m.provider === providerTab).length === 0 ? (
                        <div className="p-3 text-center rounded-xs bg-black/5 dark:bg-white/5 text-[11px] text-neutral-500 space-y-2">
                          <p>Belum ada model lokal terdeteksi di {serverConfig.localEndpoint}.</p>
                          <button
                            type="button"
                            onClick={() => handleDetectLocalModels()}
                            className="px-2.5 py-1 rounded-xs bg-[#C65D3B] text-white text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className={`w-3 h-3 ${isDetectingModels ? 'animate-spin' : ''}`} />
                            <span>Pindai Model Server</span>
                          </button>
                        </div>
                      ) : (
                        allAvailableModels
                          .filter((m) => m.provider === providerTab)
                          .map((m) => {
                            const isSelected = m.id === selectedModelId;
                            const isLoadingThis =
                              isLoadingLocalModel && loadingLocalModelId === m.id;
                            const isGeminiTab = m.provider === 'gemini';
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => {
                                  handleSelectModel(m);
                                  setModelPopoverOpen(false);
                                }}
                                className={`w-full text-left px-2.5 py-2 rounded-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                                  isSelected
                                    ? 'bg-[#C65D3B]/10 border border-[#C65D3B]/35'
                                    : 'hover:bg-black/5 dark:hover:bg-white/5 border border-transparent'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span
                                      className={`font-mono text-[11.5px] truncate max-w-[190px] ${
                                        isSelected
                                          ? 'font-bold text-[#C65D3B]'
                                          : 'font-semibold text-[#1C1B1A] dark:text-[#F2EFE9]'
                                      }`}
                                    >
                                      {m.name}
                                    </span>
                                    <span
                                      className={`px-1.5 py-0.5 rounded-xs text-[9.5px] font-sans font-semibold shrink-0 inline-flex items-center gap-1 ${
                                        isGeminiTab || m.isLoaded
                                          ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                                          : 'bg-[#C65D3B]/12 text-[#C65D3B]'
                                      }`}
                                    >
                                      {isGeminiTab && (
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                                      )}
                                      <span>{isLoadingThis ? 'Memuat ke VRAM...' : m.badge}</span>
                                    </span>
                                  </div>
                                </div>
                                {isLoadingThis ? (
                                  <RefreshCw className="w-3.5 h-3.5 text-[#C65D3B] animate-spin shrink-0" />
                                ) : isSelected ? (
                                  <Check className="w-3.5 h-3.5 text-[#C65D3B] shrink-0" />
                                ) : null}
                              </button>
                            );
                          })
                      )}
                    </div>

                    {/* Auto-Fallback Cerdas Footer Toggle (Gemini tab) */}
                    {providerTab === 'gemini' && (
                      <div className="mt-2 pt-2 border-t border-black/8 dark:border-white/10 px-1 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold text-[#1C1B1A] dark:text-[#F2EFE9]">
                            Auto-Fallback Cerdas
                          </div>
                          <div className="text-[9.5px] text-neutral-500 dark:text-neutral-400">
                            Otomatis pindah ke model tersedia jika limit/timeout (13d)
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={serverConfig.autoFallback !== false}
                          onClick={(e) => {
                            e.stopPropagation();
                            triggerHaptic('light');
                            setServerConfig((prev) => ({
                              ...prev,
                              autoFallback: prev.autoFallback === false,
                            }));
                          }}
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                            serverConfig.autoFallback !== false
                              ? 'bg-[#C65D3B]'
                              : 'bg-neutral-300 dark:bg-neutral-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                              serverConfig.autoFallback !== false
                                ? 'translate-x-4.5'
                                : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Right Controls: Active Role Badge + Server / Context Settings */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsRoleModalOpen(true)}
              className="h-7 px-2.5 rounded-xs bg-[#F3F1ED] dark:bg-[#22201E] hover:bg-black/8 dark:hover:bg-white/8 border border-black/8 dark:border-white/10 flex items-center gap-1.5 text-[10.5px] font-medium cursor-pointer"
            >
              <BookOpen className="w-3 h-3 text-[#C65D3B] shrink-0" />
              <span className="truncate max-w-[110px] sm:max-w-[160px]">
                Role: {activeRoleObj.name}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setServerModalOpen(true)}
              title="Parameter Engine & Endpoint Lokal"
              className="h-7 px-2 rounded-xs bg-[#F3F1ED] dark:bg-[#22201E] hover:bg-black/8 dark:hover:bg-white/8 border border-black/8 dark:border-white/10 flex items-center gap-1 text-[10.5px] font-medium cursor-pointer"
            >
              <Sliders className="w-3 h-3 text-[#C65D3B]" />
              <span className="hidden sm:inline">Parameter</span>
            </button>
          </div>
        </div>

        {/* Messages Scroll Stage */}
        <div
          ref={messagesScrollContainerRef}
          data-chat-scroll-stage="true"
          onWheel={handleUserWheel}
          onScroll={handleMessagesScroll}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar p-3 sm:p-4 space-y-3 relative"
        >
          {activeThread.rollingSummary && activeThread.messages.length > 0 && (
            <details className="rounded-md border border-black/8 dark:border-white/10 bg-[#F7F5F2] dark:bg-[#1E1C1A] px-2.5 py-1.5 text-[10.5px] text-neutral-600 dark:text-neutral-300">
              <summary className="cursor-pointer font-mono flex items-center justify-between gap-2 select-none">
                <span>
                  Memori ringkas aktif · {activeThread.summarizedCount || 0} pesan lama diringkas (maks 10 pesan terakhir penuh)
                </span>
              </summary>
              <div className="mt-1.5 pt-1.5 border-t border-black/6 dark:border-white/8 whitespace-pre-wrap text-[11px] leading-relaxed">
                {activeThread.rollingSummary}
              </div>
            </details>
          )}
          {activeThread.messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-2 py-8">
              <div className="text-xs font-display font-bold text-[#1C1B1A] dark:text-[#F2EFE9]">
                Hi, i'm BlackEYE AI, how can i help you today...
              </div>
              <p className="text-[11px] text-neutral-400">
                You can ask me everything about Sheet Pricing
              </p>
              <div className="flex flex-wrap justify-center gap-1.5 pt-2">
                {[
                  'Jelaskan rincian harga spek yang sedang aktif saat ini',
                  'Rekomendasi alternatif downgrade yang lebih hemat 4%',
                  'Buatkan draf penawaran WhatsApp untuk klien Tier 1',
                ].map((promptSuggestion) => (
                  <button
                    key={promptSuggestion}
                    type="button"
                    onClick={() => handleSendMessage(promptSuggestion)}
                    className="px-2.5 py-1.5 rounded-xs bg-[#F3F1ED] dark:bg-[#22201E] hover:bg-[#C65D3B] hover:text-white text-[10.5px] transition-colors cursor-pointer"
                  >
                    {promptSuggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            activeThread.messages.map((msg, msgIdx) => {
              const isUser = msg.role === 'user';
              const artifact = !isUser ? extractCodeArtifact(msg.content) : null;
              const prevUserPrompt =
                !isUser && msgIdx > 0
                  ? activeThread.messages
                      .slice(0, msgIdx)
                      .reverse()
                      .find((m) => m.role === 'user')?.content || ''
                  : '';

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    isUser ? 'items-end' : 'items-start w-full'
                  }`}
                >
                  <div
                    className={
                      isUser
                        ? 'user-chat-bubble max-w-[85%] sm:max-w-[75%] rounded-md px-3.5 py-2.5 text-xs leading-relaxed bg-[#C65D3B] text-white selection:bg-[#FDE68A] selection:text-[#1C1B1A]'
                        : msg.isError
                        ? 'w-full rounded-md p-3 text-xs leading-relaxed bg-rose-500/10 border border-rose-600/30 text-rose-900 dark:text-rose-200'
                        : 'w-full py-2 px-1 text-xs leading-relaxed text-[#1C1B1A] dark:text-[#F2EFE9]'
                    }
                  >
                    {msg.images && msg.images.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mb-2">
                        {msg.images.map((img) => (
                          <img
                            key={img.id}
                            src={img.previewUrl}
                            alt={img.name}
                            className="h-24 w-auto rounded-xs object-cover border border-black/15"
                          />
                        ))}
                      </div>
                    )}

                    {msg.files && msg.files.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mb-2">
                        {msg.files.map((f) => (
                          <div
                            key={f.id}
                            className={`px-2.5 py-1.5 rounded-xs border flex items-center gap-2 text-[11px] ${
                              isUser
                                ? 'bg-black/20 border-white/20 text-white'
                                : 'bg-[#F3F1ED] dark:bg-[#22201E] border-black/10 dark:border-white/10 text-[#1C1B1A] dark:text-[#F2EFE9]'
                            }`}
                          >
                            {f.ext === 'xlsx' || f.ext === 'xls' || f.ext === 'csv' ? (
                              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <FileText className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span className="font-medium truncate max-w-[160px]">
                              {f.name}
                            </span>
                            <span className="px-1 py-0.5 rounded-xs bg-black/15 text-[9px] font-mono uppercase">
                              {f.ext}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.reasoning && (
                      <details className="mb-2.5 p-2.5 rounded-xs bg-[#F3F1ED]/70 dark:bg-[#22201E]/70 border border-black/6 dark:border-white/8 text-[10.5px] font-mono text-neutral-500">
                        <summary className="cursor-pointer font-semibold">
                          Proses Penalaran (Chain-of-Thought)
                        </summary>
                        <div className="mt-1.5 whitespace-pre-wrap">
                          {msg.reasoning}
                        </div>
                      </details>
                    )}

                    {!isUser && msg.poValidation && (
                      <PoValidationCard
                        report={msg.poValidation}
                        onApplyItemToCalculator={onApplySpecToCalculator}
                        onApplyAllToBatch={onApplyPoToBatch}
                      />
                    )}

                    <RichMessageContent
                      content={msg.content}
                      isStreaming={msg.isStreaming}
                      isUser={isUser}
                      userPromptText={prevUserPrompt}
                      streamingStatus={
                        msg.isStreaming && isStreaming
                          ? {
                              ...(liveStreamStatus || {
                                phase: 'connecting',
                                model: msg.modelUsed || activeModelObj.id,
                                message: `Menghubungkan ke ${msg.modelUsed || activeModelObj.id}...`,
                              }),
                              elapsedSec: streamElapsedSec,
                            }
                          : null
                      }
                    />

                    {/* 5. DIRECT CALCULATOR ACTION CHIPS (Interactive AI Actions - 100% Synced) */}
                    {!isUser && !msg.isStreaming && onApplySpecToCalculator && (() => {
                      const detectedSpecs: DetectedSpecAction[] = extractSpecsFromText(
                        msg.content,
                        activeCalculation.input.flute,
                        activeCalculation.input.marginPercent,
                        activeCustomer,
                        activeCalculation.input.sheetLengthMm,
                        activeCalculation.input.sheetWidthMm,
                        prevUserPrompt
                      );
                      if (detectedSpecs.length === 0) return null;
                      return (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          {detectedSpecs.map((specItem) => (
                            <button
                              key={`${specItem.label}-${specItem.pricePerM2}-${specItem.marginPercent}`}
                              type="button"
                              onClick={() => {
                                triggerHaptic('medium');
                                onApplySpecToCalculator(
                                  {
                                    topLayer: specItem.topLayer,
                                    flute1Layer: specItem.flute1Layer,
                                    midLayer: specItem.midLayer,
                                    flute2Layer: specItem.flute2Layer,
                                    botLayer: specItem.botLayer,
                                    flute: specItem.flute,
                                    marginPercent: specItem.marginPercent,
                                    sheetLengthMm: specItem.sheetLengthMm,
                                    sheetWidthMm: specItem.sheetWidthMm,
                                  },
                                  specItem.customerId,
                                  `AI · ${specItem.label}`
                                );
                              }}
                              title="Terapkan spesifikasi & diskon ini langsung ke Kalkulator Utama"
                              className="px-2 py-1 rounded-xs bg-[#C65D3B]/10 hover:bg-[#C65D3B] text-[#C65D3B] hover:text-white border border-[#C65D3B]/30 text-[10.5px] font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Zap className="w-3 h-3 shrink-0" />
                              <span>
                                Terapkan {specItem.label} · {formatRupiah(specItem.pricePerM2)}/M²
                              </span>
                            </button>
                          ))}
                        </div>
                      );
                    })()}

                    {!isUser && !msg.isStreaming && (
                      <div className="mt-2.5 pt-1.5 border-t border-black/6 dark:border-white/8 flex items-center justify-between gap-2 text-[9.5px] font-mono text-neutral-400">
                        <span>{msg.modelUsed || activeModelObj.id}</span>
                        <div className="flex items-center gap-1.5">
                          {artifact && (
                            <button
                              type="button"
                              onClick={() => setActiveArtifact(artifact)}
                              className="px-1.5 py-0.5 rounded-xs bg-[#C65D3B] text-white font-sans font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <Code2 className="w-2.5 h-2.5" />
                              <span>Open Artifact</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(msg.content);
                              setCopiedMsgId(msg.id);
                              setTimeout(() => setCopiedMsgId(null), 1800);
                            }}
                            className="flex items-center gap-0.5 hover:text-[#1C1B1A] dark:hover:text-white cursor-pointer"
                          >
                            {copiedMsgId === msg.id ? (
                              <>
                                <Check className="w-2.5 h-2.5 text-emerald-600" />
                                <span>Tersalin</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-2.5 h-2.5" />
                                <span>Salin</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Floating Follow / Scroll-to-Bottom Button when user scrolls up */}
        {showScrollToBottomBtn && (
          <div className="relative z-20 flex justify-center -mt-9 mb-1 pointer-events-none">
            <button
              type="button"
              onClick={() => scrollToBottom(true, true)}
              className="pointer-events-auto px-2.5 py-1 rounded-md bg-[#1C1B1A]/90 dark:bg-[#F2EFE9]/90 text-white dark:text-[#1C1B1A] shadow-md flex items-center gap-1.5 text-[10.5px] font-semibold cursor-pointer transition-transform active:scale-95"
            >
              <ArrowDown className="w-3 h-3 text-[#C65D3B]" />
              <span>{isStreaming ? 'Ikuti Jawaban Live' : 'Ke Bawah'}</span>
            </button>
          </div>
        )}

        {/* Model Load to VRAM Live Status Banner */}
        {modelLoadBanner.active && (
          <div
            className={`mx-3 mb-2 p-2.5 rounded-md flex items-center justify-between gap-2 text-xs transition-all ${
              modelLoadBanner.isError
                ? 'bg-rose-500/12 border border-rose-600/35 text-rose-800 dark:text-rose-300'
                : 'bg-emerald-500/12 border border-emerald-600/35 text-emerald-800 dark:text-emerald-300'
            }`}
          >
            <div className="flex items-center gap-2">
              {isLoadingLocalModel ? (
                <RefreshCw className="w-3.5 h-3.5 shrink-0 text-emerald-600 animate-spin" />
              ) : modelLoadBanner.isError ? (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
              ) : (
                <Check className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
              )}
              <span className="text-[11px] font-medium">{modelLoadBanner.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setModelLoadBanner({ active: false, message: '' })}
              className="text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer p-0.5"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Rate Limit 429 Auto-Fallback Alert Banner */}
        {rateLimitBanner.active && (
          <div className="mx-3 mb-2 p-2.5 rounded-md bg-amber-500/12 border border-amber-600/35 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
              <span className="text-[11px]">
                Kuota RPM model <strong>{rateLimitBanner.failedModel}</strong> penuh (429).
              </span>
            </div>
            <button
              type="button"
              onClick={handleSwitchToFlashLite}
              className="px-2.5 py-1 rounded-xs bg-[#C65D3B] hover:bg-[#b24f2f] text-white text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer shrink-0 self-start sm:self-auto"
            >
              <Zap className="w-3 h-3" />
              <span>Beralih ke Flash-Lite</span>
            </button>
          </div>
        )}

        {/* Attached Photos & Files Previews + Active Mode Chips */}
        {(attachedImages.length > 0 ||
          attachedFiles.length > 0 ||
          useSearchGrounding ||
          useDeepReasoning ||
          useCanvasMode) && (
          <div className="px-3 py-2 border-t border-black/6 dark:border-white/8 bg-[#F9F9F9]/60 dark:bg-[#1a1918] flex flex-wrap items-center gap-2 overflow-x-auto">
            {/* Image Thumbnails */}
            {attachedImages.map((img) => (
              <div
                key={img.id}
                className="relative group shrink-0 flex items-center gap-2 p-1 pr-2 rounded-md bg-white dark:bg-[#161311] border border-black/12 dark:border-white/12 shadow-2xs"
              >
                <img
                  src={img.previewUrl}
                  alt={img.name}
                  className="h-10 w-10 rounded-xs object-cover"
                />
                <div className="max-w-[110px]">
                  <div className="text-[10.5px] font-medium truncate">
                    {img.name}
                  </div>
                  <div className="text-[9px] font-mono text-neutral-400 uppercase">
                    Foto / Image
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setAttachedImages((prev) =>
                      prev.filter((item) => item.id !== img.id)
                    )
                  }
                  className="ml-1 p-0.5 rounded-xs bg-rose-600/10 text-rose-600 hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}

            {/* Document / Excel / PDF Cards */}
            {attachedFiles.map((file) => (
              <div
                key={file.id}
                className="relative shrink-0 flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-white dark:bg-[#161311] border border-black/12 dark:border-white/12 shadow-2xs"
              >
                <div className="w-7 h-7 rounded-xs bg-[#C65D3B]/12 text-[#C65D3B] flex items-center justify-center shrink-0">
                  {file.ext === 'xlsx' || file.ext === 'xls' || file.ext === 'csv' ? (
                    <FileSpreadsheet className="w-4 h-4" />
                  ) : (
                    <FileText className="w-4 h-4" />
                  )}
                </div>
                <div className="max-w-[140px]">
                  <div className="text-[10.5px] font-semibold truncate">
                    {file.name}
                  </div>
                  <div className="text-[9px] font-mono text-neutral-400 uppercase">
                    {file.ext} · {file.sizeLabel}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setAttachedFiles((prev) =>
                      prev.filter((item) => item.id !== file.id)
                    )
                  }
                  className="ml-1 p-0.5 rounded-xs bg-rose-600/10 text-rose-600 hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}

            {/* Active Tool Mode Chips */}
            {useSearchGrounding && (
              <button
                type="button"
                onClick={() => setUseSearchGrounding(false)}
                className="px-2 py-1 rounded-xs bg-cyan-500/12 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300 text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Globe className="w-3 h-3" />
                <span>Web Search</span>
                <X className="w-2.5 h-2.5 ml-0.5 opacity-70" />
              </button>
            )}
            {useDeepReasoning && (
              <button
                type="button"
                onClick={() => setUseDeepReasoning(false)}
                className="px-2 py-1 rounded-xs bg-purple-500/12 border border-purple-500/30 text-purple-700 dark:text-purple-300 text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Brain className="w-3 h-3" />
                <span>Deep Research</span>
                <X className="w-2.5 h-2.5 ml-0.5 opacity-70" />
              </button>
            )}
            {useCanvasMode && (
              <button
                type="button"
                onClick={() => setUseCanvasMode(false)}
                className="px-2 py-1 rounded-xs bg-emerald-500/12 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Palette className="w-3 h-3" />
                <span>Canvas Preview</span>
                <X className="w-2.5 h-2.5 ml-0.5 opacity-70" />
              </button>
            )}
          </div>
        )}

        {/* Voice to Text (Microphone) Active Bar & Error Banner */}
        {isListening && (
          <div className="px-3 py-2 border-t border-rose-500/30 bg-rose-500/10 dark:bg-rose-950/20 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="flex items-center gap-1.5 shrink-0 px-2 py-0.5 rounded-full bg-rose-600 text-white font-medium text-[11px]">
                <span className="w-2 h-2 rounded-full bg-white animate-ping" />
                <span>Mendengarkan</span>
              </div>
              <p className="text-[#1C1B1A] dark:text-[#F2EFE9] text-xs truncate italic">
                {voiceInterim || 'Bicara sekarang (misal: "Hitung harga box ukuran 30x20x15...")...'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setVoiceLang(voiceLang === 'id-ID' ? 'en-US' : 'id-ID')}
                title="Ganti Bahasa Pengenalan Suara"
                className="px-2 py-1 rounded-xs border border-black/15 dark:border-white/15 bg-white dark:bg-[#22201E] text-[11px] font-mono font-bold hover:text-[#C65D3B] transition-colors cursor-pointer"
              >
                {voiceLang === 'id-ID' ? 'ID (Indonesia)' : 'EN (English)'}
              </button>
              <button
                type="button"
                onClick={stopVoiceListening}
                className="px-2.5 py-1 rounded-xs bg-neutral-200 dark:bg-neutral-800 hover:bg-neutral-300 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 text-xs font-semibold transition-colors cursor-pointer"
              >
                Selesai
              </button>
              <button
                type="button"
                onClick={() => {
                  stopVoiceListening();
                  handleSendMessage();
                }}
                className="px-3 py-1 rounded-xs bg-[#C65D3B] hover:bg-[#b24f2f] text-white text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
              >
                <Send className="w-3 h-3" />
                <span>Kirim</span>
              </button>
            </div>
          </div>
        )}

        {voiceError && (
          <div className="px-3 py-1.5 border-t border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200 text-xs flex items-center justify-between gap-2">
            <span>{voiceError}</span>
            <button
              type="button"
              onClick={() => setVoiceError(null)}
              className="p-0.5 hover:text-black dark:hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Bottom Input Dock with Multimodal Plus Menu (Gemini / ChatGPT / Claude style) */}
        <div className="p-2.5 border-t border-black/8 dark:border-white/10 bg-[#F9F9F9] dark:bg-[#18191e] relative">
          {/* Hidden File / Gallery / Native Camera Inputs */}
          <input
            ref={galleryAttachInputRef}
            type="file"
            multiple
            accept="image/*"
            onChange={handleAttachmentUpload}
            className="hidden"
          />
          <input
            ref={fileAttachInputRef}
            type="file"
            multiple
            accept="image/*,.pdf,.docx,.doc,.xlsx,.xls,.csv,.tsv,.txt,.md,.markdown,.json,.xml,.html,.css,.js,.jsx,.ts,.tsx,.py,.sql,.log"
            onChange={handleAttachmentUpload}
            className="hidden"
          />
          <input
            ref={cameraNativeInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleAttachmentUpload}
            className="hidden"
          />
          <input
            ref={poScanInputRef}
            type="file"
            multiple
            accept="image/*,.pdf,.xlsx,.xls,.docx,.doc,.csv,.txt"
            onChange={handleScanPoFileChange}
            className="hidden"
          />

          <div className="flex items-end gap-1.5">
            {/* Plus / Multimodal & Tools Popover Trigger */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setPlusMenuOpen(!plusMenuOpen);
                }}
                title="Tambah foto, scan PO, kamera, file, atau fitur AI"
                className={`h-8 w-8 rounded-xs border flex items-center justify-center transition-colors cursor-pointer ${
                  plusMenuOpen
                    ? 'bg-[#C65D3B] border-[#C65D3B] text-white'
                    : 'bg-white dark:bg-[#161311] border-black/10 dark:border-white/10 text-neutral-600 dark:text-neutral-300 hover:border-[#C65D3B] hover:text-[#C65D3B]'
                }`}
              >
                <Plus
                  className={`w-4 h-4 transition-transform duration-200 ${
                    plusMenuOpen ? 'rotate-45' : ''
                  }`}
                />
              </button>

              {/* Floating Multimodal & Capabilities Menu */}
              {plusMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setPlusMenuOpen(false)}
                  />
                  <div className="absolute bottom-full left-0 mb-2.5 w-72 sm:w-80 z-50 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1D1B] border border-black/10 dark:border-white/12 shadow-2xl p-2 space-y-1 text-left">
                    {/* 0. Scan & Validasi PO Otomatis */}
                    <button
                      type="button"
                      onClick={() => {
                        setPlusMenuOpen(false);
                        poScanInputRef.current?.click();
                      }}
                      className="w-full p-2 rounded-xl bg-[#C65D3B]/8 hover:bg-[#C65D3B]/15 border border-[#C65D3B]/25 transition-colors flex items-center gap-3 text-left cursor-pointer"
                    >
                      <div className="w-9 h-9 rounded-xl bg-[#C65D3B] text-white flex items-center justify-center shrink-0">
                        <ScanLine className="w-4.5 h-4.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-display font-bold text-[#1C1B1A] dark:text-[#F2EFE9]">
                          Scan & Validasi PO (Foto / PDF)
                        </div>
                        <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                          Ekstrak spek & terapkan ke Kalkulator otomatis
                        </div>
                      </div>
                    </button>

                    {/* 1. Add photos & files */}
                    <div className="rounded-xl hover:bg-black/[0.04] dark:hover:bg-white/[0.05] transition-colors p-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPlusMenuOpen(false);
                          fileAttachInputRef.current?.click();
                        }}
                        className="w-full flex items-center gap-3 text-left cursor-pointer"
                      >
                        <div className="w-9 h-9 rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                          <ImagePlus className="w-4.5 h-4.5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[12.5px] font-display font-bold text-[#1C1B1A] dark:text-[#F2EFE9]">
                            Add photos & files
                          </div>
                          <div className="text-[11px] text-neutral-400 truncate">
                            Word (.docx), Excel (.xlsx), PDF, Foto
                          </div>
                        </div>
                      </button>
                      {/* Quick Direct Buttons: Galeri Foto vs Dokumen/Word/Excel */}
                      <div className="mt-2 pl-12 flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            setPlusMenuOpen(false);
                            galleryAttachInputRef.current?.click();
                          }}
                          className="px-2 py-1 rounded-xs bg-[#F3F1ED] dark:bg-[#2A2825] hover:bg-[#C65D3B] hover:text-white text-[10px] font-semibold transition-colors cursor-pointer"
                        >
                          Galeri Foto
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPlusMenuOpen(false);
                            fileAttachInputRef.current?.click();
                          }}
                          className="px-2 py-1 rounded-xs bg-[#F3F1ED] dark:bg-[#2A2825] hover:bg-[#C65D3B] hover:text-white text-[10px] font-semibold transition-colors cursor-pointer"
                        >
                          File / Word / Excel / PDF
                        </button>
                      </div>
                    </div>

                    {/* 2. Take a photo / camera */}
                    <button
                      type="button"
                      onClick={handleOpenCameraModal}
                      className="w-full p-2 rounded-xl hover:bg-black/[0.04] dark:hover:bg-white/[0.05] transition-colors flex items-center gap-3 text-left cursor-pointer"
                    >
                      <div className="w-9 h-9 rounded-xl bg-blue-500/12 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                        <Camera className="w-4.5 h-4.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-display font-bold text-[#1C1B1A] dark:text-[#F2EFE9]">
                          Take a photo / camera
                        </div>
                        <div className="text-[11px] text-neutral-400 truncate">
                          Capture image directly
                        </div>
                      </div>
                    </button>

                    <div className="my-1 border-t border-black/8 dark:border-white/10" />

                    {/* 3. Web search */}
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setUseSearchGrounding(!useSearchGrounding);
                        setPlusMenuOpen(false);
                      }}
                      className={`w-full p-2 rounded-xl transition-colors flex items-center justify-between gap-3 text-left cursor-pointer ${
                        useSearchGrounding
                          ? 'bg-cyan-500/10'
                          : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-cyan-500/12 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                          <Globe className="w-4.5 h-4.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-display font-bold text-[#1C1B1A] dark:text-[#F2EFE9]">
                            Web search
                          </div>
                          <div className="text-[11px] text-neutral-400 truncate">
                            Live web knowledge & news
                          </div>
                        </div>
                      </div>
                      {useSearchGrounding && (
                        <Check className="w-4 h-4 text-cyan-600 shrink-0" />
                      )}
                    </button>

                    {/* 4. Deep research & reasoning */}
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setUseDeepReasoning(!useDeepReasoning);
                        setPlusMenuOpen(false);
                      }}
                      className={`w-full p-2 rounded-xl transition-colors flex items-center justify-between gap-3 text-left cursor-pointer ${
                        useDeepReasoning
                          ? 'bg-purple-500/10'
                          : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-purple-500/12 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
                          <Brain className="w-4.5 h-4.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-display font-bold text-[#1C1B1A] dark:text-[#F2EFE9]">
                            Deep research & reasoning
                          </div>
                          <div className="text-[11px] text-neutral-400 truncate">
                            Detailed step-by-step thinking
                          </div>
                        </div>
                      </div>
                      {useDeepReasoning && (
                        <Check className="w-4 h-4 text-purple-600 shrink-0" />
                      )}
                    </button>

                    {/* 5. Canvas & code preview */}
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        const nextCanvas = !useCanvasMode;
                        setUseCanvasMode(nextCanvas);
                        setPlusMenuOpen(false);
                        if (nextCanvas && !activeArtifact) {
                          // Find latest artifact in thread or create interactive pricing canvas preview
                          const latestWithArtifact = [...activeThread.messages]
                            .reverse()
                            .map((m) => extractCodeArtifact(m.content))
                            .find(Boolean);
                          if (latestWithArtifact) {
                            setActiveArtifact(latestWithArtifact);
                          }
                        }
                      }}
                      className={`w-full p-2 rounded-xl transition-colors flex items-center justify-between gap-3 text-left cursor-pointer ${
                        useCanvasMode
                          ? 'bg-emerald-500/10'
                          : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                          <Palette className="w-4.5 h-4.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-display font-bold text-[#1C1B1A] dark:text-[#F2EFE9]">
                            Canvas & code preview
                          </div>
                          <div className="text-[11px] text-neutral-400 truncate">
                            Interactive live visual workspace
                          </div>
                        </div>
                      </div>
                      {useCanvasMode && (
                        <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                      )}
                    </button>

                    {/* 6. Skills & personas */}
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setPlusMenuOpen(false);
                        setIsRoleModalOpen(true);
                      }}
                      className="w-full p-2 rounded-xl hover:bg-black/[0.04] dark:hover:bg-white/[0.05] transition-colors flex items-center justify-between gap-3 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-rose-500/12 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                          <BookOpen className="w-4.5 h-4.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-display font-bold text-[#1C1B1A] dark:text-[#F2EFE9]">
                            Skills & personas
                          </div>
                          <div className="text-[11px] text-neutral-400 truncate">
                            Expert roles and prompt library
                          </div>
                        </div>
                      </div>
                    </button>
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => poScanInputRef.current?.click()}
              disabled={isStreaming}
              title="Scan Foto/PDF PO & Validasi Harga ke Kalkulator"
              className="h-8 px-2 rounded-xs border bg-white dark:bg-[#161311] border-black/10 dark:border-white/10 text-[#C65D3B] hover:border-[#C65D3B] hover:bg-[#C65D3B]/8 flex items-center gap-1 text-[10px] font-semibold cursor-pointer shrink-0 disabled:opacity-50"
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Scan PO</span>
            </button>

            <button
              type="button"
              onClick={() => setUseSearchGrounding(!useSearchGrounding)}
              title="Aktifkan Google Search Grounding"
              className={`h-8 px-2 rounded-xs border flex items-center gap-1 text-[10px] font-medium cursor-pointer shrink-0 ${
                useSearchGrounding
                  ? 'bg-[#C65D3B]/15 border-[#C65D3B] text-[#C65D3B] font-semibold'
                  : 'bg-white dark:bg-[#161311] border-black/10 dark:border-white/10 text-neutral-500'
              }`}
            >
              <Globe className="w-3 h-3" />
              <span className="hidden sm:inline">Web</span>
            </button>

            {/* Voice to Text / Microphone Button */}
            <button
              type="button"
              onClick={toggleVoiceListening}
              title={
                isListening
                  ? 'Hentikan dikte suara'
                  : `Dikte pertanyaan suara (${voiceLang === 'id-ID' ? 'Bahasa Indonesia' : 'English'})`
              }
              className={`h-8 px-2 rounded-xs border flex items-center gap-1 text-[10px] font-medium cursor-pointer shrink-0 transition-colors ${
                isListening
                  ? 'bg-rose-600 border-rose-600 text-white font-semibold shadow-sm'
                  : 'bg-white dark:bg-[#161311] border-black/10 dark:border-white/10 text-neutral-600 dark:text-neutral-400 hover:text-[#C65D3B] hover:border-[#C65D3B]'
              }`}
            >
              {isListening ? (
                <>
                  <MicOff className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Stop</span>
                </>
              ) : (
                <>
                  <Mic className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Mic</span>
                </>
              )}
            </button>

            <textarea
              rows={1}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onPaste={handleTextareaPaste}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (isListening) stopVoiceListening();
                  handleSendMessage();
                }
              }}
              placeholder={isListening ? 'Mendengarkan suara Anda...' : 'Ask anything...'}
              className="flex-1 max-h-28 px-2.5 py-1.5 rounded-xs bg-white dark:bg-[#161311] border border-black/10 dark:border-white/10 text-xs text-[#1C1B1A] dark:text-[#F2EFE9] placeholder:text-neutral-400 focus:outline-1 focus:outline-[#C65D3B] resize-none overflow-y-auto no-scrollbar"
            />

            {isStreaming ? (
              <button
                type="button"
                onClick={handleStopStream}
                className="h-8 px-3 rounded-xs bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Square className="w-3 h-3" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (isListening) stopVoiceListening();
                  handleSendMessage();
                }}
                className="h-8 px-3 rounded-xs bg-[#C65D3B] hover:bg-[#b24f2f] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Send className="w-3 h-3" />
                <span>Kirim</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* LIVE CAMERA CAPTURE MODAL */}
      {cameraModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-[#FFFFFF] dark:bg-[#161311] border border-black/15 dark:border-white/15 shadow-2xl overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-black/8 dark:border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-[#C65D3B]" />
                <span className="text-xs font-display font-bold">
                  Ambil Foto Langsung (Kamera)
                </span>
              </div>
              <button
                type="button"
                onClick={handleCloseCameraModal}
                className="p-1 text-neutral-400 hover:text-neutral-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              {cameraError ? (
                <div className="p-4 rounded-md bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300 space-y-2 text-center">
                  <p>{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      handleCloseCameraModal();
                      cameraNativeInputRef.current?.click();
                    }}
                    className="px-3 py-1.5 rounded-xs bg-[#C65D3B] text-white font-semibold cursor-pointer"
                  >
                    Buka Kamera Perangkat (Native)
                  </button>
                </div>
              ) : (
                <div className="relative rounded-lg overflow-hidden bg-black aspect-video flex items-center justify-center">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleSwitchCameraFacing}
                  className="px-3 py-1.5 rounded-xs bg-[#F3F1ED] dark:bg-[#22201E] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Putar Kamera</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      handleCloseCameraModal();
                      cameraNativeInputRef.current?.click();
                    }}
                    className="px-2.5 py-1.5 rounded-xs bg-[#F3F1ED] dark:bg-[#22201E] text-[11px] font-medium cursor-pointer"
                  >
                    Kamera HP
                  </button>
                  {!cameraError && (
                    <button
                      type="button"
                      onClick={handleCaptureCameraPhoto}
                      className="px-4 py-1.5 rounded-xs bg-[#C65D3B] hover:bg-[#b24f2f] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Jepret Foto</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* RIGHT ARTIFACT LIVE PREVIEW PANEL */}
      {activeArtifact && (
        <aside className="w-80 sm:w-96 border-l border-black/8 dark:border-white/10 flex flex-col bg-[#F9F9F9] dark:bg-[#18191e] shrink-0">
          <div className="h-11 px-3 border-b border-black/8 dark:border-white/10 flex items-center justify-between">
            <span className="text-xs font-display font-bold truncate">
              {activeArtifact.title}
            </span>
            <button
              type="button"
              onClick={() => setActiveArtifact(null)}
              className="p-1 text-neutral-400 hover:text-neutral-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {(activeArtifact.language === 'html' ||
              activeArtifact.language === 'svg') && (
              <iframe
                title="Artifact Sandbox"
                sandbox="allow-scripts"
                srcDoc={activeArtifact.code}
                className="w-full h-56 rounded-xs bg-white border border-black/10"
              />
            )}
            <pre className="p-2.5 rounded-xs bg-white dark:bg-[#161311] border border-black/8 dark:border-white/10 font-mono text-[10.5px] overflow-x-auto whitespace-pre-wrap">
              {activeArtifact.code}
            </pre>
          </div>
        </aside>
      )}

      {/* ROLE LIBRARY MODAL */}
      {isRoleModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-lg bg-[#FFFFFF] dark:bg-[#161311] border border-black/15 dark:border-white/15 shadow-xl overflow-hidden flex flex-col max-h-[85dvh]">
            <div className="px-4 py-3 border-b border-black/8 dark:border-white/10 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-display font-bold">
                  Manajemen Peran AI (Role Library)
                </h3>
                <p className="text-[10.5px] text-neutral-400">
                  Pilih peran aktif, edit instruksi sistem, atau impor file Role (.md / .json)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsRoleModalOpen(false)}
                className="p-1 text-neutral-400 hover:text-neutral-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={openCreateRoleForm}
                    className="px-2.5 py-1.5 rounded-xs bg-[#C65D3B] text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Buat Peran Baru</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => roleImportInputRef.current?.click()}
                    className="px-2.5 py-1.5 rounded-xs bg-[#F3F1ED] dark:bg-[#22201E] text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <FileUp className="w-3 h-3 text-[#C65D3B]" />
                    <span>Impor (.MD / .JSON)</span>
                  </button>
                  <input
                    ref={roleImportInputRef}
                    type="file"
                    accept=".md,.markdown,.json"
                    onChange={handleImportRoleFile}
                    className="hidden"
                  />
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleExportRolesJson}
                    className="px-2 py-1.5 rounded-xs bg-[#F3F1ED] dark:bg-[#22201E] text-[10.5px] flex items-center gap-1 cursor-pointer"
                  >
                    <FileDown className="w-3 h-3" />
                    <span>Ekspor JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetDefaultRoles}
                    className="px-2 py-1.5 rounded-xs bg-[#F3F1ED] dark:bg-[#22201E] text-[10.5px] text-neutral-500 hover:text-[#1C1B1A] flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset Default</span>
                  </button>
                </div>
              </div>

              {(editingRole !== null || roleFormName !== '' || roleFormPrompt !== '') && (
                <form
                  onSubmit={handleSaveRoleForm}
                  className="p-3 rounded-md bg-[#F9F9F9] dark:bg-[#1d1c1a] border border-[#C65D3B]/40 space-y-2.5 text-xs"
                >
                  <div className="font-semibold text-[#C65D3B]">
                    {editingRole ? `Edit Peran: ${editingRole.name}` : 'Tambah Peran Kustom'}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      required
                      value={roleFormName}
                      onChange={(e) => setRoleFormName(e.target.value)}
                      placeholder="Nama Peran..."
                      className="px-2.5 py-1.5 rounded-xs bg-white dark:bg-[#161311] border border-black/10 dark:border-white/10"
                    />
                    <input
                      type="text"
                      value={roleFormDesc}
                      onChange={(e) => setRoleFormDesc(e.target.value)}
                      placeholder="Deskripsi singkat..."
                      className="px-2.5 py-1.5 rounded-xs bg-white dark:bg-[#161311] border border-black/10 dark:border-white/10"
                    />
                    <div className="flex items-center gap-2 px-2 py-1 rounded-xs bg-white dark:bg-[#161311] border border-black/10 dark:border-white/10">
                      <span className="text-[10px] text-neutral-400">
                        Temp: {roleFormTemp}
                      </span>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.1"
                        value={roleFormTemp}
                        onChange={(e) => setRoleFormTemp(parseFloat(e.target.value))}
                        className="flex-1 accent-[#C65D3B]"
                      />
                    </div>
                  </div>
                  <textarea
                    rows={4}
                    required
                    value={roleFormPrompt}
                    onChange={(e) => setRoleFormPrompt(e.target.value)}
                    placeholder="Tulis System Prompt untuk peran ini..."
                    className="w-full p-2 rounded-xs bg-white dark:bg-[#161311] border border-black/10 dark:border-white/10 font-mono text-[11px]"
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingRole(null);
                        setRoleFormName('');
                        setRoleFormPrompt('');
                      }}
                      className="px-2.5 py-1 text-[11px] text-neutral-500 cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      className="px-3 py-1 rounded-xs bg-[#C65D3B] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Simpan Peran
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-2">
                {roles.map((r) => {
                  const isSelected = r.id === activeRoleId;
                  return (
                    <div
                      key={r.id}
                      className={`p-3 rounded-md border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                        isSelected
                          ? 'bg-[#C65D3B]/10 border-[#C65D3B]/40'
                          : 'bg-[#F9F9F9] dark:bg-[#1d1c1a] border-black/6 dark:border-white/8'
                      }`}
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold">{r.name}</span>
                          <span className="px-1.5 py-0.5 rounded-xs bg-black/5 dark:bg-white/5 font-mono text-[9.5px] text-neutral-500">
                            Temp: {r.temperature ?? 0.3}
                          </span>
                        </div>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          {r.description}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('medium');
                            setActiveRoleId(r.id);
                            setTemperature(r.temperature ?? 0.2);
                            setIsRoleModalOpen(false);
                          }}
                          className={`px-2.5 py-1 rounded-xs text-[10.5px] font-semibold cursor-pointer ${
                            isSelected
                              ? 'bg-[#C65D3B] text-white'
                              : 'bg-white dark:bg-[#161311] border border-black/10 dark:border-white/10 hover:border-[#C65D3B]'
                          }`}
                        >
                          {isSelected ? 'Aktif' : 'Terapkan Peran'}
                        </button>
                        <button
                          type="button"
                          title="Ekspor ke .MD"
                          onClick={() => handleExportSingleRoleMd(r)}
                          className="p-1.5 rounded-xs bg-white dark:bg-[#161311] border border-black/8 dark:border-white/10 text-neutral-500 hover:text-[#1C1B1A] cursor-pointer"
                        >
                          <FileDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title="Edit Peran"
                          onClick={() => openEditRoleForm(r)}
                          className="p-1.5 rounded-xs bg-white dark:bg-[#161311] border border-black/8 dark:border-white/10 text-neutral-500 hover:text-[#1C1B1A] cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                        {roles.length > 1 && (
                          <button
                            type="button"
                            title="Hapus Peran"
                            onClick={() => handleDeleteRole(r.id)}
                            className="p-1.5 rounded-xs bg-white dark:bg-[#161311] border border-black/8 dark:border-white/10 text-neutral-500 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DYNAMIC PROVIDER & SERVER CONFIGURATION MODAL */}
      {serverModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 overflow-hidden"
          onClick={() => setServerModalOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[92dvh] sm:max-h-[88dvh] rounded-2xl bg-[#FFFFFF] dark:bg-[#161311] border border-black/15 dark:border-white/15 shadow-2xl flex flex-col overflow-hidden text-xs my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sticky Header */}
            <div className="px-4 py-3 border-b border-black/8 dark:border-white/10 flex items-center justify-between shrink-0 bg-[#FFFFFF] dark:bg-[#161311] z-10">
              <div className="min-w-0 pr-2">
                <h3 className="text-sm font-display font-bold text-[#1C1B1A] dark:text-[#F2EFE9] truncate">
                  {providerTab === 'gemini'
                    ? 'Pengaturan Server Google Gemini'
                    : providerTab === 'qwen'
                    ? 'Pengaturan Server OpenRouter / Qwen'
                    : 'Pengaturan Server Local LM Studio'}
                </h3>
                <p className="text-[10.5px] text-neutral-400 mt-0.5 truncate">
                  Konfigurasi modul mengikuti provider yang sedang aktif
                </p>
              </div>
              <button
                type="button"
                onClick={() => setServerModalOpen(false)}
                className="p-1.5 rounded-lg bg-black/5 dark:bg-white/10 text-neutral-600 dark:text-neutral-300 hover:bg-rose-500 hover:text-white dark:hover:bg-rose-500 transition-colors cursor-pointer shrink-0"
                aria-label="Tutup pengaturan modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Content Body */}
            <div className="flex-1 overflow-y-auto custom-scrollbar p-3.5 sm:p-4 space-y-3.5 overscroll-contain">
              {/* Provider Switcher inside Modal */}
              <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xs bg-[#F3F1ED] dark:bg-[#22201E]">
              {(
                [
                  { id: 'gemini', label: 'Google Gemini' },
                  { id: 'qwen', label: 'OpenRouter' },
                  { id: 'local', label: 'Local LM' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setProviderTab(tab.id)}
                  className={`py-1 px-1.5 rounded-xs text-[10px] font-medium transition-colors cursor-pointer ${
                    providerTab === tab.id
                      ? 'bg-[#C65D3B] text-white font-semibold'
                      : 'text-neutral-500 hover:text-[#1C1B1A] dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Dynamic Provider-Specific Connection Panel */}
            {providerTab === 'gemini' ? (
              <div className="p-3 rounded-md bg-[#F9F9F9] dark:bg-[#1d1c1a] border border-black/8 dark:border-white/10 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#1C1B1A] dark:text-[#F2EFE9]">
                    Status Koneksi Gemini Cloud
                  </span>
                  <span className="px-2 py-0.5 rounded-xs bg-emerald-600/15 text-emerald-700 dark:text-emerald-400 font-mono text-[10px] font-semibold">
                    Default Server Aktif
                  </span>
                </div>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                  Terhubung aman via server (<code className="font-mono text-[#C65D3B]">GEMINI_API_KEY</code>) dengan proteksi <strong>TTFT Timeout 13 detik per model</strong> dan rantai <strong>Auto-Fallback Cerdas</strong> (<code className="font-mono">gemini-3.5-flash-lite</code> → <code className="font-mono">gemini-2.5-flash</code> → <code className="font-mono">gemini-4-hydrogen</code>).
                </p>
                <div className="text-[10.5px] font-mono text-neutral-400 pt-1 border-t border-black/6 dark:border-white/8 flex items-center justify-between">
                  <span>Model Aktif: <strong className="text-[#C65D3B]">{activeModelObj.name}</strong></span>
                  <span>Role Temp: <strong>{activeRoleObj.temperature ?? 0.2}</strong></span>
                </div>
              </div>
            ) : providerTab === 'qwen' ? (
              <div className="space-y-2.5">
                <div className="p-3 rounded-md bg-[#F9F9F9] dark:bg-[#1d1c1a] border border-black/8 dark:border-white/10 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-[#1C1B1A] dark:text-[#F2EFE9]">
                      Status Koneksi OpenRouter Cloud
                    </span>
                    <span className="px-2 py-0.5 rounded-xs bg-cyan-600/15 text-cyan-700 dark:text-cyan-400 font-mono text-[10px] font-semibold">
                      Auto-Fallback 6 Model
                    </span>
                  </div>
                  <p className="text-[10.5px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                    Terintegrasi via endpoint <code className="font-mono text-[#C65D3B]">/api/openrouter/stream</code> dengan 6 model aktif OpenRouter (<code className="font-mono">openrouter/free</code> → <code className="font-mono">Gemma 4 31B</code> → <code className="font-mono">Nemotron 3 Ultra 550B</code> → <code className="font-mono">Nemotron 3 Super 120B</code>) serta <strong>Cross-Provider Auto-Rescue</strong> ke Gemini 2.5 Flash jika jaringan OpenRouter sedang penuh.
                  </p>
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">
                    Endpoint OpenRouter / Compatible Gateway
                  </label>
                  <input
                    type="text"
                    value={serverConfig.qwenEndpoint}
                    onChange={(e) =>
                      setServerConfig((prev) => ({
                        ...prev,
                        qwenEndpoint: e.target.value,
                      }))
                    }
                    placeholder="https://openrouter.ai/api/v1/chat/completions"
                    className="w-full px-2.5 py-1.5 rounded-xs bg-[#F3F1ED] dark:bg-[#22201E] border border-black/10 dark:border-white/10 font-mono text-[11px]"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-3.5">
                {/* 1. Endpoint & Server Connection Presets */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-medium text-[#1C1B1A] dark:text-[#F2EFE9]">
                      Endpoint Server AI Lokal
                    </label>
                    <div className="flex items-center gap-1 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          const ep = 'https://api.vinns.my.id';
                          setServerConfig((prev) => ({ ...prev, localEndpoint: ep }));
                          handleDetectLocalModels(ep);
                        }}
                        className="px-1.5 py-0.5 rounded-xs bg-[#C65D3B]/10 hover:bg-[#C65D3B]/20 text-[9.5px] font-mono text-[#C65D3B] border border-[#C65D3B]/30 cursor-pointer font-bold"
                        title="Cloudflare Tunnel (api.vinns.my.id)"
                      >
                        api.vinns.my.id (Tunnel)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const ep = 'http://localhost:1234';
                          setServerConfig((prev) => ({ ...prev, localEndpoint: ep }));
                          handleDetectLocalModels(ep);
                        }}
                        className="px-1.5 py-0.5 rounded-xs bg-[#F3F1ED] dark:bg-[#22201E] hover:bg-black/10 dark:hover:bg-white/10 text-[9.5px] font-mono text-neutral-600 dark:text-neutral-300 border border-black/8 dark:border-white/10 cursor-pointer"
                        title="Preset port default LM Studio"
                      >
                        LM Studio (:1234)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const ep = 'http://localhost:11434';
                          setServerConfig((prev) => ({ ...prev, localEndpoint: ep }));
                          handleDetectLocalModels(ep);
                        }}
                        className="px-1.5 py-0.5 rounded-xs bg-[#F3F1ED] dark:bg-[#22201E] hover:bg-black/10 dark:hover:bg-white/10 text-[9.5px] font-mono text-neutral-600 dark:text-neutral-300 border border-black/8 dark:border-white/10 cursor-pointer"
                        title="Preset port default Ollama"
                      >
                        Ollama (:11434)
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={serverConfig.localEndpoint}
                      onChange={(e) =>
                        setServerConfig((prev) => ({
                          ...prev,
                          localEndpoint: e.target.value,
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleDetectLocalModels();
                        }
                      }}
                      placeholder="https://api.vinns.my.id atau http://localhost:1234"
                      className="flex-1 px-2.5 py-1.5 rounded-xs bg-[#F3F1ED] dark:bg-[#22201E] border border-black/10 dark:border-white/10 font-mono text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => handleDetectLocalModels()}
                      disabled={isDetectingModels}
                      className="px-3 py-1.5 rounded-xs bg-[#C65D3B] hover:bg-[#b24f2f] text-white text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${
                          isDetectingModels ? 'animate-spin' : ''
                        }`}
                      />
                      <span>{isDetectingModels ? 'Memindai...' : 'Deteksi Model'}</span>
                    </button>
                  </div>

                  {/* Status Banner Deteksi Server */}
                  {detectionStatus && (
                    <div
                      className={`p-2 rounded-xs text-[10.5px] flex items-center justify-between gap-2 border ${
                        detectionStatus.includes('Terhubung')
                          ? 'bg-emerald-500/10 border-emerald-600/30 text-emerald-800 dark:text-emerald-300'
                          : 'bg-amber-500/10 border-amber-600/30 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 truncate">
                        {detectionStatus.includes('Terhubung') ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        )}
                        <span className="truncate">{detectionStatus}</span>
                      </div>
                      {serverConfig.lastServerType && (
                        <span className="font-mono text-[9px] uppercase px-1 rounded-xs bg-black/5 dark:bg-white/10 shrink-0">
                          {serverConfig.lastServerType}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* 2. Auto-Load Toggle Switch */}
                <div className="p-2.5 rounded-md bg-[#F9F9F9] dark:bg-[#1d1c1a] border border-black/8 dark:border-white/10">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={serverConfig.autoLoadOnSelect !== false}
                      onChange={(e) =>
                        setServerConfig((prev) => ({
                          ...prev,
                          autoLoadOnSelect: e.target.checked,
                        }))
                      }
                      className="mt-0.5 w-4 h-4 accent-[#C65D3B] rounded-xs cursor-pointer"
                    />
                    <div className="space-y-0.5">
                      <div className="text-[11px] font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] flex items-center gap-1.5">
                        <span>Auto-Load Model saat Dipilih</span>
                        <span className="px-1.5 py-0.2 rounded-xs bg-[#C65D3B]/10 text-[#C65D3B] font-mono text-[9px] font-bold">
                          Rekomendasi
                        </span>
                      </div>
                      <p className="text-[10px] text-neutral-500 dark:text-neutral-400 leading-normal">
                        Otomatis memuat bobot model ke VRAM/RAM server lokal ketika Anda memilih model yang belum aktif, sehingga langsung siap digunakan tanpa error 404/not-loaded.
                      </p>
                    </div>
                  </label>
                </div>

                {/* 3. Daftar Model Terdeteksi & Kontrol Load ke VRAM */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-medium">
                    <span className="text-[#1C1B1A] dark:text-[#F2EFE9]">
                      Daftar Model Server Lokal ({serverConfig.detectedLocalModels?.length || 0})
                    </span>
                    <span className="text-[10px] font-mono text-neutral-500">
                      {(serverConfig.detectedLocalModels || []).filter((m) => m.isLoaded).length} Aktif di VRAM
                    </span>
                  </div>

                  {(!serverConfig.detectedLocalModels ||
                    serverConfig.detectedLocalModels.length === 0) ? (
                    <div className="p-3 text-center rounded-xs bg-[#F3F1ED] dark:bg-[#22201E] border border-black/6 dark:border-white/8 text-[11px] text-neutral-500 space-y-1.5">
                      <p>Belum ada model terdeteksi di server.</p>
                      <p className="text-[10px] text-neutral-400">
                        Pastikan LM Studio atau Ollama sedang berjalan, lalu klik <strong>Deteksi Model</strong> di atas.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-52 overflow-y-auto custom-scrollbar pr-0.5">
                      {serverConfig.detectedLocalModels.map((m) => {
                        const isSelected = m.id === selectedModelId;
                        const isCurrentlyLoading =
                          isLoadingLocalModel && loadingLocalModelId === m.id;

                        return (
                          <div
                            key={m.id}
                            className={`p-2 rounded-xs border transition-colors flex items-center justify-between gap-2 ${
                              isSelected
                                ? 'bg-[#C65D3B]/8 border-[#C65D3B]/35'
                                : 'bg-[#F9F9F9] dark:bg-[#1d1c1a] border-black/8 dark:border-white/10'
                            }`}
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono text-[11px] font-bold text-[#1C1B1A] dark:text-[#F2EFE9] truncate max-w-[200px]">
                                  {m.name}
                                </span>
                                <span
                                  className={`px-1.5 py-0.2 rounded-xs text-[9px] font-mono font-semibold shrink-0 ${
                                    m.isLoaded
                                      ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-400 border border-emerald-600/30'
                                      : 'bg-black/5 dark:bg-white/10 text-neutral-500'
                                  }`}
                                >
                                  {m.isLoaded ? '🟢 Aktif di VRAM' : '⚪ Di Disk'}
                                </span>
                              </div>

                              {/* Specs Chips: Parameter, Quant, Size */}
                              <div className="flex items-center gap-1.5 text-[9.5px] font-mono text-neutral-500 dark:text-neutral-400 flex-wrap">
                                {m.parameterSize && (
                                  <span className="px-1 py-0.2 rounded-xs bg-black/5 dark:bg-white/5">
                                    {m.parameterSize}
                                  </span>
                                )}
                                {m.quantization && (
                                  <span className="px-1 py-0.2 rounded-xs bg-black/5 dark:bg-white/5">
                                    {m.quantization}
                                  </span>
                                )}
                                {m.sizeFormatted && (
                                  <span className="px-1 py-0.2 rounded-xs bg-black/5 dark:bg-white/5">
                                    {m.sizeFormatted}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Action Buttons: Load ke VRAM / Pilih Model */}
                            <div className="shrink-0 flex items-center gap-1">
                              {m.isLoaded ? (
                                isSelected ? (
                                  <span className="px-2 py-1 rounded-xs bg-emerald-600/15 text-emerald-700 dark:text-emerald-400 text-[10px] font-semibold flex items-center gap-1">
                                    <Check className="w-3 h-3" />
                                    <span>Aktif</span>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleSelectModel(m)}
                                    className="px-2 py-1 rounded-xs bg-black/6 dark:bg-white/8 hover:bg-[#C65D3B] hover:text-white text-[10px] font-semibold transition-colors cursor-pointer"
                                  >
                                    Pilih
                                  </button>
                                )
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleLoadSpecificModel(m.id)}
                                  disabled={isLoadingLocalModel}
                                  className="px-2 py-1 rounded-xs bg-[#C65D3B] hover:bg-[#b24f2f] text-white text-[10px] font-semibold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  {isCurrentlyLoading ? (
                                    <>
                                      <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                                      <span>Memuat...</span>
                                    </>
                                  ) : (
                                    <>
                                      <Zap className="w-2.5 h-2.5" />
                                      <span>Load ke VRAM</span>
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 4. Tarik Model Baru via Ollama Pull */}
                <div className="space-y-1.5 pt-1 border-t border-black/8 dark:border-white/10">
                  <label className="text-[11px] font-medium text-[#1C1B1A] dark:text-[#F2EFE9] flex items-center justify-between">
                    <span>Tarik Model Baru (Ollama Pull)</span>
                    <span className="text-[9.5px] font-mono text-neutral-400">Contoh: qwen2.5:3b, llama3.2:1b</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={pullModelInput}
                      onChange={(e) => setPullModelInput(e.target.value)}
                      placeholder="Nama model (misal: qwen2.5:3b atau deepseek-r1:8b)"
                      className="flex-1 px-2.5 py-1.5 rounded-xs bg-[#F3F1ED] dark:bg-[#22201E] border border-black/10 dark:border-white/10 font-mono text-[11px]"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handlePullModel();
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={handlePullModel}
                      disabled={isPullingModel || !pullModelInput.trim()}
                      className="px-3 py-1.5 rounded-xs bg-neutral-800 dark:bg-neutral-200 text-white dark:text-neutral-900 text-[11px] font-semibold flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      <Download className={`w-3.5 h-3.5 ${isPullingModel ? 'animate-bounce' : ''}`} />
                      <span>{isPullingModel ? 'Menarik...' : 'Tarik'}</span>
                    </button>
                  </div>
                  {pullModelStatus && (
                    <div className="text-[10px] font-mono text-neutral-500 dark:text-neutral-400">
                      {pullModelStatus}
                    </div>
                  )}
                </div>

                {/* 5. Local LM Hardware & Context Parameters */}
                <div className="space-y-3 pt-2 border-t border-black/8 dark:border-white/10">
                  <div>
                    <div className="flex justify-between text-[11px] font-medium mb-1">
                      <span>Temperature (Kreativitas vs Presisi)</span>
                      <span className="font-mono text-[#C65D3B]">{temperature}</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={temperature}
                      onChange={(e) => setTemperature(parseFloat(e.target.value))}
                      className="w-full accent-[#C65D3B]"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] font-medium mb-1">
                      <span>Batas Context Window (Token Budget VRAM Lokal)</span>
                      <span className="font-mono text-[#C65D3B]">{contextWindow} tok</span>
                    </div>
                    <input
                      type="range"
                      min="2048"
                      max="16384"
                      step="1024"
                      value={contextWindow}
                      onChange={(e) => setContextWindow(parseInt(e.target.value, 10))}
                      className="w-full accent-[#C65D3B]"
                    />
                  </div>
                </div>
              </div>
            )}

            </div>

            {/* Sticky Footer */}
            <div className="px-4 py-2.5 border-t border-black/8 dark:border-white/10 flex items-center justify-between gap-2 shrink-0 bg-[#F9F9F9] dark:bg-[#1E1D1B] z-10">
              <span className="text-[10.5px] text-neutral-400 truncate">
                {providerTab === 'local'
                  ? `${serverConfig.detectedLocalModels?.length || 0} model lokal terdeteksi`
                  : 'Siap digunakan'}
              </span>
              <button
                type="button"
                onClick={() => setServerModalOpen(false)}
                className="px-4 py-1.5 rounded-xs bg-[#C65D3B] hover:bg-[#b24f2f] text-white text-xs font-semibold cursor-pointer shadow-xs transition-colors shrink-0"
              >
                Tutup & Selesai
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
