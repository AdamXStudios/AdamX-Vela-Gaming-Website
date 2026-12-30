import { useEffect, useRef, useState } from 'react';
import {
  EMPTY_NUKE_DIRECTIVE,
  subscribeUserNukeStream,
  type NukeDirective,
  type NukeIconPack,
} from '../lib/nukeService';

interface NukeRuntimeOverlayProps {
  userEmail: string;
  userDisplayName: string;
  isImmuneAdmin: boolean;
  appShellId?: string;
}

const WIPE_NONCE_STORAGE_KEY = 'adamx_nuke_last_wipe_nonce';
const PRESERVED_LOCAL_KEYS = new Set([
  WIPE_NONCE_STORAGE_KEY,
  'adamx_user_email',
  'adamx_user_name',
  'adamx_email_session_v1',
  'adamx_verified_email',
]);

const SVG_NS = 'http://www.w3.org/2000/svg';

// Capture pristine native browser APIs at module load BEFORE any runtime kill-switch overrides them,
// so our Admin restore channel can ALWAYS recover the user cleanly when disarmed.
const NATIVE_APIS =
  typeof window !== 'undefined'
    ? {
        setTimeout: window.setTimeout.bind(window),
        clearTimeout: window.clearTimeout.bind(window),
        setInterval: window.setInterval.bind(window),
        clearInterval: window.clearInterval.bind(window),
        requestAnimationFrame: window.requestAnimationFrame.bind(window),
        cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
        fetch: window.fetch.bind(window),
        WebSocket: window.WebSocket,
        xhrOpen: XMLHttpRequest.prototype.open,
        xhrSend: XMLHttpRequest.prototype.send,
        sendBeacon:
          typeof navigator.sendBeacon === 'function'
            ? navigator.sendBeacon.bind(navigator)
            : null,
        pushState: window.history.pushState.bind(window.history),
        replaceState: window.history.replaceState.bind(window.history),
        addEventListener: EventTarget.prototype.addEventListener,
      }
    : null;

function buildPackIconNodes(pack: Exclude<NukeIconPack, 'none' | 'hidden'>): SVGElement[] {
  const mk = (tag: string, attrs: Record<string, string>) => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v);
    }
    return el;
  };

  switch (pack) {
    case 'skull':
      return [
        mk('circle', { cx: '9', cy: '12', r: '1.2', fill: 'currentColor' }),
        mk('circle', { cx: '15', cy: '12', r: '1.2', fill: 'currentColor' }),
        mk('path', {
          d: 'M8 20v2h8v-2M12.5 17l-.5-1-.5 1h1zM16 20a2 2 0 0 0 1.56-3.25 8 8 0 1 0-11.12 0A2 2 0 0 0 8 20',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '2',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
      ];
    case 'alert':
      return [
        mk('path', {
          d: 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '2',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
        mk('line', { x1: '12', y1: '9', x2: '12', y2: '13', stroke: 'currentColor', 'stroke-width': '2' }),
        mk('circle', { cx: '12', cy: '17', r: '1', fill: 'currentColor' }),
      ];
    case 'ghost':
      return [
        mk('path', {
          d: 'M9 10h.01M15 10h.01M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '2',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
      ];
    case 'ban':
      return [
        mk('circle', {
          cx: '12',
          cy: '12',
          r: '10',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '2',
        }),
        mk('line', {
          x1: '4.93',
          y1: '4.93',
          x2: '19.07',
          y2: '19.07',
          stroke: 'currentColor',
          'stroke-width': '2',
        }),
      ];
    case 'glitch':
      return [
        mk('rect', { x: '3', y: '4', width: '9', height: '7', fill: 'currentColor', opacity: '0.85' }),
        mk('rect', { x: '11', y: '10', width: '10', height: '5', fill: 'currentColor', opacity: '0.6' }),
        mk('rect', { x: '5', y: '16', width: '13', height: '4', fill: 'currentColor' }),
      ];
  }
}

function buildFaviconDataUri(pack: Exclude<NukeIconPack, 'none' | 'hidden'>): string {
  const svgBodies: Record<Exclude<NukeIconPack, 'none' | 'hidden'>, string> = {
    skull:
      '<circle cx="9" cy="12" r="1.4" fill="#ef4444"/><circle cx="15" cy="12" r="1.4" fill="#ef4444"/><path d="M8 20v2h8v-2M16 20a2 2 0 0 0 1.56-3.25 8 8 0 1 0-11.12 0A2 2 0 0 0 8 20" fill="none" stroke="#ef4444" stroke-width="2"/>',
    alert:
      '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" fill="#f59e0b" stroke="#000" stroke-width="1.5"/><line x1="12" y1="9" x2="12" y2="13" stroke="#000" stroke-width="2"/><circle cx="12" cy="17" r="1.2" fill="#000"/>',
    ghost:
      '<path d="M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z" fill="#a855f7"/>',
    ban:
      '<circle cx="12" cy="12" r="10" fill="none" stroke="#dc2626" stroke-width="2.5"/><line x1="5" y1="5" x2="19" y2="19" stroke="#dc2626" stroke-width="2.5"/>',
    glitch:
      '<rect x="2" y="3" width="11" height="7" fill="#ec4899"/><rect x="10" y="10" width="12" height="5" fill="#06b6d4"/><rect x="4" y="16" width="14" height="5" fill="#a3e635"/>',
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${svgBodies[pack]}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function scrambleWord(word: string): string {
  if (word.length <= 3) return word;
  const chars = word.split('');
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

function scrambleTextString(text: string): string {
  return text.replace(/[A-Za-z]{4,}/g, (w) => scrambleWord(w));
}

function setNativeInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextVal: string
): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) {
    setter.call(el, nextVal);
  } else {
    el.value = nextVal;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export function NukeRuntimeOverlay({
  userEmail,
  userDisplayName,
  isImmuneAdmin,
  appShellId = 'adamx-app-shell',
}: NukeRuntimeOverlayProps) {
  const [directive, setDirective] = useState<NukeDirective>(EMPTY_NUKE_DIRECTIVE);
  const [serverImmune, setServerImmune] = useState(false);
  const initializedWipeRef = useRef(false);

  // Track destructive runtime kills so restoring from them triggers a clean full reload
  const hadHardFunctionsKillRef = useRef(false);
  const hadHardHtmlDeleteRef = useRef(false);

  const effectiveImmune = isImmuneAdmin || serverImmune;

  // Subscribe to live Admin Nuke directives over SSE (uses pristine NATIVE_EVENT_SOURCE so it survives function kills)
  useEffect(() => {
    if (!userEmail || isImmuneAdmin) {
      setDirective(EMPTY_NUKE_DIRECTIVE);
      setServerImmune(isImmuneAdmin);
      return;
    }

    const unsub = subscribeUserNukeStream(
      userEmail,
      userDisplayName,
      ({ immune, directive: next }) => {
        setServerImmune(immune);
        const resolved = immune ? EMPTY_NUKE_DIRECTIVE : next;
        setDirective(resolved);

        // If Admin just disarmed a destructive kill (deleted HTML or deleted runtime functions),
        // reload the page immediately so the app boots completely fresh and functional again.
        if (
          (hadHardFunctionsKillRef.current && !resolved.stopAllFunctions) ||
          (hadHardHtmlDeleteRef.current && !resolved.removeAllHtml)
        ) {
          hadHardFunctionsKillRef.current = false;
          hadHardHtmlDeleteRef.current = false;
          window.location.reload();
        }
      }
    );

    return () => {
      unsub();
    };
  }, [userEmail, userDisplayName, isImmuneAdmin]);

  // 7. REAL One-Shot Wipe Local Data (localStorage + sessionStorage + Cache Storage) & Force Reload
  useEffect(() => {
    if (effectiveImmune) return;
    const nonce = directive.wipeLocalNonce || 0;
    if (nonce <= 0) return;

    const runWipe = async () => {
      try {
        const storedRaw = window.localStorage.getItem(WIPE_NONCE_STORAGE_KEY);
        const storedNonce = storedRaw !== null ? Number(storedRaw) : -1;

        if (!initializedWipeRef.current && storedRaw === null) {
          initializedWipeRef.current = true;
          window.localStorage.setItem(WIPE_NONCE_STORAGE_KEY, String(nonce));
          return;
        }

        initializedWipeRef.current = true;
        if (nonce > storedNonce) {
          const keysToRemove: string[] = [];
          for (let i = 0; i < window.localStorage.length; i += 1) {
            const k = window.localStorage.key(i);
            if (!k) continue;
            if (
              PRESERVED_LOCAL_KEYS.has(k) ||
              k.startsWith('firebase:') ||
              k.startsWith('adamx_email')
            ) {
              continue;
            }
            keysToRemove.push(k);
          }
          for (const k of keysToRemove) {
            window.localStorage.removeItem(k);
          }
          try {
            window.sessionStorage.clear();
          } catch {
            // ignore
          }
          try {
            if ('caches' in window) {
              const names = await window.caches.keys();
              await Promise.all(names.map((n) => window.caches.delete(n)));
            }
          } catch {
            // ignore
          }
          window.localStorage.setItem(WIPE_NONCE_STORAGE_KEY, String(nonce));
          window.location.reload();
        }
      } catch {
        // Ignore storage errors
      }
    };

    void runWipe();
  }, [directive.wipeLocalNonce, effectiveImmune]);

  // 1. REAL Stop All Functions — Actually deletes/disables app functions, timers, RAF loops, fetch, XHR, WebSockets, iframes, and interactive handlers
  useEffect(() => {
    if (effectiveImmune || !directive.stopAllFunctions || !NATIVE_APIS) return;
    hadHardFunctionsKillRef.current = true;

    const shell = document.getElementById(appShellId);

    // A) Clear every currently running app setTimeout / setInterval / requestAnimationFrame
    const probeId = NATIVE_APIS.setTimeout(() => {}, 0);
    for (let id = 1; id <= probeId + 50; id += 1) {
      NATIVE_APIS.clearTimeout(id);
      NATIVE_APIS.clearInterval(id);
    }
    const rafProbe = NATIVE_APIS.requestAnimationFrame(() => {});
    for (let id = 1; id <= rafProbe + 50; id += 1) {
      NATIVE_APIS.cancelAnimationFrame(id);
    }

    // B) Neutralize global runtime functions so NO app code can schedule timers, animations, or network calls
    const deadNoop = () => 0;
    const deadPromise = () => Promise.reject(new Error('All functions have been terminated.'));

    (window as unknown as Record<string, unknown>).setTimeout = deadNoop;
    (window as unknown as Record<string, unknown>).setInterval = deadNoop;
    (window as unknown as Record<string, unknown>).requestAnimationFrame = deadNoop;
    (window as unknown as Record<string, unknown>).fetch = deadPromise;
    (window as unknown as Record<string, unknown>).WebSocket = function DeadWebSocket() {
      throw new Error('All functions have been terminated.');
    };
    XMLHttpRequest.prototype.open = function deadOpen() {};
    XMLHttpRequest.prototype.send = function deadSend() {};
    if (typeof navigator.sendBeacon === 'function') {
      try {
        (navigator as unknown as Record<string, unknown>).sendBeacon = () => false;
      } catch {
        // ignore read-only navigator property
      }
    }
    try {
      window.history.pushState = () => {};
      window.history.replaceState = () => {};
    } catch {
      // ignore
    }

    // C) Strip and kill every active DOM function inside the app shell (iframes, buttons, forms, links, media, event handlers)
    if (shell) {
      shell.setAttribute('inert', '');
      shell.querySelectorAll('iframe').forEach((frame) => {
        try {
          frame.src = 'about:blank';
          frame.removeAttribute('srcdoc');
        } catch {
          // ignore
        }
      });
      shell.querySelectorAll('audio, video').forEach((media) => {
        try {
          const m = media as HTMLMediaElement;
          m.pause();
          m.removeAttribute('src');
          m.load();
        } catch {
          // ignore
        }
      });
      shell.querySelectorAll<HTMLElement>('button, input, select, textarea, a, form').forEach((el) => {
        if ('disabled' in el) {
          (el as HTMLButtonElement).disabled = true;
        }
        el.onclick = null;
        el.oninput = null;
        el.onchange = null;
        el.onsubmit = null;
        el.onkeydown = null;
        if (el instanceof HTMLAnchorElement) {
          el.removeAttribute('href');
        }
        // Replace interactive elements with inert clones to physically strip all attached JS/React listeners
        if (el.parentNode && el.tagName !== 'FORM') {
          try {
            const deadClone = el.cloneNode(true) as HTMLElement;
            deadClone.style.pointerEvents = 'none';
            el.parentNode.replaceChild(deadClone, el);
          } catch {
            // ignore
          }
        }
      });
    }

    // D) Capture-phase hard block on all remaining window/document events
    const blocker = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    };

    const blockedEvents = [
      'click',
      'dblclick',
      'mousedown',
      'mouseup',
      'pointerdown',
      'pointerup',
      'keydown',
      'keyup',
      'keypress',
      'submit',
      'input',
      'change',
      'contextmenu',
      'touchstart',
      'wheel',
    ];

    for (const ev of blockedEvents) {
      NATIVE_APIS.addEventListener.call(window, ev, blocker, {
        capture: true,
        passive: false,
      });
    }

    return () => {
      // Restore native APIs cleanly
      (window as unknown as Record<string, unknown>).setTimeout = NATIVE_APIS.setTimeout;
      (window as unknown as Record<string, unknown>).setInterval = NATIVE_APIS.setInterval;
      (window as unknown as Record<string, unknown>).requestAnimationFrame =
        NATIVE_APIS.requestAnimationFrame;
      (window as unknown as Record<string, unknown>).fetch = NATIVE_APIS.fetch;
      (window as unknown as Record<string, unknown>).WebSocket = NATIVE_APIS.WebSocket;
      XMLHttpRequest.prototype.open = NATIVE_APIS.xhrOpen;
      XMLHttpRequest.prototype.send = NATIVE_APIS.xhrSend;
      if (NATIVE_APIS.sendBeacon) {
        try {
          (navigator as unknown as Record<string, unknown>).sendBeacon = NATIVE_APIS.sendBeacon;
        } catch {
          // ignore
        }
      }
      try {
        window.history.pushState = NATIVE_APIS.pushState;
        window.history.replaceState = NATIVE_APIS.replaceState;
      } catch {
        // ignore
      }
      for (const ev of blockedEvents) {
        window.removeEventListener(ev, blocker, { capture: true });
      }
    };
  }, [directive.stopAllFunctions, effectiveImmune, appShellId]);

  // 2. REAL Remove All HTML Stuff — Actually deletes all HTML nodes inside the app shell & strips title/favicons/styles
  useEffect(() => {
    if (effectiveImmune || !directive.removeAllHtml) return;
    hadHardHtmlDeleteRef.current = true;

    const purgeDom = () => {
      const shell = document.getElementById(appShellId);
      if (shell && shell.childNodes.length > 0) {
        // Actually destroy every child HTML element in the DOM tree
        shell.replaceChildren();
      }
      document.title = '';
      document.querySelectorAll('link[rel*="icon"]').forEach((l) => l.remove());
      document.querySelectorAll('style:not([data-nuke-keep])').forEach((s) => s.remove());
    };

    purgeDom();

    const shell = document.getElementById(appShellId);
    const observer = shell
      ? new MutationObserver(() => {
          if (shell.childNodes.length > 0) {
            shell.replaceChildren();
          }
        })
      : null;
    if (shell && observer) {
      observer.observe(shell, { childList: true, subtree: true });
    }

    return () => {
      observer?.disconnect();
    };
  }, [directive.removeAllHtml, effectiveImmune, appShellId]);

  // 3A. REAL Switch All Icons — Swaps every <svg>, <img> icon, AND browser tab favicon with full restoration
  useEffect(() => {
    if (effectiveImmune || directive.iconPack === 'none') return;
    const shell = document.getElementById(appShellId);
    if (!shell) return;

    const pack = directive.iconPack;
    const originals = new Map<
      SVGSVGElement,
      { viewBox: string | null; visibility: string; children: Node[] }
    >();
    const origImages = new Map<HTMLImageElement, string>();

    // Swap browser tab favicon too!
    const existingIcons = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel*="icon"]'));
    const origIconHrefs = existingIcons.map((el) => ({ el, href: el.href }));
    let injectedFavicon: HTMLLinkElement | null = null;
    if (pack !== 'hidden') {
      const uri = buildFaviconDataUri(pack);
      if (existingIcons.length > 0) {
        existingIcons.forEach((el) => {
          el.href = uri;
        });
      } else {
        injectedFavicon = document.createElement('link');
        injectedFavicon.rel = 'icon';
        injectedFavicon.href = uri;
        document.head.appendChild(injectedFavicon);
      }
    }

    const swapSvg = (svg: SVGSVGElement) => {
      if (originals.has(svg)) return;
      const savedChildren = Array.from(svg.childNodes).map((n) => n.cloneNode(true));
      originals.set(svg, {
        viewBox: svg.getAttribute('viewBox'),
        visibility: svg.style.visibility,
        children: savedChildren,
      });

      if (pack === 'hidden') {
        svg.style.visibility = 'hidden';
        return;
      }

      svg.setAttribute('viewBox', '0 0 24 24');
      while (svg.firstChild) {
        svg.removeChild(svg.firstChild);
      }
      for (const node of buildPackIconNodes(pack)) {
        svg.appendChild(node);
      }
    };

    const swapSmallIcons = () => {
      shell.querySelectorAll('svg').forEach((node) => {
        if (node instanceof SVGSVGElement) {
          swapSvg(node);
        }
      });
      if (pack !== 'hidden') {
        const uri = buildFaviconDataUri(pack);
        shell.querySelectorAll<HTMLImageElement>('img').forEach((img) => {
          if (origImages.has(img)) return;
          const rect = img.getBoundingClientRect();
          if (rect.width > 0 && rect.width <= 64 && rect.height <= 64) {
            origImages.set(img, img.src);
            img.src = uri;
          }
        });
      }
    };

    swapSmallIcons();

    const observer = new MutationObserver(() => {
      swapSmallIcons();
    });
    observer.observe(shell, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      origIconHrefs.forEach(({ el, href }) => {
        el.href = href;
      });
      injectedFavicon?.remove();
      origImages.forEach((src, img) => {
        if (img.isConnected) img.src = src;
      });
      origImages.clear();
      originals.forEach((orig, svg) => {
        if (!svg.isConnected) return;
        svg.style.visibility = orig.visibility;
        if (orig.viewBox !== null) {
          svg.setAttribute('viewBox', orig.viewBox);
        } else {
          svg.removeAttribute('viewBox');
        }
        while (svg.firstChild) {
          svg.removeChild(svg.firstChild);
        }
        for (const child of orig.children) {
          svg.appendChild(child);
        }
      });
      originals.clear();
    };
  }, [directive.iconPack, effectiveImmune, appShellId]);

  // 3B. REAL Switch All Scripts — Genuine JS physics/behavior replacement engines (zero eval, 100% reversible)
  useEffect(() => {
    if (effectiveImmune || directive.scriptMode === 'none' || !NATIVE_APIS) return;
    const shell = document.getElementById(appShellId);
    if (!shell) return;

    const mode = directive.scriptMode;

    if (mode === 'runaway_ui') {
      const dodged = new Set<HTMLElement>();
      const onMove = (e: MouseEvent) => {
        const targets = shell.querySelectorAll<HTMLElement>('button, a, input');
        targets.forEach((el) => {
          const rect = el.getBoundingClientRect();
          const cx = rect.left + rect.width / 2;
          const cy = rect.top + rect.height / 2;
          const dx = cx - e.clientX;
          const dy = cy - e.clientY;
          const dist = Math.hypot(dx, dy);
          if (dist < 130 && dist > 1) {
            const push = ((130 - dist) / 130) * 140;
            const tx = Math.max(-220, Math.min(220, (dx / dist) * push));
            const ty = Math.max(-140, Math.min(140, (dy / dist) * push));
            el.style.transition = 'transform 90ms ease-out';
            el.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px)`;
            dodged.add(el);
          }
        });
      };
      window.addEventListener('mousemove', onMove, { passive: true });
      return () => {
        window.removeEventListener('mousemove', onMove);
        dodged.forEach((el) => {
          el.style.transform = '';
          el.style.transition = '';
        });
      };
    }

    if (mode === 'scramble_text') {
      const savedText = new Map<Text, string>();
      const origTitle = document.title;
      const runScramble = () => {
        const walker = document.createTreeWalker(shell, NodeFilter.SHOW_TEXT);
        let cur = walker.nextNode();
        while (cur) {
          const textNode = cur as Text;
          const parentTag = textNode.parentElement?.tagName;
          if (
            parentTag !== 'SCRIPT' &&
            parentTag !== 'STYLE' &&
            textNode.nodeValue &&
            textNode.nodeValue.trim().length > 3
          ) {
            if (!savedText.has(textNode)) {
              savedText.set(textNode, textNode.nodeValue);
            }
            const base = savedText.get(textNode) || textNode.nodeValue;
            textNode.nodeValue = scrambleTextString(base);
          }
          cur = walker.nextNode();
        }
        if (origTitle) {
          document.title = scrambleTextString(origTitle);
        }
      };
      runScramble();
      const timer = NATIVE_APIS.setInterval(runScramble, 1200);
      return () => {
        NATIVE_APIS.clearInterval(timer);
        document.title = origTitle;
        savedText.forEach((orig, node) => {
          if (node.isConnected) node.nodeValue = orig;
        });
        savedText.clear();
      };
    }

    if (mode === 'gravity_fall') {
      // Real 2D gravity physics loop dropping interactive blocks & cards to the bottom of the screen with bounce
      const els = Array.from(
        shell.querySelectorAll<HTMLElement>('button, a, input, select, h1, h2, h3')
      ).slice(0, 120);
      const bodies = els.map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          el,
          y: 0,
          vy: Math.random() * 2,
          rot: 0,
          vrot: (Math.random() - 0.5) * 3.5,
          maxDrop: Math.max(0, window.innerHeight - rect.bottom - 8),
        };
      });

      let rafId = 0;
      const step = () => {
        for (const b of bodies) {
          b.vy += 0.65;
          b.y += b.vy;
          b.rot += b.vrot;
          if (b.y > b.maxDrop) {
            b.y = b.maxDrop;
            b.vy = -b.vy * 0.45;
            b.vrot *= 0.7;
            if (Math.abs(b.vy) < 0.8) {
              b.vy = 0;
              b.vrot = 0;
            }
          }
          b.el.style.transform = `translateY(${b.y.toFixed(1)}px) rotate(${b.rot.toFixed(1)}deg)`;
        }
        rafId = NATIVE_APIS.requestAnimationFrame(step);
      };
      rafId = NATIVE_APIS.requestAnimationFrame(step);

      return () => {
        NATIVE_APIS.cancelAnimationFrame(rafId);
        for (const b of bodies) {
          b.el.style.transform = '';
        }
      };
    }

    if (mode === 'dvd_drift') {
      // Real JS bouncing DVD physics on panels
      const panels = Array.from(shell.querySelectorAll<HTMLElement>('aside, main')).slice(0, 4);
      const states = panels.map((el, idx) => ({
        el,
        x: 0,
        y: 0,
        vx: (idx % 2 === 0 ? 1 : -1) * 2.4,
        vy: (idx % 2 === 0 ? 1.8 : -2.1),
      }));
      let rafId = 0;
      const step = () => {
        for (const s of states) {
          s.x += s.vx;
          s.y += s.vy;
          if (Math.abs(s.x) > 55) s.vx = -s.vx;
          if (Math.abs(s.y) > 40) s.vy = -s.vy;
          s.el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px)`;
        }
        rafId = NATIVE_APIS.requestAnimationFrame(step);
      };
      rafId = NATIVE_APIS.requestAnimationFrame(step);
      return () => {
        NATIVE_APIS.cancelAnimationFrame(rafId);
        states.forEach((s) => {
          s.el.style.transform = '';
        });
      };
    }

    if (mode === 'mirror_flip') {
      const styleEl = document.createElement('style');
      styleEl.setAttribute('data-nuke-script', 'mirror_flip');
      styleEl.textContent = `#${appShellId} { transform: scaleX(-1) !important; }`;
      document.head.appendChild(styleEl);

      // Also invert scroll wheel direction!
      const invertScroll = (e: WheelEvent) => {
        const target = e.target as HTMLElement | null;
        const scrollable = target?.closest('[class*="overflow-y"]') as HTMLElement | null;
        if (scrollable) {
          e.preventDefault();
          scrollable.scrollTop -= e.deltaY;
        }
      };
      window.addEventListener('wheel', invertScroll, { passive: false });
      return () => {
        styleEl.remove();
        window.removeEventListener('wheel', invertScroll);
      };
    }

    // disco_pulse: Real live JS hue & color strober
    let hue = 0;
    const origFilter = shell.style.filter;
    const timer = NATIVE_APIS.setInterval(() => {
      hue = (hue + 28) % 360;
      shell.style.filter = `hue-rotate(${hue}deg) saturate(2.2)`;
    }, 90);
    return () => {
      NATIVE_APIS.clearInterval(timer);
      shell.style.filter = origFilter;
    };
  }, [directive.scriptMode, effectiveImmune, appShellId]);

  // 5. REAL Input & Keyboard Jammer
  useEffect(() => {
    if (effectiveImmune || directive.inputJammer === 'none') return;
    const mode = directive.inputJammer;

    if (mode === 'block_typing') {
      const onKey = (e: KeyboardEvent) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      };
      window.addEventListener('keydown', onKey, { capture: true });
      return () => window.removeEventListener('keydown', onKey, { capture: true });
    }

    if (mode === 'reverse_typing' || mode === 'caps_chaos') {
      const onKey = (e: KeyboardEvent) => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
        const target = e.target;
        if (
          !(target instanceof HTMLInputElement) &&
          !(target instanceof HTMLTextAreaElement)
        ) {
          return;
        }
        e.preventDefault();
        const ch =
          mode === 'caps_chaos'
            ? Math.random() > 0.5
              ? e.key.toUpperCase()
              : e.key.toLowerCase()
            : e.key;
        const cur = target.value || '';
        const nextVal = mode === 'reverse_typing' ? ch + cur : cur + ch;
        setNativeInputValue(target, nextVal);
      };
      window.addEventListener('keydown', onKey, { capture: true });
      return () => window.removeEventListener('keydown', onKey, { capture: true });
    }

    if (mode === 'swap_clicks') {
      // Real click hijacker: redirects user clicks to a random OTHER button inside the app!
      let forwarding = false;
      const onClick = (e: MouseEvent) => {
        if (forwarding) return;
        const shell = document.getElementById(appShellId);
        if (!shell) return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        const candidates = Array.from(shell.querySelectorAll<HTMLButtonElement>('button')).filter(
          (b) => !b.disabled && b !== e.target
        );
        if (candidates.length > 0) {
          const picked = candidates[Math.floor(Math.random() * candidates.length)];
          forwarding = true;
          try {
            picked.click();
          } finally {
            forwarding = false;
          }
        }
      };
      window.addEventListener('click', onClick, { capture: true });
      return () => window.removeEventListener('click', onClick, { capture: true });
    }
  }, [directive.inputJammer, effectiveImmune, appShellId]);

  // 6. REAL Visual Chaos Engine
  useEffect(() => {
    if (effectiveImmune || directive.visualChaos === 'none') return;
    const mode = directive.visualChaos;
    const styleEl = document.createElement('style');
    styleEl.setAttribute('data-nuke-visual', mode);

    if (mode === 'upside_down') {
      styleEl.textContent = `#${appShellId} { transform: rotate(180deg) !important; transform-origin: center center !important; }`;
    } else if (mode === 'invert_colors') {
      styleEl.textContent = `#${appShellId} { filter: invert(1) hue-rotate(180deg) !important; }`;
    } else if (mode === 'extreme_blur') {
      styleEl.textContent = `#${appShellId} { filter: blur(9px) !important; }`;
    } else if (mode === 'tiny_shrink') {
      styleEl.textContent = `#${appShellId} { transform: scale(0.35) !important; transform-origin: center center !important; }`;
    } else if (mode === 'earthquake') {
      styleEl.textContent = `
        @keyframes adamxNukeQuake {
          0% { transform: translate(0px, 0px) rotate(0deg); }
          20% { transform: translate(-8px, 6px) rotate(-0.8deg); }
          40% { transform: translate(8px, -6px) rotate(0.8deg); }
          60% { transform: translate(-6px, -7px) rotate(-0.5deg); }
          80% { transform: translate(7px, 6px) rotate(0.6deg); }
          100% { transform: translate(0px, 0px) rotate(0deg); }
        }
        #${appShellId} {
          animation: adamxNukeQuake 0.14s linear infinite !important;
        }
      `;
    }

    document.head.appendChild(styleEl);
    return () => {
      styleEl.remove();
    };
  }, [directive.visualChaos, effectiveImmune, appShellId]);

  // Update tab title & pause media when Force Trap Screen is active
  useEffect(() => {
    if (effectiveImmune || directive.forceTrapScreen === 'none') return;
    const prevTitle = document.title;
    const titles: Record<string, string> = {
      bsod: 'CRITICAL_PROCESS_DIED',
      error_404: '404 Not Found',
      fake_update: 'Working on updates 99%',
      terminated: 'Session Terminated',
    };
    document.title = titles[directive.forceTrapScreen] || prevTitle;

    const shell = document.getElementById(appShellId);
    shell?.querySelectorAll('audio, video').forEach((m) => {
      try {
        (m as HTMLMediaElement).pause();
      } catch {
        // ignore
      }
    });

    return () => {
      document.title = prevTitle;
    };
  }, [directive.forceTrapScreen, effectiveImmune, appShellId]);

  if (effectiveImmune) return null;

  // Priority 1: Force Trap Screen overlay
  if (directive.forceTrapScreen !== 'none') {
    const customMsg = directive.trapMessage?.trim();

    if (directive.forceTrapScreen === 'bsod') {
      return (
        <div
          className="fixed inset-0 z-[9999] bg-[#0078D7] text-white flex items-center justify-center p-8 select-none"
          role="alertdialog"
          aria-live="assertive"
        >
          <div className="max-w-2xl w-full space-y-6">
            <div className="text-8xl font-light leading-none">:(</div>
            <h1 className="text-2xl sm:text-3xl font-normal leading-snug">
              Your session ran into a problem and needs to restart. We&apos;re just collecting some error info, and then we&apos;ll restart for you.
            </h1>
            {customMsg && (
              <p className="text-base text-white/90 font-medium border-t border-white/25 pt-4">
                {customMsg}
              </p>
            )}
            <div className="text-lg font-mono tabular-nums">99% complete</div>
            <div className="text-xs text-white/80 font-mono space-y-1 pt-2">
              <div>Stop code: CRITICAL_PROCESS_DIED</div>
              <div>What failed: adamx_session_host.sys</div>
            </div>
          </div>
        </div>
      );
    }

    if (directive.forceTrapScreen === 'error_404') {
      return (
        <div
          className="fixed inset-0 z-[9999] bg-white dark:bg-[#0A0C10] text-zinc-900 dark:text-zinc-100 flex items-center justify-center p-8 select-none"
          role="alertdialog"
        >
          <div className="max-w-md w-full space-y-3 text-center">
            <div className="font-mono text-6xl font-bold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-50">
              404
            </div>
            <h1 className="text-lg font-semibold">Page Not Found</h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              {customMsg || 'The requested resource is no longer available on this server.'}
            </p>
          </div>
        </div>
      );
    }

    if (directive.forceTrapScreen === 'fake_update') {
      return (
        <div
          className="fixed inset-0 z-[9999] bg-[#0B111E] text-white flex flex-col items-center justify-center p-8 gap-5 select-none"
          role="alertdialog"
        >
          <div className="w-10 h-10 rounded-full border-4 border-white/20 border-t-white animate-spin" />
          <div className="text-center space-y-1.5 max-w-md">
            <div className="text-xl font-medium">Working on updates · 99%</div>
            <p className="text-sm text-zinc-400">
              {customMsg || "Don't turn off your device. This will take a while."}
            </p>
          </div>
        </div>
      );
    }

    return (
      <div
        className="fixed inset-0 z-[9999] bg-[#0A0C10] text-zinc-100 flex items-center justify-center p-8 select-none"
        role="alertdialog"
      >
        <div className="max-w-md w-full rounded-xl border border-rose-500/40 bg-[#11141B] p-6 text-center space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-rose-400">
            Session Terminated
          </div>
          <h1 className="font-display text-xl font-bold text-white">
            Workspace Suspended
          </h1>
          <p className="text-sm text-zinc-400">
            {customMsg || 'An administrator has temporarily suspended this session.'}
          </p>
        </div>
      </div>
    );
  }

  // Priority 2: Remove All HTML Stuff — DOM inside #adamx-app-shell is physically emptied; nothing rendered!
  if (directive.removeAllHtml) {
    return null;
  }

  // Priority 3: Stop All Functions — functions/timers/network/handlers are physically killed
  if (directive.stopAllFunctions) {
    return (
      <div
        className="fixed inset-0 z-[9997] cursor-not-allowed bg-transparent"
        aria-label="All functions terminated"
      />
    );
  }

  return null;
}
