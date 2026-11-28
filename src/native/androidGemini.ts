import { Capacitor, registerPlugin } from '@capacitor/core';
import { VoicePracticeScript } from '../types';

export interface NativeVoiceCoachPayload {
  prompt: string;
  text?: string;
  audioBase64?: string;
  mimeType?: string;
}

export interface NativeVoiceCoachResponse {
  feedback: string;
  model: string;
}

export interface NativeVoiceScriptPayload {
  dateKey?: string;
  avoidSentences?: string[];
}

export interface NativeVoiceScriptResponse {
  script: VoicePracticeScript;
}

interface GeminiVoiceNativePlugin {
  analyzeVoice(payload: NativeVoiceCoachPayload): Promise<NativeVoiceCoachResponse>;
  generateScript(payload: NativeVoiceScriptPayload): Promise<NativeVoiceScriptResponse>;
}

const GeminiVoiceNative = registerPlugin<GeminiVoiceNativePlugin>('GeminiVoice');

export const androidGemini = {
  isNativeAndroid(): boolean {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  },

  async analyzeVoice(payload: NativeVoiceCoachPayload): Promise<NativeVoiceCoachResponse> {
    return GeminiVoiceNative.analyzeVoice(payload);
  },

  async generateScript(payload: NativeVoiceScriptPayload): Promise<NativeVoiceScriptResponse> {
    return GeminiVoiceNative.generateScript(payload);
  },
};
