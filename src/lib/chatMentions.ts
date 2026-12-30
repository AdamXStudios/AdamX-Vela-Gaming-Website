import type { ChatMentionAlert } from './chatService';
import { emailToKey, normalizeEmail } from './adamxService';

const PING_SOUND_STORAGE_KEY = 'adamx_chat_ping_sound_v1';

let sharedAudioCtx: AudioContext | null = null;

export function isPingSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const val = window.localStorage.getItem(PING_SOUND_STORAGE_KEY);
    return val !== '0';
  } catch {
    return true;
  }
}

export function setPingSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PING_SOUND_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

export function playPingNotificationSound(): void {
  if (typeof window === 'undefined' || !isPingSoundEnabled()) return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }

    const now = sharedAudioCtx.currentTime;
    const playTone = (freq: number, startOffset: number, duration: number, peakGain: number) => {
      if (!sharedAudioCtx) return;
      const osc = sharedAudioCtx.createOscillator();
      const gain = sharedAudioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(sharedAudioCtx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    // Crisp dual-note ping chime (A5 -> E6)
    playTone(880, 0, 0.14, 0.12);
    playTone(1318.5, 0.08, 0.22, 0.1);
  } catch {
    // Ignore autoplay/WebAudio errors
  }
}

export function getBrowserNotificationStatus():
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported' {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<
  'granted' | 'denied' | 'default' | 'unsupported'
> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function showBrowserMentionNotification(params: {
  title: string;
  body: string;
  tag?: string;
  onClick?: () => void;
}): void {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
  if (Notification.permission !== 'granted') return;
  try {
    const n = new Notification(params.title, {
      body: params.body,
      tag: params.tag,
    });
    n.onclick = () => {
      try {
        window.focus();
      } catch {
        // Ignore focus errors
      }
      params.onClick?.();
      n.close();
    };
  } catch {
    // Ignore notification errors (e.g. restricted iframe)
  }
}

export function isAlertTargetingUser(
  alert: ChatMentionAlert,
  ownEmail: string,
  ownUserKey: string,
  isVerifiedModerator: boolean
): boolean {
  if (alert.channelId === 'staff-only' && !isVerifiedModerator) {
    return false;
  }
  const cleanEmail = normalizeEmail(ownEmail);
  const cleanKey = (ownUserKey || (cleanEmail ? emailToKey(cleanEmail) : '')).toLowerCase();
  if (!cleanEmail && !cleanKey) return false;

  // Never notify the sender about their own message
  if (
    (cleanEmail && normalizeEmail(alert.senderEmail) === cleanEmail) ||
    (cleanKey && String(alert.senderUserKey || '').toLowerCase() === cleanKey)
  ) {
    return false;
  }

  if (alert.mentionsEveryone) return true;
  if (
    cleanKey &&
    Array.isArray(alert.targetUserKeys) &&
    alert.targetUserKeys.some((k) => String(k || '').toLowerCase() === cleanKey)
  ) {
    return true;
  }
  if (
    cleanEmail &&
    Array.isArray(alert.targetEmails) &&
    alert.targetEmails.some((e) => normalizeEmail(e) === cleanEmail)
  ) {
    return true;
  }
  return false;
}

function buildSelfTokens(
  ownEmail: string,
  ownUserKey: string,
  ownUsername?: string
): Set<string> {
  const set = new Set<string>(['everyone', 'here', 'all']);
  const cleanEmail = normalizeEmail(ownEmail);
  const cleanKey = String(ownUserKey || (cleanEmail ? emailToKey(cleanEmail) : '')).toLowerCase();
  if (cleanEmail) {
    set.add(cleanEmail);
    const prefix = cleanEmail.split('@')[0];
    if (prefix) set.add(prefix.toLowerCase());
  }
  if (cleanKey) set.add(cleanKey);
  const cleanName = String(ownUsername || '').trim().toLowerCase();
  if (cleanName) {
    set.add(cleanName);
    set.add(cleanName.replace(/\s+/g, ''));
    const firstWord = cleanName.split(/\s+/)[0];
    if (firstWord && firstWord.length >= 2) {
      set.add(firstWord);
    }
  }
  return set;
}

export interface MentionTextSegment {
  type: 'text' | 'mention';
  value: string;
  isSelfMention?: boolean;
  isEveryone?: boolean;
}

export function isMessageMentioningUser(
  text: string,
  ownEmail: string,
  ownUserKey: string,
  ownUsername?: string
): boolean {
  if (!text || !text.includes('@')) return false;
  const selfTokens = buildSelfTokens(ownEmail, ownUserKey, ownUsername);
  const lower = text.toLowerCase();

  // Check multi-word display name first
  const cleanName = String(ownUsername || '').trim().toLowerCase();
  if (cleanName.includes(' ') && cleanName.length >= 3) {
    const needle = `@${cleanName}`;
    const idx = lower.indexOf(needle);
    if (idx !== -1) {
      const before = idx === 0 ? ' ' : lower[idx - 1];
      const after = lower[idx + needle.length] || ' ';
      if (/[\s([{"']/.test(before) && /[\s.,!?;:)\]}"']/.test(after)) {
        return true;
      }
    }
  }

  const regex = /(?:^|[\s([{"'])@([a-zA-Z0-9._@-]{1,64})/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const token = match[1].replace(/[.,!?;:)\]}"']+$/, '').toLowerCase();
    if (token && selfTokens.has(token)) {
      return true;
    }
  }
  return false;
}

export function splitTextWithMentions(
  text: string,
  ownEmail: string,
  ownUserKey: string,
  ownUsername?: string
): MentionTextSegment[] {
  if (!text || !text.includes('@')) {
    return [{ type: 'text', value: text }];
  }

  const selfTokens = buildSelfTokens(ownEmail, ownUserKey, ownUsername);
  const segments: MentionTextSegment[] = [];
  const regex = /(^|[\s([{"'])(@[a-zA-Z0-9._@-]{1,64})/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const prefix = match[1];
    const rawMention = match[2];
    const mentionStart = match.index + prefix.length;

    // Strip trailing sentence punctuation from mention token
    const trimmedMention = rawMention.replace(/[.,!?;:)\]}"']+$/, '');
    const trailingPunct = rawMention.slice(trimmedMention.length);
    const token = trimmedMention.slice(1).toLowerCase();

    if (!token) continue;

    if (mentionStart > lastIndex) {
      segments.push({
        type: 'text',
        value: text.slice(lastIndex, mentionStart),
      });
    }

    const isEveryone = token === 'everyone' || token === 'here' || token === 'all';
    const isSelfMention = isEveryone || selfTokens.has(token);

    segments.push({
      type: 'mention',
      value: trimmedMention,
      isSelfMention,
      isEveryone,
    });

    if (trailingPunct) {
      segments.push({
        type: 'text',
        value: trailingPunct,
      });
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({
      type: 'text',
      value: text.slice(lastIndex),
    });
  }

  return segments.length > 0 ? segments : [{ type: 'text', value: text }];
}
