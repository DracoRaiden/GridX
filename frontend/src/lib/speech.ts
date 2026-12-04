import type { VoiceCommandResponse } from "@/types/grid";

export interface VoicePlaybackCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
  onError?: () => void;
}

let activeAudio: HTMLAudioElement | null = null;
let playbackToken = 0;

/**
 * Immediately stop any active neural MP3 audio element and browser speech synthesis.
 */
export function stopVoiceReply(): void {
  playbackToken += 1;

  if (activeAudio) {
    const audio = activeAudio;
    activeAudio = null;
    audio.onplay = null;
    audio.onended = null;
    audio.onerror = null;
    try {
      audio.pause();
      audio.currentTime = 0;
    } catch {
      // Ignore browser media reset errors when tearing down audio
    }
  }

  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore speechSynthesis cancellation errors
    }
  }
}

function speakWithBrowserFallback(
  res: VoiceCommandResponse,
  token: number,
  callbacks?: VoicePlaybackCallbacks
): void {
  const textToSpeak = (res.speech_text || res.reply || "").trim();
  if (
    !textToSpeak ||
    typeof window === "undefined" ||
    !("speechSynthesis" in window) ||
    typeof SpeechSynthesisUtterance === "undefined"
  ) {
    callbacks?.onError?.();
    callbacks?.onEnd?.();
    return;
  }

  let finished = false;
  const finishOnce = (hadError: boolean) => {
    if (finished || token !== playbackToken) return;
    finished = true;
    if (hadError) {
      callbacks?.onError?.();
    }
    callbacks?.onEnd?.();
  };

  try {
    const utterance = new SpeechSynthesisUtterance(textToSpeak);
    const targetLang = res.reply_language === "ur" ? "ur-PK" : "en-US";
    utterance.lang = targetLang;
    utterance.rate = 0.98;
    utterance.pitch = 0.95;

    const voices = window.speechSynthesis.getVoices?.() || [];
    if (voices.length > 0) {
      const langPrefix = res.reply_language === "ur" ? "ur" : "en";
      const matchingLang = voices.filter((v) => v.lang.toLowerCase().startsWith(langPrefix));
      const maleVoice = matchingLang.find((v) =>
        /\b(male|david|guy|andrew|mark|daniel|george|james|salman|asad|ravi|hemant)\b/i.test(v.name)
      );
      if (maleVoice) {
        utterance.voice = maleVoice;
      } else if (matchingLang[0]) {
        utterance.voice = matchingLang[0];
      }
    }

    utterance.onstart = () => {
      if (token === playbackToken) {
        callbacks?.onStart?.();
      }
    };
    utterance.onend = () => finishOnce(false);
    utterance.onerror = () => finishOnce(true);
    window.speechSynthesis.speak(utterance);
  } catch {
    finishOnce(true);
  }
}

/**
 * Play a VoiceCommandResponse spoken reply using Base64 neural MP3 audio when
 * available, gracefully falling back to browser SpeechSynthesis on missing
 * audio or autoplay rejection.
 */
export function playVoiceReply(
  res: VoiceCommandResponse,
  callbacks?: VoicePlaybackCallbacks
): void {
  stopVoiceReply();
  const token = playbackToken;

  if (
    typeof window !== "undefined" &&
    typeof Audio !== "undefined" &&
    res.audio_base64 &&
    res.audio_mime_type
  ) {
    try {
      const audio = new Audio(`data:${res.audio_mime_type};base64,${res.audio_base64}`);
      activeAudio = audio;

      audio.onended = () => {
        if (activeAudio === audio) {
          activeAudio = null;
        }
        if (token === playbackToken) {
          callbacks?.onEnd?.();
        }
      };

      audio.onerror = () => {
        if (activeAudio === audio) {
          activeAudio = null;
        }
        if (token === playbackToken) {
          speakWithBrowserFallback(res, token, callbacks);
        }
      };

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === "function") {
        playPromise
          .then(() => {
            if (token === playbackToken && activeAudio === audio) {
              callbacks?.onStart?.();
            }
          })
          .catch(() => {
            if (activeAudio === audio) {
              activeAudio = null;
            }
            if (token === playbackToken) {
              speakWithBrowserFallback(res, token, callbacks);
            }
          });
      } else if (token === playbackToken) {
        callbacks?.onStart?.();
      }
      return;
    } catch {
      activeAudio = null;
    }
  }

  speakWithBrowserFallback(res, token, callbacks);
}
