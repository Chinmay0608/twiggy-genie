import { useEffect, useRef, useState } from "react";
import { genieReplyForSpeech } from "@/lib/format-genie-message";

interface SpeechAlternative {
  transcript: string;
}

interface SpeechResult extends ArrayLike<SpeechAlternative> {
  isFinal?: boolean;
}

interface BrowserRecognition {
  lang: string;
  continuous?: boolean;
  interimResults?: boolean;
  processLocally?: boolean;
  onresult: ((event: { results: ArrayLike<SpeechResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop?(): void;
  abort(): void;
}

type SpeechPackStatus = "available" | "downloadable" | "downloading" | "unavailable";
type SpeechPackOptions = { langs: string[]; processLocally: true };
interface RecognitionConstructor {
  new (): BrowserRecognition;
  available?(options: SpeechPackOptions): Promise<SpeechPackStatus>;
  install?(options: SpeechPackOptions): Promise<boolean>;
}

type SpeechWindow = Window & {
  SpeechRecognition?: RecognitionConstructor;
  webkitSpeechRecognition?: RecognitionConstructor;
};

const LOCAL_DICTATION: SpeechPackOptions = { langs: ["en-IN"], processLocally: true };
const MAX_NO_SPEECH_RETRIES = 4;
const MAX_RAPID_EMPTY_ENDS = 2;
const RESTART_DELAY_MS = 120;

export function collectRecognitionTranscript(results: ArrayLike<SpeechResult>) {
  const finals: string[] = [];
  const interims: string[] = [];
  for (let i = 0; i < results.length; i += 1) {
    const result = results[i];
    const piece = result?.[0]?.transcript?.trim();
    if (!piece) continue;
    if (result?.isFinal) finals.push(piece);
    else interims.push(piece);
  }
  return {
    finalText: finals.join(" "),
    interimText: interims.join(" "),
    combined: [...finals, ...interims].join(" "),
  };
}

function browserRecognition() {
  const browser = window as SpeechWindow;
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

function speechErrorMessage(error: string, onDevice: boolean) {
  switch (error) {
    case "not-allowed":
      return "Microphone access is blocked. Check the microphone permission for this site.";
    case "audio-capture":
      return "The browser couldn’t capture audio. Check that your microphone is connected and selected.";
    case "no-speech":
      return "No speech was detected. Tap the mic and try again.";
    case "language-not-supported":
      return "This browser doesn’t support English (India) dictation. Try opening the app in Chrome.";
    case "network":
      return onDevice ? "On-device dictation couldn’t finish. Try again or type your message."
        : "The browser’s speech service couldn’t connect. Try opening the app in a regular Chrome window.";
    case "service-not-allowed":
      return onDevice ? "This browser couldn’t start on-device dictation."
        : "This preview doesn’t allow the browser’s speech service. Try opening the app in a regular Chrome window.";
    default:
      return "Dictation stopped before any words were recognized. Try again or type your message.";
  }
}

export function useGenieVoice(open: boolean, getDraft: () => string, setDraft: (text: string) => void) {
  const recognition = useRef<BrowserRecognition | null>(null);
  const restartTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatOpen = useRef(false);
  const shouldListen = useRef(false);
  const readReplies = useRef(false);
  const localDictation = useRef(false);
  const speechAttempt = useRef<symbol | null>(null);
  const activeUtterance = useRef<SpeechSynthesisUtterance | null>(null);
  const draftPrefix = useRef("");
  const committedText = useRef("");
  const noSpeechRetries = useRef(0);
  const rapidEmptyEnds = useRef(0);
  const getDraftRef = useRef(getDraft);
  const setDraftRef = useRef(setDraft);
  getDraftRef.current = getDraft;
  setDraftRef.current = setDraft;

  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [speakingEnabled, setSpeakingEnabled] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [localAction, setLocalAction] = useState<"try" | "install" | null>(null);
  const [settingUp, setSettingUp] = useState(false);

  function clearRestartTimer() {
    if (restartTimer.current) {
      clearTimeout(restartTimer.current);
      restartTimer.current = null;
    }
  }

  function stopListening(abort = false) {
    shouldListen.current = false;
    speechAttempt.current = null;
    clearRestartTimer();
    const active = recognition.current;
    recognition.current = null;
    if (active) {
      if (!abort && active.stop) active.stop();
      else active.abort();
    }
    setListening(false);
  }

  function stopSpeaking() {
    activeUtterance.current = null;
    setSpeaking(false);
    setSpeakingId(null);
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  }

  useEffect(() => {
    chatOpen.current = open;
    if (!open) {
      stopListening(true);
      stopSpeaking();
      setFeedback("");
      setLocalAction(null);
      setSettingUp(false);
      return;
    }
    return () => {
      chatOpen.current = false;
      stopListening(true);
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function checkLocalDictation(Recognition: RecognitionConstructor, attempt: symbol) {
    if (!Recognition.available) return;
    try {
      const status = await Recognition.available(LOCAL_DICTATION);
      if (!chatOpen.current || speechAttempt.current !== attempt) return;
      if (status === "available") setLocalAction("try");
      else if (Recognition.install && (status === "downloadable" || status === "downloading")) setLocalAction("install");
    } catch {
      // Embedded browsers can restrict the on-device capability check.
    }
  }

  function startRecognition(Recognition: RecognitionConstructor, attempt: symbol) {
    if (!chatOpen.current || !shouldListen.current || speechAttempt.current !== attempt) return;
    clearRestartTimer();
    const onDevice = localDictation.current;
    const next = new Recognition();
    next.lang = LOCAL_DICTATION.langs[0];
    next.continuous = true;
    next.interimResults = true;
    if (onDevice) next.processLocally = true;

    let sessionText = "";
    let heardAnythingInSession = false;
    let lastError = "";
    const startedAt = Date.now();

    next.onresult = (event) => {
      if (recognition.current !== next || !shouldListen.current) return;
      const { combined } = collectRecognitionTranscript(event.results);
      sessionText = combined;
      if (combined) {
        heardAnythingInSession = true;
        noSpeechRetries.current = 0;
        rapidEmptyEnds.current = 0;
      }
      const spoken = [committedText.current, sessionText].filter(Boolean).join(" ");
      setDraftRef.current([draftPrefix.current, spoken].filter(Boolean).join(" "));
    };

    next.onerror = (event) => {
      if (recognition.current !== next) return;
      if (event.error === "aborted" && !shouldListen.current) return;
      if (event.error === "no-speech" && shouldListen.current && noSpeechRetries.current < MAX_NO_SPEECH_RETRIES) {
        lastError = "no-speech";
        noSpeechRetries.current += 1;
        return;
      }
      shouldListen.current = false;
      clearRestartTimer();
      recognition.current = null;
      setListening(false);
      setFeedback(speechErrorMessage(event.error, onDevice));
      if (!onDevice && ["network", "service-not-allowed", "language-not-supported"].includes(event.error)) {
        void checkLocalDictation(Recognition, attempt);
      }
    };

    next.onend = () => {
      if (recognition.current !== next) return;
      recognition.current = null;
      if (sessionText) {
        committedText.current = [committedText.current, sessionText].filter(Boolean).join(" ");
      }
      if (!shouldListen.current || !chatOpen.current || speechAttempt.current !== attempt) {
        setListening(false);
        return;
      }
      if (!heardAnythingInSession && lastError !== "no-speech" && Date.now() - startedAt < 400) {
        rapidEmptyEnds.current += 1;
        if (rapidEmptyEnds.current >= MAX_RAPID_EMPTY_ENDS) {
          shouldListen.current = false;
          setListening(false);
          setFeedback(speechErrorMessage("default", onDevice));
          return;
        }
      }
      // Keep listening across browser-initiated pauses until the user stops or sends.
      restartTimer.current = setTimeout(() => {
        restartTimer.current = null;
        startRecognition(Recognition, attempt);
      }, RESTART_DELAY_MS);
    };

    recognition.current = next;
    try {
      next.start();
    } catch {
      shouldListen.current = false;
      recognition.current = null;
      setListening(false);
      setFeedback("Could not start the microphone. You can still type your message.");
      if (!onDevice) void checkLocalDictation(Recognition, attempt);
    }
  }

  function toggleListening() {
    if (shouldListen.current || recognition.current) {
      stopListening();
      return;
    }
    const Recognition = browserRecognition();
    if (!Recognition) {
      setFeedback("This preview doesn’t support browser dictation. Try opening the app in Chrome.");
      return;
    }
    if (readReplies.current) stopSpeaking();
    const attempt = Symbol();
    speechAttempt.current = attempt;
    shouldListen.current = true;
    draftPrefix.current = getDraftRef.current().trim();
    committedText.current = "";
    noSpeechRetries.current = 0;
    rapidEmptyEnds.current = 0;
    setFeedback("");
    setLocalAction(null);
    setListening(true);
    startRecognition(Recognition, attempt);
  }

  async function enableLocalDictation() {
    if (!localAction || settingUp) return;
    const Recognition = browserRecognition();
    const attempt = Symbol();
    speechAttempt.current = attempt;
    setSettingUp(true);
    try {
      const enabled = localAction === "try" || await Recognition?.install?.(LOCAL_DICTATION);
      if (!chatOpen.current || speechAttempt.current !== attempt) return;
      if (!enabled) {
        setFeedback("This browser couldn’t install English (India) dictation. Try using Chrome or type your message.");
        return;
      }
      localDictation.current = true;
      setLocalAction(null);
      setFeedback("On-device dictation is ready. Tap the mic to speak.");
    } catch {
      if (chatOpen.current && speechAttempt.current === attempt) {
        setFeedback("On-device dictation couldn’t be set up in this preview.");
      }
    } finally {
      if (chatOpen.current && speechAttempt.current === attempt) setSettingUp(false);
    }
  }
  function toggleSpeaking() {
    if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") {
      setFeedback("Reading replies aloud is unavailable in this browser.");
      return;
    }
    readReplies.current = !readReplies.current;
    setSpeakingEnabled(readReplies.current);
    setFeedback("");
    if (!readReplies.current) stopSpeaking();
  }

  function speak(reply: string, messageId?: string) {
    if (!chatOpen.current || !readReplies.current || shouldListen.current || recognition.current || !reply.trim()) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(genieReplyForSpeech(reply));
      utterance.lang = /[\u0900-\u097f]/.test(reply) ? "hi-IN" : "en-IN";
      activeUtterance.current = utterance;
      setSpeaking(true);
      setSpeakingId(messageId ?? null);
      const finish = () => {
        if (activeUtterance.current !== utterance) return;
        activeUtterance.current = null;
        setSpeaking(false);
        setSpeakingId(null);
      };
      utterance.onend = finish;
      utterance.onerror = finish;
      window.speechSynthesis.speak(utterance);
    } catch {
      activeUtterance.current = null;
      setSpeaking(false);
      setSpeakingId(null);
      setFeedback("The browser couldn’t read this reply aloud.");
    }
  }

  return { listening, speaking, speakingId, speakingEnabled, feedback, localAction, settingUp, enableLocalDictation, toggleListening, stopListening, toggleSpeaking, speak, stopSpeaking };
}
