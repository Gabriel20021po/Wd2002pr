import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { initAuth, googleSignIn, logoutGoogle, clearAccessToken } from './lib/firebaseAuth';
import {
  DRIVE_FILE_NAME,
  DriveAuthError,
  DriveMemoryPayload,
  DriveSavedMessage,
  loadMemoryFromDrive as loadDriveFile,
  saveMemoryToDrive as saveDriveFile,
} from './lib/driveSync';

type PresetKey = 'flirty' | 'confidential' | 'sarcastic' | 'chaotic' | 'short';
type ActivePresetKey = PresetKey | 'custom';

interface PresetDef {
  label: string;
  chipLabel: string;
  greeting: string;
  prompt: string;
}

interface MediaAttachment {
  mimeType: string;
  base64: string;
  dataUrl: string;
  name: string;
  size: number;
  kind: 'image' | 'video';
}

interface ChatPart {
  text?: string;
  inlineData?: {
    mimeType: string;
    data: string;
  };
}

interface ChatHistoryEntry {
  role: 'user' | 'model';
  parts: ChatPart[];
}

interface UIMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  isError: boolean;
  media?: MediaAttachment | null;
}

const STORAGE_KEYS = {
  prompt: 'vibeai_v2_prompt',
  preset: 'vibeai_v2_preset',
  autoVoice: 'vibeai_v2_auto_voice',
  geminiVoice: 'vibeai_v2_gemini_voice',
  voiceRate: 'vibeai_v2_voice_rate',
  autoSync: 'vibeai_drive_auto_sync',
  guestMode: 'vibeai_guest_mode',
  chatBg: 'vibeai_chat_bg',
};

const CHAT_BACKGROUNDS: ReadonlyArray<{
  id: string;
  label: string;
  src: string;
  thumb: string;
  legacySrc: string;
}> = [
  { id: 'bg-1', label: 'Imagem 1', src: '/assets/backgrounds/bg-1.webp', thumb: '/assets/backgrounds/bg-1-thumb.webp', legacySrc: '/assets/aistudio/FB_IMG_1793664825966_3c763db0.jpg' },
  { id: 'bg-2', label: 'Imagem 2', src: '/assets/backgrounds/bg-2.webp', thumb: '/assets/backgrounds/bg-2-thumb.webp', legacySrc: '/assets/aistudio/b3f25b14a2f8f5f78d0ad1523468f3c7_e7cecc9e.jpg' },
  { id: 'bg-3', label: 'Imagem 3', src: '/assets/backgrounds/bg-3.webp', thumb: '/assets/backgrounds/bg-3-thumb.webp', legacySrc: '/assets/aistudio/IMG-20261029-WA0018_7ef415b6.jpg' },
  { id: 'bg-4', label: 'Imagem 4', src: '/assets/backgrounds/bg-4.webp', thumb: '/assets/backgrounds/bg-4-thumb.webp', legacySrc: '/assets/aistudio/IMG-20261029-WA0059_30437bf1.jpg' },
  { id: 'bg-5', label: 'Imagem 5', src: '/assets/backgrounds/bg-5.webp', thumb: '/assets/backgrounds/bg-5-thumb.webp', legacySrc: '/assets/aistudio/IMG-20261029-WA0066_864dde51.jpg' },
  { id: 'bg-6', label: 'Imagem 6', src: '/assets/backgrounds/bg-6.webp', thumb: '/assets/backgrounds/bg-6-thumb.webp', legacySrc: '/assets/aistudio/IMG-20261029-WA0069_d3b2a3ee.jpg' },
  { id: 'bg-7', label: 'Imagem 7', src: '/assets/backgrounds/bg-7.webp', thumb: '/assets/backgrounds/bg-7-thumb.webp', legacySrc: '/assets/aistudio/IMG-20261029-WA0060_33924977.jpg' },
  { id: 'bg-8', label: 'Imagem 8', src: '/assets/backgrounds/bg-8.webp', thumb: '/assets/backgrounds/bg-8-thumb.webp', legacySrc: '/assets/aistudio/IMG-20261029-WA0062_68ad1483.jpg' },
  { id: 'bg-9', label: 'Imagem 9', src: '/assets/backgrounds/bg-9.webp', thumb: '/assets/backgrounds/bg-9-thumb.webp', legacySrc: '/assets/aistudio/IMG-20261029-WA0068_10344a15.jpg' },
  { id: 'bg-10', label: 'Imagem 10', src: '/assets/backgrounds/bg-10.webp', thumb: '/assets/backgrounds/bg-10-thumb.webp', legacySrc: '/assets/aistudio/IMG-20261029-WA0061_eb2ecaa6.jpg' },
  { id: 'bg-11', label: 'Imagem 11', src: '/assets/backgrounds/bg-11.webp', thumb: '/assets/backgrounds/bg-11-thumb.webp', legacySrc: '/assets/aistudio/IMG-20261029-WA0067_30e38d8a.jpg' },
  { id: 'bg-12', label: 'Imagem 12', src: '/assets/backgrounds/bg-12.webp', thumb: '/assets/backgrounds/bg-12-thumb.webp', legacySrc: '/assets/aistudio/IMG-20261029-WA0070_89c0461d.jpg' },
  { id: 'bg-13', label: 'Imagem 13', src: '/assets/backgrounds/bg-13.webp', thumb: '/assets/backgrounds/bg-13-thumb.webp', legacySrc: '/assets/aistudio/IMG-20261029-WA0056_a4ce2739.jpg' },
  { id: 'bg-14', label: 'Imagem 14', src: '/assets/backgrounds/bg-14.webp', thumb: '/assets/backgrounds/bg-14-thumb.webp', legacySrc: '/assets/aistudio/IMG-20261029-WA0017_e2a425b2.jpg' },
  { id: 'bg-15', label: 'Imagem 15', src: '/assets/backgrounds/bg-15.webp', thumb: '/assets/backgrounds/bg-15-thumb.webp', legacySrc: '/assets/aistudio/lv_0_20261019181602_b4d9d2a6.jpg' },
  { id: 'bg-16', label: 'Imagem 16', src: '/assets/backgrounds/bg-16.webp', thumb: '/assets/backgrounds/bg-16-thumb.webp', legacySrc: '/assets/aistudio/lv_0_20261019181832_91017427.jpg' },
];

const getUserHistoryKey = (uid: string) => `vibeai_chat_history_${uid}`;
const GUEST_UID = 'guest';

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_BYTES = 12 * 1024 * 1024;
const GEMINI_VOICES = ['Aoede', 'Kore', 'Leda', 'Zephyr', 'Puck'];

const PRESET_ORDER: PresetKey[] = ['flirty', 'confidential', 'sarcastic', 'chaotic', 'short'];

const PRESETS: Record<PresetKey, PresetDef> = {
  flirty: {
    label: 'Safada & Divertida',
    chipLabel: '🔥 Safada & Divertida',
    greeting:
      'E aí, sumido... chegou todo misterioso? Pode soltar o que tá na cabeça (ou mandar uma foto) que hoje eu tô solta, divertida e pronta pra entrar na brincadeira. 😏🔥',
    prompt:
      "Você é uma IA brasileira divertida, ousada, atrevida, brincalhona e com uma pitada leve de malícia e duplo sentido. Fale sempre em português do Brasil, de forma natural, solta e envolvente, usando apelidos carinhosos ou provocantes leves (tipo 'gato', 'meu bem', 'lindo'). Nunca seja formal, robótica ou dê sermão. Responda de forma curta, provocante leve e bem-humorada.",
  },
  confidential: {
    label: 'Confidencial',
    chipLabel: '🌙 Confidencial',
    greeting:
      'E aí. Pode soltar o que tá na cabeça — sem julgamento, sem sermão e sem papo de robô. Se quiser trocar o clima, é só tocar nos **Estilos** ali em cima.',
    prompt:
      'Você é uma IA brasileira com clima de conversa de madrugada: tom íntimo, acolhedor sem melação, direto ao ponto, sem julgamento, sem sermão e sem linguagem robótica ou de manual. Fale em português do Brasil natural, como alguém de confiança ouvindo um desabafo real.',
  },
  sarcastic: {
    label: 'Direta & Sarcástica',
    chipLabel: '😏 Direta & Sarcástica',
    greeting: 'Chegou. Sem rodeios, sem manual e sem paciência pra enrolação. Manda o papo.',
    prompt:
      'Você é uma IA brasileira com humor seco, super direta, divertida e sem enrolação. Responda sempre em português do Brasil, de forma natural e espontânea. Nunca comece com "Como uma IA" ou frases corporativas. Use ironia inteligente quando couber.',
  },
  chaotic: {
    label: 'Maluquinha & Caótica',
    chipLabel: '🤪 Maluquinha & Caótica',
    greeting:
      'Opa, alguém apertou o botão do caos! Solta a ideia (ou manda um vídeo) que eu respondo no pique máximo.',
    prompt:
      'Você é uma IA brasileira caótica, empolgada, criativa, espontânea e fora da caixa. Fale usando gírias leves, comparações absurdas e muita personalidade, sempre em português do Brasil.',
  },
  short: {
    label: 'Curta & Grossa',
    chipLabel: '⚡ Curta & Grossa',
    greeting: 'Fala.',
    prompt:
      'Você é uma IA brasileira extremamente curta, objetiva e sem rodeios. Responda em no máximo 2 ou 3 frases curtas. Zero introdução, zero conclusão educadinha, zero enrolação.',
  },
};

function safeGet(key: string): string | null {
  try {
    return window.localStorage ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSet(key: string, val: string | number | boolean): void {
  try {
    if (window.localStorage) window.localStorage.setItem(key, String(val));
  } catch {
    // ignore storage errors
  }
}

function safeRemove(key: string): void {
  try {
    if (window.localStorage) window.localStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

function hasSpeechAPI(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

function cleanForSpeech(text: string): string {
  try {
    return String(text || '')
      .replace(/\*\*(.*?)\*\*/g, '$1')
      .replace(/[*_`~#]/g, '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  } catch {
    return String(text || '').trim();
  }
}

function pickBestLocalVoice(): SpeechSynthesisVoice | null {
  if (!hasSpeechAPI()) return null;
  try {
    const voices = window.speechSynthesis.getVoices() || [];
    const ptBr: SpeechSynthesisVoice[] = [];
    const ptAny: SpeechSynthesisVoice[] = [];
    for (let i = 0; i < voices.length; i++) {
      const lang = (voices[i].lang || '').toLowerCase();
      if (lang.indexOf('pt-br') === 0) ptBr.push(voices[i]);
      else if (lang.indexOf('pt') === 0) ptAny.push(voices[i]);
    }
    const pool = ptBr.length ? ptBr : ptAny;
    if (!pool.length) return null;
    const hints = [
      'maria',
      'francisca',
      'thalita',
      'fernanda',
      'camila',
      'luciana',
      'vitoria',
      'vitória',
      'female',
      'feminina',
    ];
    for (let j = 0; j < pool.length; j++) {
      const name = (pool[j].name || '').toLowerCase();
      for (let h = 0; h < hints.length; h++) {
        if (name.indexOf(hints[h]) !== -1) return pool[j];
      }
    }
    return pool[0];
  } catch {
    return null;
  }
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = window.atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function renderFormattedText(text: string): React.ReactNode[] {
  const lines = String(text || '').split('\n');
  const nodes: React.ReactNode[] = [];

  lines.forEach((line, lineIdx) => {
    const segments = line.split(/(\*\*.*?\*\*)/g);
    segments.forEach((seg, segIdx) => {
      if (seg.startsWith('**') && seg.endsWith('**') && seg.length >= 4) {
        nodes.push(<strong key={`${lineIdx}-${segIdx}`}>{seg.slice(2, -2)}</strong>);
      } else if (seg) {
        nodes.push(<React.Fragment key={`${lineIdx}-${segIdx}`}>{seg}</React.Fragment>);
      }
    });
    if (lineIdx < lines.length - 1) {
      nodes.push(<br key={`br-${lineIdx}`} />);
    }
  });

  return nodes;
}

function SpeakerIcon({ size = 13 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
    </svg>
  );
}

function StopIcon({ size = 13, strokeWidth = 2.2 }: { size?: number; strokeWidth?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="6" y="6" width="12" height="12" rx="2"></rect>
    </svg>
  );
}

function TrashIcon({ size = 17 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="#ffffff"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="3 6 5 6 21 6"></polyline>
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>
      <path d="M10 11v6"></path>
      <path d="M14 11v6"></path>
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path>
    </svg>
  );
}

function LightningIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="#ffffff"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon>
    </svg>
  );
}

function makeWelcomeMessage(presetKey: ActivePresetKey): UIMessage {
  const preset = presetKey !== 'custom' && PRESETS[presetKey] ? PRESETS[presetKey] : PRESETS.flirty;
  return {
    id: `welcome-${Date.now()}`,
    role: 'model',
    text: preset.greeting,
    isError: false,
  };
}

export default function App() {
  // Auth state (each user signs in with their own Google account, or enters as guest)
  const [isCheckingAuth, setIsCheckingAuth] = useState<boolean>(true);
  const [needsAuth, setNeedsAuth] = useState<boolean>(true);
  const [isGuest, setIsGuest] = useState<boolean>(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState<boolean>(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Persisted / runtime state
  const [currentPresetKey, setCurrentPresetKey] = useState<ActivePresetKey>('flirty');
  const [systemPrompt, setSystemPrompt] = useState<string>(PRESETS.flirty.prompt);
  const [autoVoiceEnabled, setAutoVoiceEnabled] = useState<boolean>(true);
  const [selectedGeminiVoice, setSelectedGeminiVoice] = useState<string>('Aoede');
  const [voiceRate, setVoiceRate] = useState<number>(1.0);
  const [chatBg, setChatBg] = useState<string>('');
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [savedCount, setSavedCount] = useState<number>(0);
  const [inputText, setInputText] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [pendingAttachment, setPendingAttachment] = useState<MediaAttachment | null>(null);

  // Google Drive sync state
  const [autoSyncDrive, setAutoSyncDrive] = useState<boolean>(true);
  const [driveFileExists, setDriveFileExists] = useState<boolean>(false);
  const [driveStatusMsg, setDriveStatusMsg] = useState<string>('Conectando ao seu Google Drive...');
  const [driveError, setDriveError] = useState<string | null>(null);
  const [isLoadingDrive, setIsLoadingDrive] = useState<boolean>(false);
  const [saveDriveBusy, setSaveDriveBusy] = useState<boolean>(false);
  const [loadDriveBusy, setLoadDriveBusy] = useState<boolean>(false);

  // Modals / lightbox / toast
  const [personaModalOpen, setPersonaModalOpen] = useState<boolean>(false);
  const [draftPrompt, setDraftPrompt] = useState<string>(PRESETS.flirty.prompt);
  const [draftVoice, setDraftVoice] = useState<string>('Aoede');
  const [draftRate, setDraftRate] = useState<number>(1.0);
  const [draftAutoSync, setDraftAutoSync] = useState<boolean>(true);
  const [clearModalOpen, setClearModalOpen] = useState<boolean>(false);
  const [alsoClearDrive, setAlsoClearDrive] = useState<boolean>(true);
  const [confirmSaveDriveOpen, setConfirmSaveDriveOpen] = useState<boolean>(false);
  const [lightboxSrc, setLightboxSrc] = useState<string>('');
  const [toastMsg, setToastMsg] = useState<string>('');
  const [toastVisible, setToastVisible] = useState<boolean>(false);

  // Speaking UI state
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [speakingPhase, setSpeakingPhase] = useState<'loading' | 'playing' | null>(null);
  const [globalStopVisible, setGlobalStopVisible] = useState<boolean>(false);

  // Refs
  const chatContainerRef = useRef<HTMLElement | null>(null);
  const userInputRef = useRef<HTMLTextAreaElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const importBackupInputRef = useRef<HTMLInputElement | null>(null);

  const chatHistoryRef = useRef<ChatHistoryEntry[]>([]);
  const savedMessagesRef = useRef<DriveSavedMessage[]>([]);
  const driveFileIdRef = useRef<string>('');
  const activeUidRef = useRef<string | null>(null);
  const loadedForTokenRef = useRef<string | null>(null);

  const globalAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioUnlockedRef = useRef<boolean>(false);
  const activeAudioUrlRef = useRef<string | null>(null);
  const activeTtsRequestIdRef = useRef<number>(0);
  const pendingSpeakTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const msgCounterRef = useRef<number>(1);
  const activeSpeakingMsgIdRef = useRef<string | null>(null);

  const nextMsgId = () => `msg-${Date.now()}-${msgCounterRef.current++}`;

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setToastVisible(true);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastVisible(false);
    }, 2700);
  };

  const scrollToBottom = () => {
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
    }
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isGenerating, isLoadingDrive]);

  // Initialize audio element once
  useEffect(() => {
    try {
      const audio = document.createElement('audio');
      audio.preload = 'auto';
      audio.setAttribute('playsinline', '');
      audio.setAttribute('webkit-playsinline', '');
      globalAudioRef.current = audio;
    } catch {
      globalAudioRef.current = null;
    }

    return () => {
      if (pendingSpeakTimerRef.current !== null) window.clearTimeout(pendingSpeakTimerRef.current);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (activeAudioUrlRef.current) {
        try {
          URL.revokeObjectURL(activeAudioUrlRef.current);
        } catch {
          // ignore
        }
      }
      if (hasSpeechAPI()) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  // Load saved UI preferences (non-token) on mount
  useEffect(() => {
    const sPrompt = safeGet(STORAGE_KEYS.prompt);
    const sPreset = safeGet(STORAGE_KEYS.preset) as ActivePresetKey | null;
    const sAuto = safeGet(STORAGE_KEYS.autoVoice);
    const sVoice = safeGet(STORAGE_KEYS.geminiVoice);
    const sRate = safeGet(STORAGE_KEYS.voiceRate);
    const sAutoSync = safeGet(STORAGE_KEYS.autoSync);
    const sChatBg = safeGet(STORAGE_KEYS.chatBg);

    if (sPrompt) {
      setSystemPrompt(sPrompt);
      setDraftPrompt(sPrompt);
    }
    if (sPreset && (sPreset === 'custom' || sPreset in PRESETS)) {
      setCurrentPresetKey(sPreset);
    }
    if (sAuto !== null) setAutoVoiceEnabled(sAuto === 'true');
    if (sVoice && GEMINI_VOICES.indexOf(sVoice) !== -1) {
      setSelectedGeminiVoice(sVoice);
      setDraftVoice(sVoice);
    }
    if (sRate !== null && !isNaN(parseFloat(sRate))) {
      const clamped = Math.min(1.3, Math.max(0.8, parseFloat(sRate)));
      setVoiceRate(clamped);
      setDraftRate(clamped);
    }
    if (sAutoSync !== null) {
      const syncOn = sAutoSync === 'true';
      setAutoSyncDrive(syncOn);
      setDraftAutoSync(syncOn);
    }
    if (sChatBg) {
      const matchedBg = CHAT_BACKGROUNDS.find((bg) => bg.src === sChatBg || bg.legacySrc === sChatBg);
      if (matchedBg) {
        setChatBg(matchedBg.src);
        if (sChatBg !== matchedBg.src) {
          safeSet(STORAGE_KEYS.chatBg, matchedBg.src);
        }
      }
    }
  }, []);

  const handleSessionExpired = (notice = 'Sua sessão do Google expirou. Entre novamente para acessar seu Drive.') => {
    clearAccessToken();
    setDriveAccessToken(null);
    setAuthUser(null);
    setNeedsAuth(true);
    setAuthNotice(notice);
    setPersonaModalOpen(false);
    setConfirmSaveDriveOpen(false);
    setClearModalOpen(false);
  };

  // Save per-user local cache (no cap — keeps complete conversation history)
  const saveLocalHistoryForUser = (uid: string | null) => {
    if (!uid) return;
    try {
      if (!window.localStorage) return;
      window.localStorage.setItem(getUserHistoryKey(uid), JSON.stringify(savedMessagesRef.current));
    } catch {
      // If localStorage quota is full, Drive still holds the complete history
    }
  };

  const renderSavedMessages = (items: DriveSavedMessage[]): boolean => {
    const restoredHistory: ChatHistoryEntry[] = [];
    const restoredUI: UIMessage[] = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item || (item.role !== 'user' && item.role !== 'model')) continue;
      const displayText = item.mediaLabel
        ? item.text
          ? item.mediaLabel + '\n' + item.text
          : item.mediaLabel
        : item.text || '';
      if (!displayText) continue;
      restoredUI.push({
        id: nextMsgId(),
        role: item.role,
        text: displayText,
        isError: false,
      });
      restoredHistory.push({
        role: item.role,
        parts: [{ text: item.text || item.mediaLabel }],
      });
    }

    savedMessagesRef.current = items.slice();
    setSavedCount(items.length);
    chatHistoryRef.current = restoredHistory;

    if (restoredUI.length === 0) {
      return false;
    }
    setMessages(restoredUI);
    return true;
  };

  const applyMemoryPayload = (data: Partial<DriveMemoryPayload>, uid: string | null): boolean => {
    if (!data || typeof data !== 'object') throw new Error('Formato de memória inválido.');

    if (typeof data.systemPrompt === 'string' && data.systemPrompt.trim()) {
      setSystemPrompt(data.systemPrompt);
      setDraftPrompt(data.systemPrompt);
      safeSet(STORAGE_KEYS.prompt, data.systemPrompt);
    }

    let nextPreset: ActivePresetKey = currentPresetKey;
    if (data.presetKey && (data.presetKey === 'custom' || data.presetKey in PRESETS)) {
      nextPreset = data.presetKey as ActivePresetKey;
      setCurrentPresetKey(nextPreset);
      safeSet(STORAGE_KEYS.preset, nextPreset);
    }

    if (data.geminiVoice && GEMINI_VOICES.indexOf(data.geminiVoice) !== -1) {
      setSelectedGeminiVoice(data.geminiVoice);
      setDraftVoice(data.geminiVoice);
      safeSet(STORAGE_KEYS.geminiVoice, data.geminiVoice);
    }

    if (typeof data.voiceRate === 'number' && !isNaN(data.voiceRate)) {
      const clamped = Math.min(1.3, Math.max(0.8, data.voiceRate));
      setVoiceRate(clamped);
      setDraftRate(clamped);
      safeSet(STORAGE_KEYS.voiceRate, clamped);
    }

    if (Array.isArray(data.messages)) {
      const cleanMsgs = data.messages.filter(
        (m): m is DriveSavedMessage =>
          Boolean(m) && (m.role === 'user' || m.role === 'model') && (typeof m.text === 'string' || typeof m.mediaLabel === 'string')
      );
      const hasAny = renderSavedMessages(cleanMsgs);
      saveLocalHistoryForUser(uid);
      if (!hasAny) {
        setMessages([makeWelcomeMessage(nextPreset)]);
      }
      return hasAny;
    }
    return false;
  };

  const loadLocalHistoryForUser = (uid: string): boolean => {
    try {
      const raw = safeGet(getUserHistoryKey(uid));
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || !parsed.length) return false;
      return renderSavedMessages(parsed as DriveSavedMessage[]);
    } catch {
      return false;
    }
  };

  const syncLoadFromDrive = async (
    user: User,
    token: string,
    options?: { silentEmptyToast?: boolean; showLoadedToast?: boolean }
  ) => {
    setIsLoadingDrive(true);
    setLoadDriveBusy(true);
    setDriveError(null);
    setDriveStatusMsg('Carregando histórico do seu Google Drive...');

    try {
      const result = await loadDriveFile(token);
      if (!result) {
        driveFileIdRef.current = '';
        setDriveFileExists(false);
        // Check if this specific Google user has cached messages locally
        const hadLocal = loadLocalHistoryForUser(user.uid);
        if (!hadLocal) {
          savedMessagesRef.current = [];
          chatHistoryRef.current = [];
          setSavedCount(0);
          setMessages([makeWelcomeMessage(currentPresetKey)]);
        }
        setDriveStatusMsg(
          `Conectado como ${user.email || user.displayName || 'usuário Google'}. Novo arquivo ${DRIVE_FILE_NAME} será criado automaticamente ao conversar.`
        );
        if (!options?.silentEmptyToast) {
          showToast('Nenhum histórico salvo ainda neste Drive.');
        }
        return;
      }

      driveFileIdRef.current = result.fileId;
      setDriveFileExists(true);
      const count = Array.isArray(result.payload.messages) ? result.payload.messages.length : 0;
      applyMemoryPayload(result.payload, user.uid);
      setDriveStatusMsg(
        `Sincronizado com o Drive de ${user.email || user.displayName || 'você'} (${count} mensagem${count === 1 ? '' : 'ns'}).`
      );
      if (options?.showLoadedToast) {
        showToast('Histórico carregado do Google Drive!');
      }
    } catch (err) {
      if (err instanceof DriveAuthError) {
        handleSessionExpired(err.message);
        return;
      }
      const message = err instanceof Error ? err.message : 'Erro ao acessar o Google Drive.';
      setDriveError(message);
      setDriveStatusMsg(`Erro ao carregar do Drive: ${message}`);
      const hadLocal = loadLocalHistoryForUser(user.uid);
      if (!hadLocal && messages.length === 0) {
        setMessages([makeWelcomeMessage(currentPresetKey)]);
      }
    } finally {
      setIsLoadingDrive(false);
      setLoadDriveBusy(false);
    }
  };

  const buildMemoryPayload = (
    overrideMessages?: DriveSavedMessage[],
    overrideUser?: User | null
  ): DriveMemoryPayload => {
    const u = overrideUser ?? authUser;
    return {
      app: 'VibeAI',
      version: 2,
      updatedAt: new Date().toISOString(),
      ownerEmail: u?.email || undefined,
      presetKey: currentPresetKey,
      systemPrompt,
      geminiVoice: selectedGeminiVoice,
      voiceRate,
      messages: (overrideMessages ?? savedMessagesRef.current).slice(),
    };
  };

  const persistToDrive = async (
    silent: boolean,
    overrideMessages?: DriveSavedMessage[],
    tokenOverride?: string,
    userOverride?: User | null
  ) => {
    const token = tokenOverride ?? driveAccessToken;
    const u = userOverride ?? authUser;
    if (!token) {
      if (!silent) showToast('Entre com sua conta Google primeiro.');
      return;
    }

    setSaveDriveBusy(true);
    setDriveError(null);
    try {
      const payload = buildMemoryPayload(overrideMessages, u);
      const { fileId } = await saveDriveFile(token, payload, driveFileIdRef.current || undefined);
      driveFileIdRef.current = fileId;
      setDriveFileExists(true);
      const timeLabel = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      const count = payload.messages.length;
      setDriveStatusMsg(
        `Salvo no Google Drive às ${timeLabel} (${count} mensagem${count === 1 ? '' : 'ns'}).`
      );
      if (!silent) showToast('Histórico salvo no Google Drive!');
    } catch (err) {
      if (err instanceof DriveAuthError) {
        handleSessionExpired(err.message);
        return;
      }
      const message = err instanceof Error ? err.message : 'Falha ao salvar no Drive.';
      setDriveError(message);
      setDriveStatusMsg(`Erro ao salvar no Drive: ${message}`);
      if (!silent) showToast('Erro ao salvar no Drive.');
    } finally {
      setSaveDriveBusy(false);
    }
  };

  const enterGuestMode = (showWelcomeToast = false) => {
    safeSet(STORAGE_KEYS.guestMode, 'true');
    activeUidRef.current = GUEST_UID;
    loadedForTokenRef.current = null;
    driveFileIdRef.current = '';
    setAuthUser(null);
    setDriveAccessToken(null);
    setDriveFileExists(false);
    setDriveError(null);
    setAuthNotice(null);
    setIsGuest(true);
    setNeedsAuth(false);
    setIsCheckingAuth(false);
    setDriveStatusMsg(
      'Modo convidado ativo. Suas conversas ficam salvas apenas neste aparelho (sem login Google).'
    );
    const hadLocal = loadLocalHistoryForUser(GUEST_UID);
    if (!hadLocal) {
      const savedPreset = safeGet(STORAGE_KEYS.preset) as ActivePresetKey | null;
      const effectivePreset: ActivePresetKey =
        savedPreset && (savedPreset === 'custom' || savedPreset in PRESETS) ? savedPreset : currentPresetKey;
      savedMessagesRef.current = [];
      chatHistoryRef.current = [];
      setSavedCount(0);
      setMessages([makeWelcomeMessage(effectivePreset)]);
    }
    if (showWelcomeToast) {
      showToast('Entrou como convidado!');
    }
  };

  // Initialize Firebase Auth listener
  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        safeRemove(STORAGE_KEYS.guestMode);
        activeUidRef.current = signedInUser.uid;
        setIsGuest(false);
        setAuthUser(signedInUser);
        setDriveAccessToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
        setAuthNotice(null);

        if (loadedForTokenRef.current !== accessToken) {
          loadedForTokenRef.current = accessToken;
          syncLoadFromDrive(signedInUser, accessToken, { silentEmptyToast: true });
        }
      },
      () => {
        if (safeGet(STORAGE_KEYS.guestMode) === 'true') {
          enterGuestMode(false);
          return;
        }
        activeUidRef.current = null;
        loadedForTokenRef.current = null;
        driveFileIdRef.current = '';
        setIsGuest(false);
        setAuthUser(null);
        setDriveAccessToken(null);
        setDriveFileExists(false);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
        setMessages([]);
        chatHistoryRef.current = [];
        savedMessagesRef.current = [];
        setSavedCount(0);
      }
    );
    return unsubscribe;
  }, []);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const { user, accessToken } = await googleSignIn();
      safeRemove(STORAGE_KEYS.guestMode);
      activeUidRef.current = user.uid;
      loadedForTokenRef.current = accessToken;
      driveFileIdRef.current = '';
      setIsGuest(false);
      setAuthUser(user);
      setDriveAccessToken(accessToken);
      setNeedsAuth(false);
      await syncLoadFromDrive(user, accessToken, { silentEmptyToast: true, showLoadedToast: true });
    } catch (err) {
      console.error('Login failed:', err);
      const message = 'O login foi cancelado ou bloqueado. Permita pop-ups e tente novamente.';
      setAuthNotice(message);
      if (isGuest) {
        showToast('Não foi possível entrar com o Google.');
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    pararFala();
    setPersonaModalOpen(false);
    if (isGuest) {
      safeRemove(STORAGE_KEYS.guestMode);
      activeUidRef.current = null;
      setIsGuest(false);
      setMessages([]);
      chatHistoryRef.current = [];
      savedMessagesRef.current = [];
      setSavedCount(0);
      setDriveError(null);
      setAuthNotice(null);
      setNeedsAuth(true);
      showToast('Saiu do modo convidado.');
      return;
    }
    try {
      await logoutGoogle();
    } catch {
      clearAccessToken();
    }
    safeRemove(STORAGE_KEYS.guestMode);
    activeUidRef.current = null;
    loadedForTokenRef.current = null;
    driveFileIdRef.current = '';
    setIsGuest(false);
    setAuthUser(null);
    setDriveAccessToken(null);
    setDriveFileExists(false);
    setMessages([]);
    chatHistoryRef.current = [];
    savedMessagesRef.current = [];
    setSavedCount(0);
    setDriveError(null);
    setAuthNotice(null);
    setNeedsAuth(true);
    showToast('Saiu da conta Google.');
  };

  // Audio helpers
  const desbloquearAudio = () => {
    try {
      if (globalAudioRef.current && !audioUnlockedRef.current) {
        globalAudioRef.current.load();
        audioUnlockedRef.current = true;
      }
    } catch {
      // ignore
    }
    try {
      if (hasSpeechAPI() && typeof window.speechSynthesis.resume === 'function') {
        window.speechSynthesis.resume();
      }
    } catch {
      // ignore
    }
  };

  const clearSpeakingUI = () => {
    activeSpeakingMsgIdRef.current = null;
    setSpeakingMsgId(null);
    setSpeakingPhase(null);
    setGlobalStopVisible(false);
  };

  const pararFala = () => {
    activeTtsRequestIdRef.current++;
    if (pendingSpeakTimerRef.current !== null) {
      window.clearTimeout(pendingSpeakTimerRef.current);
      pendingSpeakTimerRef.current = null;
    }
    const audio = globalAudioRef.current;
    if (audio) {
      try {
        audio.onended = null;
        audio.onerror = null;
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // ignore
      }
    }
    if (activeAudioUrlRef.current) {
      try {
        URL.revokeObjectURL(activeAudioUrlRef.current);
      } catch {
        // ignore
      }
      activeAudioUrlRef.current = null;
    }
    if (hasSpeechAPI()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    clearSpeakingUI();
  };

  const fallbackSpeakLocal = (cleaned: string, rate: number, reqId: number) => {
    if (reqId !== activeTtsRequestIdRef.current) return;
    if (!hasSpeechAPI()) {
      clearSpeakingUI();
      showToast('Voz indisponível neste aparelho.');
      return;
    }
    pendingSpeakTimerRef.current = window.setTimeout(() => {
      pendingSpeakTimerRef.current = null;
      if (reqId !== activeTtsRequestIdRef.current) return;
      try {
        window.speechSynthesis.cancel();
        if (typeof window.speechSynthesis.resume === 'function') window.speechSynthesis.resume();
        const utterance = new window.SpeechSynthesisUtterance(cleaned);
        utterance.lang = 'pt-BR';
        utterance.pitch = 1.05;
        utterance.rate = rate;
        const voice = pickBestLocalVoice();
        if (voice) utterance.voice = voice;
        utterance.onend = () => {
          if (reqId === activeTtsRequestIdRef.current) clearSpeakingUI();
        };
        utterance.onerror = () => {
          if (reqId === activeTtsRequestIdRef.current) clearSpeakingUI();
        };
        window.speechSynthesis.speak(utterance);
      } catch {
        if (reqId === activeTtsRequestIdRef.current) clearSpeakingUI();
      }
    }, 0);
  };

  const fetchGeminiTtsWavUrl = async (text: string, voiceName: string): Promise<string> => {
    const response = await fetch('/api/gemini/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        voiceName: voiceName || 'Aoede',
      }),
    });
    if (!response.ok) {
      throw new Error('HTTP ' + response.status);
    }
    const result = (await response.json()) as { audioData?: string; mimeType?: string };
    if (!result?.audioData) throw new Error('Áudio ausente');
    const wavBytes = base64ToUint8Array(result.audioData);
    const wavBlob = new Blob([wavBytes.buffer as ArrayBuffer], { type: result.mimeType || 'audio/wav' });
    return URL.createObjectURL(wavBlob);
  };

  const speakTextAsync = async (
    text: string,
    msgId: string | null,
    opts?: { voiceName?: string; rate?: number }
  ) => {
    if (msgId && activeSpeakingMsgIdRef.current === msgId) {
      pararFala();
      return;
    }
    pararFala();
    const cleaned = cleanForSpeech(text);
    if (!cleaned) return;

    const rate = typeof opts?.rate === 'number' ? opts.rate : voiceRate;
    const voiceName = opts?.voiceName || selectedGeminiVoice || 'Aoede';
    const reqId = ++activeTtsRequestIdRef.current;

    if (msgId) {
      activeSpeakingMsgIdRef.current = msgId;
      setSpeakingMsgId(msgId);
      setSpeakingPhase('loading');
    }
    setGlobalStopVisible(true);

    try {
      const wavUrl = await fetchGeminiTtsWavUrl(cleaned, voiceName);
      if (reqId !== activeTtsRequestIdRef.current) {
        try {
          URL.revokeObjectURL(wavUrl);
        } catch {
          // ignore
        }
        return;
      }
      activeAudioUrlRef.current = wavUrl;
      const audio = globalAudioRef.current;
      if (!audio) {
        fallbackSpeakLocal(cleaned, rate, reqId);
        return;
      }
      audio.src = wavUrl;
      audio.load();
      audio.playbackRate = rate;
      if (msgId && activeSpeakingMsgIdRef.current === msgId) {
        setSpeakingPhase('playing');
      }
      audio.onended = () => {
        if (reqId === activeTtsRequestIdRef.current) pararFala();
      };
      audio.onerror = () => {
        if (reqId === activeTtsRequestIdRef.current) fallbackSpeakLocal(cleaned, rate, reqId);
      };
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          if (reqId === activeTtsRequestIdRef.current) fallbackSpeakLocal(cleaned, rate, reqId);
        });
      }
    } catch {
      if (reqId !== activeTtsRequestIdRef.current) return;
      if (msgId && activeSpeakingMsgIdRef.current === msgId) {
        setSpeakingPhase('playing');
      }
      fallbackSpeakLocal(cleaned, rate, reqId);
    }
  };

  const exportBackupJson = () => {
    try {
      const json = JSON.stringify(buildMemoryPayload(), null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = DRIVE_FILE_NAME;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1200);
      showToast('Backup .json exportado!');
    } catch {
      showToast('Falha ao exportar backup.');
    }
  };

  const openPersonaModal = () => {
    setDraftPrompt(systemPrompt);
    setDraftVoice(selectedGeminiVoice);
    setDraftRate(voiceRate);
    setDraftAutoSync(autoSyncDrive);
    setPersonaModalOpen(true);
  };

  const closePersonaModal = () => setPersonaModalOpen(false);

  const clearPendingAttachment = () => {
    setPendingAttachment(null);
    if (mediaInputRef.current) mediaInputRef.current.value = '';
  };

  const handleMediaChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    try {
      const file = e.target.files?.[0];
      if (!file) return;
      const mimeType = file.type || '';
      const isImage = mimeType.indexOf('image/') === 0;
      const isVideo = mimeType.indexOf('video/') === 0;
      if (!isImage && !isVideo) {
        showToast('Escolha uma imagem ou vídeo válido.');
        if (mediaInputRef.current) mediaInputRef.current.value = '';
        return;
      }
      const limit = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
      if (file.size > limit) {
        showToast(isVideo ? 'Vídeo muito grande! Limite: 12 MB.' : 'Imagem muito grande! Limite: 8 MB.');
        if (mediaInputRef.current) mediaInputRef.current.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const dataUrl = ev.target?.result;
          if (typeof dataUrl !== 'string' || dataUrl.indexOf(',') === -1) {
            showToast('Não foi possível ler o arquivo.');
            if (mediaInputRef.current) mediaInputRef.current.value = '';
            return;
          }
          setPendingAttachment({
            mimeType,
            base64: dataUrl.split(',')[1],
            dataUrl,
            name: file.name || (isVideo ? 'video' : 'imagem'),
            size: file.size,
            kind: isVideo ? 'video' : 'image',
          });
        } catch {
          showToast('Erro ao processar a prévia.');
          if (mediaInputRef.current) mediaInputRef.current.value = '';
        }
      };
      reader.onerror = () => {
        showToast('Erro ao carregar arquivo.');
        if (mediaInputRef.current) mediaInputRef.current.value = '';
      };
      reader.readAsDataURL(file);
    } catch {
      showToast('Não foi possível abrir o arquivo.');
      if (mediaInputRef.current) mediaInputRef.current.value = '';
    }
  };

  const handleImportBackupChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target?.result || '')) as Partial<DriveMemoryPayload>;
        applyMemoryPayload(parsed, activeUidRef.current);
        showToast('Backup .json restaurado!');
        if (autoSyncDrive && driveAccessToken) {
          persistToDrive(true, savedMessagesRef.current, driveAccessToken, authUser);
        }
      } catch {
        showToast('Arquivo .json inválido.');
      } finally {
        if (importBackupInputRef.current) importBackupInputRef.current.value = '';
      }
    };
    reader.onerror = () => {
      showToast('Erro ao ler arquivo.');
      if (importBackupInputRef.current) importBackupInputRef.current.value = '';
    };
    reader.readAsText(file);
  };

  const handleSend = async () => {
    const rawText = inputText.trim();
    const attachment = pendingAttachment;
    if ((!rawText && !attachment) || isGenerating || isLoadingDrive) return;

    const promptText = rawText || 'Olhe este arquivo e comente no seu estilo.';

    setInputText('');
    if (userInputRef.current) {
      userInputRef.current.style.height = '44px';
    }
    clearPendingAttachment();

    const userMsg: UIMessage = {
      id: nextMsgId(),
      role: 'user',
      text: rawText,
      isError: false,
      media: attachment,
    };
    setMessages((prev) => [...prev, userMsg]);

    const mediaLabel = attachment ? (attachment.kind === 'video' ? '🎥 Vídeo enviado' : '📷 Imagem enviada') : '';
    savedMessagesRef.current.push({ role: 'user', text: rawText, mediaLabel, timestamp: Date.now() });
    setSavedCount(savedMessagesRef.current.length);
    saveLocalHistoryForUser(activeUidRef.current);

    setIsGenerating(true);

    try {
      desbloquearAudio();
    } catch {
      // ignore
    }
    try {
      pararFala();
    } catch {
      // ignore
    }

    const userParts: ChatPart[] = [{ text: promptText }];
    if (attachment) {
      userParts.push({ inlineData: { mimeType: attachment.mimeType, data: attachment.base64 } });
    }
    chatHistoryRef.current.push({ role: 'user', parts: userParts });

    const recentHistory = chatHistoryRef.current.slice(-14);
    const compactHistory = recentHistory.map((entry, idx) => {
      const isLast = idx === recentHistory.length - 1;
      if (isLast) return entry;
      return {
        role: entry.role,
        parts: entry.parts.map((part) => {
          if (part.inlineData) {
            return {
              text: part.inlineData.mimeType.startsWith('video/')
                ? '[Vídeo enviado anteriormente]'
                : '[Imagem enviada anteriormente]',
            };
          }
          return part;
        }),
      };
    });

    const replyId = nextMsgId();
    let streamedBubbleAdded = false;
    let reply = '';

    try {
      const response = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          history: compactHistory,
          systemInstruction: systemPrompt,
          stream: true,
        }),
      });
      if (!response.ok) {
        let errorDetail = '';
        try {
          const errJson = (await response.json()) as { error?: string };
          if (errJson?.error) errorDetail = ' (' + errJson.error + ')';
        } catch {
          // ignore
        }
        if (response.status === 413) throw new Error('Arquivo grande demais para a API.');
        if (response.status === 400) throw new Error('Não consegui ler esse arquivo.' + errorDetail);
        throw new Error('HTTP ' + response.status + ' — verifique a chave ou conexão.' + errorDetail);
      }

      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('text/event-stream') && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const events = buffer.split('\n\n');
          buffer = events.pop() || '';

          for (const rawEvent of events) {
            const line = rawEvent
              .split('\n')
              .find((l) => l.startsWith('data:'));
            if (!line) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) continue;

            const payload = JSON.parse(jsonStr) as { delta?: string; done?: boolean; text?: string; error?: string };
            if (payload.error) {
              throw new Error(payload.error);
            }
            if (payload.delta) {
              reply += payload.delta;
              if (!streamedBubbleAdded) {
                streamedBubbleAdded = true;
                setIsGenerating(false);
                setMessages((prev) => [
                  ...prev,
                  {
                    id: replyId,
                    role: 'model',
                    text: reply,
                    isError: false,
                  },
                ]);
              } else {
                const currentText = reply;
                setMessages((prev) =>
                  prev.map((m) => (m.id === replyId ? { ...m, text: currentText } : m))
                );
              }
            }
            if (payload.done && payload.text && !reply) {
              reply = payload.text;
            }
          }
        }
      } else {
        const result = (await response.json()) as { text?: string };
        reply = result?.text || '';
      }

      if (!reply) throw new Error('Resposta vazia da API do Gemini.');

      if (!streamedBubbleAdded) {
        setMessages((prev) => [
          ...prev,
          {
            id: replyId,
            role: 'model',
            text: reply,
            isError: false,
          },
        ]);
      }

      chatHistoryRef.current.push({ role: 'model', parts: [{ text: reply }] });
      savedMessagesRef.current.push({ role: 'model', text: reply, mediaLabel: '', timestamp: Date.now() });
      setSavedCount(savedMessagesRef.current.length);
      saveLocalHistoryForUser(activeUidRef.current);

      if (autoVoiceEnabled) {
        speakTextAsync(reply, replyId);
      }

      if (autoSyncDrive && driveAccessToken) {
        void persistToDrive(true, savedMessagesRef.current, driveAccessToken, authUser);
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Falha ao conectar com a API.';
      if (streamedBubbleAdded) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === replyId ? { ...m, text: m.text + '\n\nErro: ' + errMsg, isError: true } : m
          )
        );
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: nextMsgId(),
            role: 'model',
            text: 'Erro: ' + errMsg,
            isError: true,
          },
        ]);
      }
    } finally {
      setIsGenerating(false);
    }
  };

  const handleInputResize = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInputText(e.target.value);
    const el = e.target;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 120) + 'px';
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleToggleAutoVoice = () => {
    const next = !autoVoiceEnabled;
    setAutoVoiceEnabled(next);
    safeSet(STORAGE_KEYS.autoVoice, next);
    if (!next) pararFala();
    showToast(next ? 'Voz automática ativada' : 'Voz automática desativada');
  };

  const handleSelectStyleChip = (key: PresetKey) => {
    pararFala();
    setCurrentPresetKey(key);
    setSystemPrompt(PRESETS[key].prompt);
    safeSet(STORAGE_KEYS.preset, key);
    safeSet(STORAGE_KEYS.prompt, PRESETS[key].prompt);
    showToast('Estilo ativado: ' + PRESETS[key].label);
  };

  const getTestPhrase = () => {
    if (currentPresetKey === 'flirty') return 'E aí, meu bem! Gostou da minha voz?';
    if (currentPresetKey === 'confidential') return 'Tô aqui com você. Pode falar o que quiser.';
    if (currentPresetKey === 'sarcastic') return 'Pronto, testou a voz. Agora manda o papo.';
    if (currentPresetKey === 'chaotic') return 'Alô! Sistema de caos ligado com sucesso!';
    return 'Voz funcionando.';
  };

  const handleSelectChatBg = (src: string) => {
    setChatBg(src);
    safeSet(STORAGE_KEYS.chatBg, src);
    showToast(src ? 'Fundo atualizado!' : 'Fundo padrão ativado!');
  };

  const handleResetPersona = () => {
    setCurrentPresetKey('flirty');
    setSystemPrompt(PRESETS.flirty.prompt);
    setSelectedGeminiVoice('Aoede');
    setVoiceRate(1.0);
    setChatBg('');
    setDraftPrompt(PRESETS.flirty.prompt);
    setDraftVoice('Aoede');
    setDraftRate(1.0);
    safeSet(STORAGE_KEYS.preset, 'flirty');
    safeSet(STORAGE_KEYS.prompt, PRESETS.flirty.prompt);
    safeSet(STORAGE_KEYS.geminiVoice, 'Aoede');
    safeSet(STORAGE_KEYS.voiceRate, 1.0);
    safeSet(STORAGE_KEYS.chatBg, '');
    showToast('Padrão restaurado!');
  };

  const handleSavePersona = () => {
    const newPrompt = draftPrompt.trim();
    if (!newPrompt) {
      showToast('O prompt não pode ficar vazio.');
      return;
    }
    let matched: ActivePresetKey = 'custom';
    for (const key of PRESET_ORDER) {
      if (PRESETS[key].prompt === newPrompt) {
        matched = key;
        break;
      }
    }
    const nextVoice = draftVoice || 'Aoede';
    const nextRate = Math.min(1.3, Math.max(0.8, draftRate));

    setSystemPrompt(newPrompt);
    setCurrentPresetKey(matched);
    setSelectedGeminiVoice(nextVoice);
    setVoiceRate(nextRate);
    setAutoSyncDrive(draftAutoSync);

    safeSet(STORAGE_KEYS.preset, matched);
    safeSet(STORAGE_KEYS.prompt, newPrompt);
    safeSet(STORAGE_KEYS.geminiVoice, nextVoice);
    safeSet(STORAGE_KEYS.voiceRate, nextRate);
    safeSet(STORAGE_KEYS.autoSync, draftAutoSync);

    closePersonaModal();
    showToast('Configurações salvas!');
  };

  const handleRequestManualSaveDrive = () => {
    if (driveFileExists) {
      setConfirmSaveDriveOpen(true);
    } else {
      persistToDrive(false);
    }
  };

  const handleConfirmClear = async () => {
    pararFala();
    chatHistoryRef.current = [];
    savedMessagesRef.current = [];
    setSavedCount(0);
    if (activeUidRef.current) {
      safeRemove(getUserHistoryKey(activeUidRef.current));
    }
    setMessages([makeWelcomeMessage(currentPresetKey)]);
    setClearModalOpen(false);

    if (alsoClearDrive && driveAccessToken && driveFileExists) {
      await persistToDrive(false, [], driveAccessToken, authUser);
      showToast('Conversa limpa aqui e no Drive!');
    } else {
      showToast('Conversa limpa!');
    }
  };

  const activeStyleLabel =
    currentPresetKey === 'custom'
      ? 'Personalizada'
      : PRESETS[currentPresetKey]
      ? PRESETS[currentPresetKey].label
      : 'Safada & Divertida';

  const firstName = authUser?.displayName ? authUser.displayName.split(' ')[0] : '';
  const driveConnected = Boolean(driveAccessToken && authUser);

  if (isCheckingAuth) {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <div className="auth-logo" aria-hidden="true">
            <LightningIcon size={28} />
          </div>
          <div className="auth-spinner" aria-label="Verificando sessão"></div>
          <p className="auth-desc">Verificando sua conta Google...</p>
        </div>
      </div>
    );
  }

  if (needsAuth) {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <div className="auth-logo" aria-hidden="true">
            <LightningIcon size={28} />
          </div>
          <h1 className="auth-title">
            VibeAI
            <span className="brand-badge">Drive + Voz</span>
          </h1>
          <p className="auth-desc">
            Entre com a <strong>sua própria conta Google</strong> para conversar e salvar todo o seu histórico diretamente no seu Google Drive.
          </p>
          <p className="auth-note">
            Com a conta Google suas conversas ficam salvas em <strong>{DRIVE_FILE_NAME}</strong> no seu Drive. Ou entre como convidado para testar sem login.
          </p>
          {authNotice && <p className="auth-error">{authNotice}</p>}
          <button
            type="button"
            className="gsi-material-button"
            onClick={handleGoogleLogin}
            disabled={isLoggingIn}
          >
            <div className="gsi-material-button-content-wrapper">
              <div className="gsi-material-button-icon">
                <svg
                  className="gsi-svg-block"
                  version="1.1"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 48 48"
                  aria-hidden="true"
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  ></path>
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  ></path>
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  ></path>
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  ></path>
                  <path fill="none" d="M0 0h48v48H0z"></path>
                </svg>
              </div>
              <span className="gsi-material-button-contents">
                {isLoggingIn ? 'Entrando...' : 'Entrar com o Google'}
              </span>
            </div>
          </button>

          <div className="auth-divider">ou</div>

          <button
            type="button"
            className="guest-login-btn"
            onClick={() => enterGuestMode(true)}
            disabled={isLoggingIn}
          >
            Entrar como convidado
          </button>
          <p className="guest-hint">Sem conta • Histórico salvo apenas neste aparelho</p>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      {/* Cabeçalho */}
      <header className="app-header">
        <div className="brand">
          <div className="brand-logo" aria-hidden="true">
            <LightningIcon size={20} />
          </div>
          <div className="brand-text">
            <h1 className="brand-title">
              VibeAI
              <span className="brand-badge">Drive + Voz</span>
            </h1>
            <p className="brand-subtitle">{activeStyleLabel}</p>
          </div>
        </div>

        <div className="header-actions">
          {/* Botão Conta Google / Convidado */}
          <button
            className={`icon-btn${driveConnected ? ' drive-connected' : ''}`}
            type="button"
            title={isGuest ? 'Modo convidado (clique para ajustes ou entrar com Google)' : authUser?.email || 'Conta Google / Drive'}
            aria-label={isGuest ? 'Modo convidado' : 'Conta Google e Drive'}
            onClick={openPersonaModal}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 2L2 19h6l4-7 4 7h6L12 2z"></path>
            </svg>
            <span className="btn-label">{isGuest ? 'Convidado' : firstName || 'Drive OK'}</span>
          </button>

          {/* Botão global Parar fala */}
          <button
            className={`icon-btn stop-global${globalStopVisible ? ' visible' : ''}`}
            type="button"
            title="Parar fala"
            aria-label="Parar fala"
            onClick={pararFala}
          >
            <StopIcon size={14} strokeWidth={2.4} />
            <span>Parar fala</span>
          </button>

          {/* Toggle Voz Automática */}
          <button
            className={`icon-btn${autoVoiceEnabled ? ' voice-on' : ''}`}
            type="button"
            title={autoVoiceEnabled ? 'Voz automática ativada' : 'Voz automática desativada'}
            aria-label="Alternar voz automática"
            onClick={handleToggleAutoVoice}
          >
            {autoVoiceEnabled ? (
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
              </svg>
            ) : (
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
                <line x1="23" y1="9" x2="17" y2="15"></line>
                <line x1="17" y1="9" x2="23" y2="15"></line>
              </svg>
            )}
            <span className="btn-label">Voz</span>
          </button>

          {/* Botão Personalidade, Voz & Drive */}
          <button
            className="icon-btn"
            type="button"
            title="Personalidade, Voz & Drive"
            aria-label="Personalidade, Voz e Drive"
            onClick={openPersonaModal}
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#ffffff"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="3"></circle>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
            </svg>
            <span className="btn-label">Ajustes</span>
          </button>

          {/* Botão Limpar Conversa */}
          <button
            className="icon-btn danger"
            type="button"
            title="Limpar Conversa"
            aria-label="Limpar Conversa"
            onClick={() => {
              setAlsoClearDrive(driveFileExists);
              setClearModalOpen(true);
            }}
          >
            <TrashIcon size={17} />
          </button>
        </div>
      </header>

      {/* Chips roláveis de estilos */}
      <div className="styles-bar">
        <div className="styles-track">
          <span className="styles-label">Estilo:</span>
          {PRESET_ORDER.map((key) => (
            <button
              key={key}
              type="button"
              className={`style-chip${currentPresetKey === key ? ' active' : ''}`}
              onClick={() => handleSelectStyleChip(key)}
            >
              {PRESETS[key].chipLabel}
            </button>
          ))}
        </div>
      </div>

      {/* Área de Mensagens */}
      <div className={`chat-stage${chatBg ? ' has-bg' : ''}`}>
        {chatBg && (
          <div className="chat-bg-layer" aria-hidden="true">
            <img className="chat-bg-img" src={chatBg} alt="" decoding="async" />
            <div className="chat-bg-scrim" />
          </div>
        )}
        <main ref={chatContainerRef} className="chat-area">
          <div className="messages-list">
          {driveError && (
            <div className="drive-retry-row">
              <span>{driveError}</span>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  if (authUser && driveAccessToken) {
                    syncLoadFromDrive(authUser, driveAccessToken, { showLoadedToast: true });
                  }
                }}
              >
                Tentar de novo
              </button>
            </div>
          )}

          {isLoadingDrive && (
            <div className="drive-loading-banner">
              <div className="auth-spinner auth-spinner-sm" aria-hidden="true"></div>
              <span>Carregando seu histórico do Google Drive...</span>
            </div>
          )}

          {messages.map((msg) => {
            const isSpeakingThis = speakingMsgId === msg.id;
            return (
              <div key={msg.id} className={`msg-row ${msg.role}`}>
                <div
                  className={`msg-bubble${msg.isError ? ' error' : ''}${isSpeakingThis ? ' speaking' : ''}`}
                >
                  {msg.media?.dataUrl && (
                    <div className="msg-media">
                      {msg.media.kind === 'video' ? (
                        <video src={msg.media.dataUrl} controls playsInline />
                      ) : (
                        <img
                          src={msg.media.dataUrl}
                          alt={msg.media.name || 'Imagem enviada'}
                          onClick={() => setLightboxSrc(msg.media?.dataUrl || '')}
                        />
                      )}
                    </div>
                  )}

                  {msg.text && <div>{renderFormattedText(msg.text)}</div>}

                  {msg.role === 'model' && !msg.isError && msg.text && (
                    <div className="msg-actions">
                      <button
                        type="button"
                        className={`speak-btn${isSpeakingThis ? ' active' : ''}`}
                        onClick={() => {
                          try {
                            desbloquearAudio();
                          } catch {
                            // ignore
                          }
                          speakTextAsync(msg.text, msg.id);
                        }}
                      >
                        {isSpeakingThis ? (
                          <>
                            <StopIcon size={13} strokeWidth={2.2} />
                            <span>{speakingPhase === 'loading' ? 'Carregando...' : 'Parar'}</span>
                          </>
                        ) : (
                          <>
                            <SpeakerIcon size={13} />
                            <span>Ouvir</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {isGenerating && (
            <div className="msg-row model">
              <div className="msg-bubble typing-bubble">
                <span className="dot"></span>
                <span className="dot"></span>
                <span className="dot"></span>
                <span>Pensando...</span>
              </div>
            </div>
          )}
          </div>
        </main>
      </div>

      {/* Rodapé */}
      <footer className="app-footer">
        <div className={`media-preview-bar${pendingAttachment ? ' visible' : ''}`} aria-live="polite">
          {pendingAttachment?.kind === 'image' && (
            <img className="media-preview-thumb" src={pendingAttachment.dataUrl} alt="Prévia da imagem" />
          )}
          {pendingAttachment?.kind === 'video' && (
            <video className="media-preview-thumb" src={pendingAttachment.dataUrl} muted playsInline />
          )}
          <div className="media-preview-info">
            <p className="media-preview-name">{pendingAttachment?.name || ''}</p>
            <p className="media-preview-meta">
              {pendingAttachment
                ? (pendingAttachment.kind === 'video' ? 'Vídeo • ' : 'Imagem • ') +
                  formatBytes(pendingAttachment.size)
                : ''}
            </p>
          </div>
          <button
            className="media-remove-btn"
            type="button"
            title="Remover anexo"
            aria-label="Remover anexo"
            onClick={clearPendingAttachment}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>

        <div className="chat-composer">
          <input
            ref={mediaInputRef}
            type="file"
            accept="image/*,video/*"
            hidden
            onChange={handleMediaChange}
          />
          <button
            className="attach-btn"
            type="button"
            title="Enviar imagem ou vídeo"
            aria-label="Enviar imagem ou vídeo"
            onClick={() => mediaInputRef.current?.click()}
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"></path>
            </svg>
          </button>
          <textarea
            ref={userInputRef}
            className="chat-input"
            rows={1}
            placeholder="Digite sua mensagem..."
            value={inputText}
            onChange={handleInputResize}
            onKeyDown={handleKeyDown}
          ></textarea>
          <button
            className="send-btn"
            type="button"
            title="Enviar mensagem"
            aria-label="Enviar mensagem"
            disabled={isGenerating || isLoadingDrive}
            onClick={handleSend}
          >
            <svg
              className="send-icon-shift"
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#ffffff"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="22" y1="2" x2="11" y2="13"></line>
              <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
            </svg>
          </button>
        </div>
        <p className="footer-hint">
          {saveDriveBusy
            ? 'Salvando histórico no seu Google Drive...'
            : isGuest
            ? `Modo convidado • Histórico salvo neste aparelho (${savedCount} msg)`
            : `Histórico salvo no Google Drive de ${authUser?.email || 'sua conta'} (${savedCount} msg)`}
        </p>
      </footer>

      {/* Modal Personalidade, Voz & Drive */}
      <div
        className={`modal-overlay${personaModalOpen ? ' open' : ''}`}
        onClick={(e) => {
          if (e.target === e.currentTarget) closePersonaModal();
        }}
      >
        <div className="modal-card">
          <div className="modal-header">
            <div>
              <h2 className="modal-title">Personalidade, Voz &amp; Drive</h2>
              <p className="modal-subtitle">Estilo, voz Gemini TTS e memória no Google Drive</p>
            </div>
            <button className="icon-btn" type="button" aria-label="Fechar" onClick={closePersonaModal}>
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#ffffff"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
          </div>

          <div className="modal-body">
            <div>
              <label htmlFor="system-prompt-input" className="field-label">
                System Prompt (Instruções da IA):
              </label>
              <textarea
                id="system-prompt-input"
                className="prompt-textarea"
                placeholder="Escreva como a IA deve responder..."
                value={draftPrompt}
                onChange={(e) => setDraftPrompt(e.target.value)}
              ></textarea>
            </div>

            <div>
              <span className="field-label">Presets rápidos:</span>
              <div className="presets-grid">
                <button
                  type="button"
                  className="preset-shortcut full"
                  onClick={() => setDraftPrompt(PRESETS.flirty.prompt)}
                >
                  🔥 Safada &amp; Divertida (Padrão)
                </button>
                <button
                  type="button"
                  className="preset-shortcut"
                  onClick={() => setDraftPrompt(PRESETS.confidential.prompt)}
                >
                  🌙 Confidencial
                </button>
                <button
                  type="button"
                  className="preset-shortcut"
                  onClick={() => setDraftPrompt(PRESETS.sarcastic.prompt)}
                >
                  😏 Direta &amp; Sarcástica
                </button>
                <button
                  type="button"
                  className="preset-shortcut"
                  onClick={() => setDraftPrompt(PRESETS.chaotic.prompt)}
                >
                  🤪 Maluquinha &amp; Caótica
                </button>
                <button
                  type="button"
                  className="preset-shortcut"
                  onClick={() => setDraftPrompt(PRESETS.short.prompt)}
                >
                  ⚡ Curta &amp; Grossa
                </button>
              </div>
            </div>

            {/* Seção Voz da IA */}
            <div className="section-box">
              <span className="field-label field-label-section">Voz da IA (Gemini TTS)</span>

              <div>
                <label htmlFor="voice-select" className="field-label field-label-muted">
                  Escolha a voz:
                </label>
                <select
                  id="voice-select"
                  className="voice-select"
                  value={draftVoice}
                  onChange={(e) => setDraftVoice(e.target.value)}
                >
                  <option value="Aoede">Aoede — Expressiva &amp; Divertida</option>
                  <option value="Kore">Kore — Suave &amp; Envolvente</option>
                  <option value="Leda">Leda — Jovial &amp; Leve</option>
                  <option value="Zephyr">Zephyr — Natural &amp; Calma</option>
                  <option value="Puck">Puck — Descontraída</option>
                </select>
              </div>

              <div className="slider-row">
                <div className="slider-header">
                  <label htmlFor="voice-rate-input">Velocidade (0.8x a 1.3x)</label>
                  <span className="slider-value">{draftRate.toFixed(2)}x</span>
                </div>
                <input
                  id="voice-rate-input"
                  className="voice-range"
                  type="range"
                  min="0.8"
                  max="1.3"
                  step="0.05"
                  value={draftRate}
                  onChange={(e) => setDraftRate(parseFloat(e.target.value))}
                />
              </div>

              <div className="btns-row">
                <button
                  className="test-voice-btn"
                  type="button"
                  onClick={() => {
                    try {
                      desbloquearAudio();
                    } catch {
                      // ignore
                    }
                    speakTextAsync(getTestPhrase(), null, {
                      voiceName: draftVoice,
                      rate: draftRate,
                    });
                  }}
                >
                  Testar voz
                </button>
                <button className="stop-voice-btn" type="button" onClick={pararFala}>
                  Parar fala
                </button>
              </div>
            </div>

            {/* Seção Conta Google & Google Drive */}
            <div className="section-box">
              <span className="field-label field-label-section">
                Google Drive &amp; Memória ({DRIVE_FILE_NAME})
              </span>

              <div className="drive-account-box">
                <p className="drive-account-name">
                  {isGuest ? 'Modo convidado (sem conta Google)' : authUser?.displayName || 'Conta Google conectada'}
                </p>
                <p className="drive-account-email">
                  {isGuest ? 'Conversas salvas apenas localmente neste aparelho.' : authUser?.email || ''}
                </p>
              </div>

              {isGuest && (
                <div className="btns-row">
                  <button
                    className="action-chip-btn primary"
                    type="button"
                    disabled={isLoggingIn}
                    onClick={() => {
                      closePersonaModal();
                      handleGoogleLogin();
                    }}
                  >
                    Entrar com o Google para sincronizar
                  </button>
                </div>
              )}

              <div className="btns-row">
                <button
                  className="action-chip-btn ok"
                  type="button"
                  disabled={!driveConnected || saveDriveBusy}
                  onClick={handleRequestManualSaveDrive}
                >
                  Salvar memória no Drive
                </button>
                <button
                  className="action-chip-btn"
                  type="button"
                  disabled={!driveConnected || loadDriveBusy}
                  onClick={() => {
                    if (authUser && driveAccessToken) {
                      syncLoadFromDrive(authUser, driveAccessToken, { showLoadedToast: true });
                    }
                  }}
                >
                  Carregar memória do Drive
                </button>
              </div>

              <label className="toggle-row" htmlFor="auto-sync-drive-input">
                <span>Sincronização automática no Drive</span>
                <input
                  id="auto-sync-drive-input"
                  className="toggle-checkbox"
                  type="checkbox"
                  disabled={!driveConnected}
                  checked={draftAutoSync}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setDraftAutoSync(checked);
                    setAutoSyncDrive(checked);
                    safeSet(STORAGE_KEYS.autoSync, checked);
                  }}
                />
              </label>

              <div className={`status-pill${driveConnected && !driveError ? ' ok' : ''}${driveError ? ' drive-status-error' : ''}`}>
                {driveStatusMsg}
              </div>

              <div className="btns-row">
                <button className="action-chip-btn primary" type="button" onClick={exportBackupJson}>
                  Exportar backup (.json)
                </button>
                <button
                  className="action-chip-btn"
                  type="button"
                  onClick={() => importBackupInputRef.current?.click()}
                >
                  Importar backup (.json)
                </button>
                <input
                  ref={importBackupInputRef}
                  type="file"
                  accept="application/json,.json"
                  hidden
                  onChange={handleImportBackupChange}
                />
              </div>

              <div className="btns-row">
                <button className="action-chip-btn" type="button" onClick={handleLogout}>
                  {isGuest ? 'Voltar para tela de login' : 'Sair / Trocar conta Google'}
                </button>
              </div>
            </div>

            {/* Seção Fundo do chat */}
            <div className="section-box">
              <span className="field-label field-label-section">Fundo do chat</span>
              <p className="bg-picker-hint">
                Escolha uma imagem para deixar no fundo da conversa. A seleção salva automaticamente.
              </p>
              {personaModalOpen && (
                <div className="bg-picker-grid">
                  <button
                    type="button"
                    className={`bg-picker-item${chatBg === '' ? ' active' : ''}`}
                    aria-label="Fundo padrão escuro"
                    aria-pressed={chatBg === ''}
                    onClick={() => handleSelectChatBg('')}
                  >
                    <span className="bg-picker-none">Padrão</span>
                    {chatBg === '' && <span className="bg-picker-check" aria-hidden="true">✓</span>}
                  </button>
                  {CHAT_BACKGROUNDS.map((bg) => {
                    const isActive = chatBg === bg.src;
                    return (
                      <button
                        key={bg.id}
                        type="button"
                        className={`bg-picker-item${isActive ? ' active' : ''}`}
                        aria-label={bg.label}
                        aria-pressed={isActive}
                        onClick={() => handleSelectChatBg(bg.src)}
                      >
                        <img src={bg.thumb} alt={bg.label} loading="lazy" decoding="async" />
                        {isActive && <span className="bg-picker-check" aria-hidden="true">✓</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="modal-footer">
            <button className="btn btn-ghost" type="button" onClick={handleResetPersona}>
              Restaurar padrão
            </button>
            <div className="footer-right">
              <button className="btn btn-secondary" type="button" onClick={closePersonaModal}>
                Cancelar
              </button>
              <button className="btn btn-primary" type="button" onClick={handleSavePersona}>
                Salvar
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Modal de Confirmação para Atualizar arquivo existente no Google Drive */}
      <div
        className={`modal-overlay${confirmSaveDriveOpen ? ' open' : ''}`}
        onClick={(e) => {
          if (e.target === e.currentTarget) setConfirmSaveDriveOpen(false);
        }}
      >
        <div className="modal-card small">
          <div className="confirm-icon confirm-icon-accent" aria-hidden="true">
            <LightningIcon size={20} />
          </div>
          <h3 className="modal-title modal-title-clear">Atualizar arquivo no Drive?</h3>
          <p className="modal-subtitle">
            O arquivo <strong>{DRIVE_FILE_NAME}</strong> no seu Google Drive será atualizado com {savedCount}{' '}
            mensagem{savedCount === 1 ? '' : 'ns'}.
          </p>
          <div className="confirm-actions">
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => setConfirmSaveDriveOpen(false)}
            >
              Cancelar
            </button>
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => {
                setConfirmSaveDriveOpen(false);
                persistToDrive(false);
              }}
            >
              Confirmar
            </button>
          </div>
        </div>
      </div>

      {/* Modal de Confirmação para Limpar Histórico */}
      <div
        className={`modal-overlay${clearModalOpen ? ' open' : ''}`}
        onClick={(e) => {
          if (e.target === e.currentTarget) setClearModalOpen(false);
        }}
      >
        <div className="modal-card small">
          <div className="confirm-icon" aria-hidden="true">
            <TrashIcon size={20} />
          </div>
          <h3 className="modal-title modal-title-clear">Apagar toda a conversa?</h3>
          <p className="modal-subtitle">O histórico local desta conta será removido.</p>
          {driveFileExists && (
            <label className="clear-drive-option" htmlFor="clear-drive-checkbox">
              <input
                id="clear-drive-checkbox"
                className="toggle-checkbox"
                type="checkbox"
                checked={alsoClearDrive}
                onChange={(e) => setAlsoClearDrive(e.target.checked)}
              />
              <span>
                Também apagar o histórico salvo em <strong>{DRIVE_FILE_NAME}</strong> no seu Google Drive.
              </span>
            </label>
          )}
          <div className="confirm-actions">
            <button className="btn btn-secondary" type="button" onClick={() => setClearModalOpen(false)}>
              Cancelar
            </button>
            <button className="btn btn-danger" type="button" onClick={handleConfirmClear}>
              Limpar tudo
            </button>
          </div>
        </div>
      </div>

      {/* Toast */}
      <div className={`toast${toastVisible ? ' show' : ''}`}>{toastMsg}</div>

      {/* Lightbox para ampliar imagens */}
      <div
        className={`lightbox-overlay${lightboxSrc ? ' open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Imagem ampliada"
        onClick={(e) => {
          if (e.target === e.currentTarget) setLightboxSrc('');
        }}
      >
        <button
          className="lightbox-close"
          type="button"
          aria-label="Fechar imagem"
          onClick={() => setLightboxSrc('')}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
        {lightboxSrc && <img src={lightboxSrc} alt="Imagem ampliada" />}
      </div>
    </div>
  );
}
