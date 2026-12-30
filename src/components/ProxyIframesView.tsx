import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Code2,
  ExternalLink,
  Globe,
  Layers,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { buildProxyFrameUrl } from '../lib/proxy';

export type ProxyIframeKind = 'embed' | 'url';

export interface ProxyIframeEntry {
  id: string;
  name: string;
  description: string;
  kind: ProxyIframeKind;
  /** For 'url' entries: target https:// URL. For 'embed' entries: HTML or <script> snippet. */
  source: string;
  builtIn?: boolean;
  favorite?: boolean;
  createdAt: number;
}

interface ProxyIframesViewProps {
  onOpenInBrowser: (url: string, title?: string) => void;
}

const STORAGE_KEY = 'adamx_proxy_iframes_v1';

const VUS_EMBED_SNIPPET = `<script>
fetch("https://cdn.jsdelivr.net/gh/Cra-Z-Gaming/VUS/ML.html")
.then(r=>r.text())
.then(h=>{document.write(h);document.close()})
</script>`;

const DEFAULT_PROXY_ENTRIES: ProxyIframeEntry[] = [
  {
    id: 'builtin-vus-ml',
    name: 'VUS MultiLauncher',
    description: 'Embedded VUS Hub & VUS-OS launcher with built-in about:blank iframe support.',
    kind: 'embed',
    source: VUS_EMBED_SNIPPET,
    builtIn: true,
    favorite: true,
    createdAt: 100,
  },
  {
    id: 'builtin-rook',
    name: 'Rook (StudyLeaf)',
    description: 'Tabbed web proxy browser with built-in search, bookmarks, and quick launch.',
    kind: 'url',
    source: 'https://rook.us-lax-4.linodeobjects.com/index.svg',
    builtIn: true,
    favorite: false,
    createdAt: 99,
  },
  {
    id: 'builtin-studyloft',
    name: 'StudyLoft (Kite)',
    description: 'Fast multi-tab browser with themes, search engines, and instant page loading.',
    kind: 'url',
    source: 'https://studyloft.us-lax-4.linodeobjects.com/index.html',
    builtIn: true,
    favorite: false,
    createdAt: 98,
  },
  {
    id: 'builtin-studygate',
    name: 'StudyGate',
    description: 'Web browser and games portal with customizable themes and fullscreen mode.',
    kind: 'url',
    source: 'https://us-lax-4.linodeobjects.com/studygate/index.html',
    builtIn: true,
    favorite: false,
    createdAt: 97,
  },
  {
    id: 'builtin-fern',
    name: 'Fern',
    description: 'All-in-one browser, games library, music, and tools dashboard.',
    kind: 'url',
    source: 'https://ilybull.s3.dualstack.us-east-1.amazonaws.com/math.html',
    builtIn: true,
    favorite: false,
    createdAt: 96,
  },
  {
    id: 'builtin-beiswenger',
    name: 'Beiswenger Unblocked',
    description: 'Curated unblocked games hub with inline about:blank game launching.',
    kind: 'url',
    source: 'https://beiswenger.net/unblocked/',
    builtIn: true,
    favorite: false,
    createdAt: 95,
  },
];

function loadSavedEntries(): ProxyIframeEntry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PROXY_ENTRIES;
    const parsed = JSON.parse(raw) as ProxyIframeEntry[];
    if (!Array.isArray(parsed)) return DEFAULT_PROXY_ENTRIES;

    const savedById = new Map<string, ProxyIframeEntry>();
    for (const item of parsed) {
      if (item && typeof item.id === 'string') {
        savedById.set(item.id, item);
      }
    }

    const builtInIds = new Set(DEFAULT_PROXY_ENTRIES.map((e) => e.id));
    const mergedBuiltIns = DEFAULT_PROXY_ENTRIES.map((def) => {
      const saved = savedById.get(def.id);
      return {
        ...def,
        favorite: saved !== undefined ? Boolean(saved.favorite) : Boolean(def.favorite),
      };
    });

    const custom = parsed.filter(
      (item) =>
        item &&
        typeof item.id === 'string' &&
        !item.builtIn &&
        !builtInIds.has(item.id) &&
        typeof item.name === 'string' &&
        typeof item.source === 'string' &&
        (item.kind === 'embed' || item.kind === 'url'),
    );

    return [...mergedBuiltIns, ...custom];
  } catch {
    return DEFAULT_PROXY_ENTRIES;
  }
}

function saveEntries(entries: ProxyIframeEntry[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, 60)));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Builds the silent runtime bridge injected inside the same-origin about:blank iframe.
 * - Transparently rewrites external http(s) fetches, XHRs, and dynamic iframe src attributes
 *   through the app's background transport layer without exposing internals.
 * - Intercepts all window.open("about:blank") / window.open(url) calls so every about:blank
 *   launch loads directly inside a full-bleed child iframe instead of popping out.
 * - Recursively preserves itself across document.write(...) calls at any nesting depth.
 */
function buildFrameBridgeScript(): string {
  return `(function __pfBoot(){
var ORIGIN=window.location.origin;
function b64u(str){
  try{
    var bytes=new TextEncoder().encode(str);
    var bin='';
    for(var i=0;i<bytes.length;i++)bin+=String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
  }catch(_){return '';}
}
function mapUrl(raw){
  if(typeof raw!=='string')return raw;
  var t=raw.trim();
  if(!t||t.startsWith('#')||t.startsWith('data:')||t.startsWith('blob:')||t.startsWith('about:')||t.startsWith('javascript:'))return raw;
  if(t.startsWith('/p/')||t.startsWith('/api/'))return raw;
  try{
    var u=new URL(t,ORIGIN);
    if(u.origin===ORIGIN)return raw;
    if(u.protocol!=='http:'&&u.protocol!=='https:')return raw;
    var enc=b64u(u.origin);
    if(!enc)return raw;
    var p=u.pathname&&u.pathname.startsWith('/')?u.pathname:('/'+(u.pathname||''));
    return ORIGIN+'/p/'+enc+p+(u.search||'')+(u.hash||'');
  }catch(_){return raw;}
}
var SELF_SRC='<scr'+'ipt>('+__pfBoot.toString()+')();<\\/scr'+'ipt>';
function rewriteStaticTags(html){
  if(typeof html!=='string'||!html)return html;
  return html.replace(/<(iframe|script|img|audio|video|source|embed|link)\b([^>]*?)>/gi,function(full,tag,attrs){
    var cleaned=attrs.replace(/\\s+(?:integrity|crossorigin|nonce)(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+))?/gi,'');
    var attrName=tag.toLowerCase()==='link'?'href':'src';
    var re=new RegExp('(\\b'+attrName+'\\s*=\\s*)(["\'])(https?:\\/\\/[^"\']+)\\2','i');
    var nextAttrs=cleaned.replace(re,function(m,prefix,quote,url){
      return prefix+quote+mapUrl(url)+quote;
    });
    return '<'+tag+nextAttrs+'>';
  });
}
function injectBridgeIntoHtml(html){
  if(typeof html!=='string'||!html)return html;
  var out=rewriteStaticTags(html);
  if(out.indexOf('function __pfBoot(')!==-1)return out;
  if(/<head[^>]*>/i.test(out)){
    return out.replace(/<head[^>]*>/i,function(m){return m+SELF_SRC;});
  }
  if(/<html[^>]*>/i.test(out)){
    return out.replace(/<html[^>]*>/i,function(m){return m+'<head>'+SELF_SRC+'</head>';});
  }
  if(/<!doctype[^>]*>/i.test(out)){
    return out.replace(/<!doctype[^>]*>/i,function(m){return m+SELF_SRC;});
  }
  return SELF_SRC+out;
}
function notifyParent(delta){
  try{
    var topTarget=window.parent;
    while(topTarget&&topTarget!==window.top){
      try{topTarget.postMessage({__pfChildEvent:true,delta:delta},ORIGIN);}catch(_){}
      topTarget=topTarget.parent;
    }
    try{window.top.postMessage({__pfChildEvent:true,delta:delta},ORIGIN);}catch(_){}
  }catch(_){}
}
function disablePropOn(proto,prop){
  try{
    var d=Object.getOwnPropertyDescriptor(proto,prop);
    if(d&&d.configurable){
      Object.defineProperty(proto,prop,{configurable:true,get:function(){return '';},set:function(){}});
    }
  }catch(_){}
}
function patchProp(proto,prop){
  try{
    var d=Object.getOwnPropertyDescriptor(proto,prop);
    if(d&&d.set&&d.configurable&&!d.set.__pfWrapped){
      var setter=function(v){d.set.call(this,typeof v==='string'?mapUrl(v):v);};
      setter.__pfWrapped=true;
      Object.defineProperty(proto,prop,{
        configurable:true,
        get:function(){return d.get.call(this);},
        set:setter
      });
    }
  }catch(_){}
}
function patchWindowNetworkAndDom(win){
  if(!win)return;
  try{
    if(typeof win.fetch==='function'&&!win.fetch.__pfWrapped){
      var origFetch=win.fetch;
      var wrappedFetch=function(input,init){
        try{
          if(typeof input==='string'){
            input=mapUrl(input);
          }else if(input instanceof win.URL||input instanceof URL){
            input=mapUrl(input.toString());
          }else if(input&&typeof input==='object'&&typeof input.url==='string'){
            var mapped=mapUrl(input.url);
            if(mapped!==input.url){
              input=new win.Request(mapped,input);
            }
          }
          if(init&&typeof init==='object'&&init.integrity){
            init=Object.assign({},init);
            delete init.integrity;
          }
        }catch(_){}
        return origFetch.call(this,input,init);
      };
      wrappedFetch.__pfWrapped=true;
      win.fetch=wrappedFetch;
    }
  }catch(_){}
  try{
    if(win.XMLHttpRequest&&win.XMLHttpRequest.prototype&&!win.XMLHttpRequest.prototype.open.__pfWrapped){
      var origXhrOpen=win.XMLHttpRequest.prototype.open;
      var wrappedXhrOpen=function(method,url){
        var args=Array.prototype.slice.call(arguments);
        if(typeof url==='string')args[1]=mapUrl(url);
        else if(url instanceof win.URL||url instanceof URL)args[1]=mapUrl(url.toString());
        return origXhrOpen.apply(this,args);
      };
      wrappedXhrOpen.__pfWrapped=true;
      win.XMLHttpRequest.prototype.open=wrappedXhrOpen;
    }
  }catch(_){}
  try{
    if(win.HTMLIFrameElement)patchProp(win.HTMLIFrameElement.prototype,'src');
    if(win.HTMLScriptElement){
      patchProp(win.HTMLScriptElement.prototype,'src');
      disablePropOn(win.HTMLScriptElement.prototype,'integrity');
    }
    if(win.HTMLLinkElement){
      patchProp(win.HTMLLinkElement.prototype,'href');
      disablePropOn(win.HTMLLinkElement.prototype,'integrity');
    }
    if(win.HTMLImageElement)patchProp(win.HTMLImageElement.prototype,'src');
    if(win.Element&&win.Element.prototype&&!win.Element.prototype.setAttribute.__pfWrapped){
      var origSetAttr=win.Element.prototype.setAttribute;
      var wrappedSetAttr=function(name,val){
        if(this&&typeof name==='string'){
          var ln=name.toLowerCase();
          if(ln==='integrity'||ln==='crossorigin'||ln==='nonce')return;
          if(typeof val==='string'){
            var tn=this.tagName;
            if((ln==='src'&&(tn==='IFRAME'||tn==='SCRIPT'||tn==='IMG'||tn==='SOURCE'||tn==='EMBED'))||(ln==='href'&&tn==='LINK')){
              val=mapUrl(val);
            }
          }
        }
        return origSetAttr.call(this,name,val);
      };
      wrappedSetAttr.__pfWrapped=true;
      win.Element.prototype.setAttribute=wrappedSetAttr;
    }
  }catch(_){}
}
function patchDocWrite(doc){
  if(!doc)return;
  try{
    if(!doc.write.__pfWrapped){
      var origWrite=doc.write.bind(doc);
      var wrappedWrite=function(){
        var joined=Array.prototype.slice.call(arguments).join('');
        return origWrite(injectBridgeIntoHtml(joined));
      };
      wrappedWrite.__pfWrapped=true;
      doc.write=wrappedWrite;
    }
    if(!doc.writeln.__pfWrapped){
      var origWriteln=doc.writeln.bind(doc);
      var wrappedWriteln=function(){
        var joined=Array.prototype.slice.call(arguments).join('');
        return origWriteln(injectBridgeIntoHtml(joined));
      };
      wrappedWriteln.__pfWrapped=true;
      doc.writeln=wrappedWriteln;
    }
    if(typeof doc.open==='function'&&!doc.open.__pfWrapped){
      var origOpenDoc=doc.open.bind(doc);
      var wrappedOpenDoc=function(){
        var res=origOpenDoc.apply(this,arguments);
        patchDocWrite(doc);
        return res;
      };
      wrappedOpenDoc.__pfWrapped=true;
      doc.open=wrappedOpenDoc;
    }
  }catch(_){}
}
patchWindowNetworkAndDom(window);
patchDocWrite(document);
var overlayStack=window.__pfOverlayStack||(window.__pfOverlayStack=[]);
function popOverlay(){
  var frame=overlayStack.pop();
  if(frame&&frame.parentNode){
    frame.parentNode.removeChild(frame);
    notifyParent(-1);
    return true;
  }
  return false;
}
if(!window.__pfMsgBound){
  window.__pfMsgBound=true;
  window.addEventListener('message',function(ev){
    if(ev&&ev.data&&ev.data.__pfPopChild){
      if(overlayStack.length>0){
        var topFrame=overlayStack[overlayStack.length-1];
        if(topFrame&&topFrame.contentWindow){
          try{
            if(topFrame.contentWindow.__pfHasChild&&topFrame.contentWindow.__pfHasChild()){
              topFrame.contentWindow.postMessage({__pfPopChild:true},ORIGIN);
              return;
            }
          }catch(_){}
        }
        popOverlay();
      }
    }
  });
}
window.__pfHasChild=function(){return overlayStack.length>0;};
window.open=function(url){
  var target=typeof url==='string'?url.trim():'';
  var isBlank=!target||target.toLowerCase()==='about:blank';
  var f=document.createElement('iframe');
  f.setAttribute('allow','fullscreen; autoplay; clipboard-read; clipboard-write; gamepad; pointer-lock');
  f.setAttribute('allowfullscreen','true');
  f.style.cssText='position:fixed;inset:0;width:100vw;height:100vh;border:0;margin:0;padding:0;z-index:'+(2147483600+overlayStack.length)+';background:#000;';
  if(!isBlank){
    f.src=mapUrl(target);
  }else{
    f.src='about:blank';
  }
  (document.body||document.documentElement).appendChild(f);
  overlayStack.push(f);
  notifyParent(1);
  if(isBlank&&f.contentWindow){
    try{
      patchWindowNetworkAndDom(f.contentWindow);
      patchDocWrite(f.contentWindow.document);
      f.contentWindow.close=function(){
        var idx=overlayStack.indexOf(f);
        if(idx!==-1){overlayStack.splice(idx,1);notifyParent(-1);}
        if(f.parentNode)f.parentNode.removeChild(f);
      };
    }catch(_){}
  }
  return f.contentWindow||window;
};
})();`;
}

function rewriteStaticEmbedUrls(html: string): string {
  return html.replace(
    /<(iframe|script|img|audio|video|source|embed|link)\b([^>]*?)>/gi,
    (_full, tag: string, attrs: string) => {
      const cleaned = attrs.replace(
        /\s+(?:integrity|crossorigin|nonce)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/gi,
        '',
      );
      const attrName = tag.toLowerCase() === 'link' ? 'href' : 'src';
      const re = new RegExp(`(\\b${attrName}\\s*=\\s*)(["'])(https?:\\/\\/[^"']+)\\2`, 'i');
      const nextAttrs = cleaned.replace(re, (_m, prefix: string, quote: string, url: string) => {
        return `${prefix}${quote}${buildProxyFrameUrl(url)}${quote}`;
      });
      return `<${tag}${nextAttrs}>`;
    },
  );
}

function buildEmbedDocumentHtml(rawSnippet: string): string {
  const bridge = `<script>${buildFrameBridgeScript()}</script>`;
  const trimmed = rewriteStaticEmbedUrls(rawSnippet.trim());
  if (/<head[^>]*>/i.test(trimmed)) {
    return trimmed.replace(/<head[^>]*>/i, (m) => `${m}${bridge}`);
  }
  if (/<html[^>]*>/i.test(trimmed)) {
    return trimmed.replace(/<html[^>]*>/i, (m) => `${m}<head>${bridge}</head>`);
  }
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>html,body{margin:0;padding:0;width:100%;height:100%;background:#000;color:#e5e7eb;font-family:system-ui,sans-serif;overflow:hidden;}</style>
${bridge}
</head>
<body>
${trimmed}
</body>
</html>`;
}

function normalizeUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function ProxyIframesView({ onOpenInBrowser }: ProxyIframesViewProps) {
  const [entries, setEntries] = useState<ProxyIframeEntry[]>(() => loadSavedEntries());
  const [activeId, setActiveId] = useState<string>(() => {
    const initial = loadSavedEntries();
    return initial[0]?.id || 'builtin-vus-ml';
  });
  const [search, setSearch] = useState('');
  const [reloadNonce, setReloadNonce] = useState(0);
  const [childDepth, setChildDepth] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);

  // Add Proxy Modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftDesc, setDraftDesc] = useState('');
  const [draftKind, setDraftKind] = useState<ProxyIframeKind>('url');
  const [draftSource, setDraftSource] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const activeEntry = useMemo(
    () => entries.find((e) => e.id === activeId) || entries[0],
    [entries, activeId],
  );

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? entries.filter(
          (e) =>
            e.name.toLowerCase().includes(q) ||
            e.description.toLowerCase().includes(q),
        )
      : entries;
    return [...list].sort((a, b) => {
      if (a.builtIn !== b.builtIn) return a.builtIn ? -1 : 1;
      if (Boolean(a.favorite) !== Boolean(b.favorite)) return a.favorite ? -1 : 1;
      return b.createdAt - a.createdAt;
    });
  }, [entries, search]);

  // Listen for child about:blank overlay open/close events from inside the iframe
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data && ev.data.__pfChildEvent) {
        const delta = Number(ev.data.delta) || 0;
        setChildDepth((prev) => Math.max(0, prev + delta));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Sync browser fullscreen state
  useEffect(() => {
    const onFsChange = () => {
      setFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Mount / reload active proxy inside the iframe cleanly
  const loadEntryIntoFrame = useCallback((entry: ProxyIframeEntry | undefined) => {
    const iframe = iframeRef.current;
    if (!iframe || !entry) return;
    setChildDepth(0);

    if (entry.kind === 'url') {
      const target = normalizeUrlInput(entry.source);
      const proxiedTarget = buildProxyFrameUrl(target);
      const wrappedHtml = buildEmbedDocumentHtml(
        `<iframe src="${proxiedTarget.replace(/"/g, '&quot;')}" style="position:fixed;inset:0;width:100%;height:100%;border:0;display:block;background:#000;" allow="fullscreen; autoplay; clipboard-read; clipboard-write; gamepad; pointer-lock" allowfullscreen></iframe>`,
      );
      try {
        iframe.src = 'about:blank';
        const doc = iframe.contentDocument || iframe.contentWindow?.document;
        if (doc) {
          doc.open();
          doc.write(wrappedHtml);
          doc.close();
          return;
        }
      } catch {
        // Fallback to direct frame URL
      }
      iframe.src = buildProxyFrameUrl(target);
      return;
    }

    // Embed / HTML / <script> snippet (such as VUS MultiLauncher or any about:blank loader)
    const html = buildEmbedDocumentHtml(entry.source);
    try {
      iframe.src = 'about:blank';
      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (doc) {
        doc.open();
        doc.write(html);
        doc.close();
        return;
      }
    } catch {
      // Fallback to srcdoc
    }
    iframe.srcdoc = html;
  }, []);

  useEffect(() => {
    // Allow iframe ref to reset cleanly before writing
    const tid = window.setTimeout(() => {
      loadEntryIntoFrame(activeEntry);
    }, 15);
    return () => window.clearTimeout(tid);
  }, [activeEntry, reloadNonce, loadEntryIntoFrame]);

  const handlePopAboutBlank = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage({ __pfPopChild: true }, window.location.origin);
    } catch {
      setReloadNonce((n) => n + 1);
    }
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    const el = stageRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  }, []);

  const handleAddProxy = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const name = draftName.trim().slice(0, 48);
      const source = draftSource.trim();
      if (!name) {
        setFormError('Give this proxy a name.');
        return;
      }
      if (!source) {
        setFormError(
          draftKind === 'url'
            ? 'Enter a website URL (for example: https://example.com).'
            : 'Paste your HTML or <script> embed snippet.',
        );
        return;
      }
      if (draftKind === 'url') {
        const normalized = normalizeUrlInput(source);
        try {
          const parsed = new URL(normalized);
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            setFormError('Only http:// and https:// links are supported.');
            return;
          }
        } catch {
          setFormError('Enter a valid website URL.');
          return;
        }
      }

      const nextItem: ProxyIframeEntry = {
        id: `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name,
        description:
          draftDesc.trim().slice(0, 120) ||
          (draftKind === 'embed'
            ? 'Custom HTML / about:blank embed'
            : 'Embedded web proxy iframe'),
        kind: draftKind,
        source: draftKind === 'url' ? normalizeUrlInput(source) : source,
        favorite: false,
        createdAt: Date.now(),
      };

      setEntries((prev) => {
        const next = [...prev, nextItem];
        saveEntries(next);
        return next;
      });
      setActiveId(nextItem.id);
      setDraftName('');
      setDraftDesc('');
      setDraftSource('');
      setFormError(null);
      setShowAddModal(false);
    },
    [draftName, draftDesc, draftKind, draftSource],
  );

  const handleToggleFavorite = useCallback((id: string) => {
    setEntries((prev) => {
      const next = prev.map((item) =>
        item.id === id ? { ...item, favorite: !item.favorite } : item,
      );
      saveEntries(next);
      return next;
    });
  }, []);

  const handleDeleteEntry = useCallback(
    (id: string) => {
      setEntries((prev) => {
        const next = prev.filter((item) => item.id !== id || item.builtIn);
        saveEntries(next);
        if (activeId === id) {
          setActiveId(next[0]?.id || 'builtin-vus-ml');
        }
        return next;
      });
    },
    [activeId],
  );

  const handleAutoDetectKind = useCallback((val: string) => {
    setDraftSource(val);
    const trimmed = val.trim();
    if (trimmed.startsWith('<') || trimmed.includes('<script') || trimmed.includes('<iframe')) {
      setDraftKind('embed');
    } else if (/^https?:\/\//i.test(trimmed)) {
      setDraftKind('url');
    }
  }, []);

  return (
    <div className="h-full flex flex-col bg-[#F6F7F9] dark:bg-[#07090D] overflow-hidden">
      {/* Top Header Strip */}
      <header className="shrink-0 px-4 sm:px-6 py-3.5 border-b border-zinc-200/80 dark:border-white/[0.07] bg-white dark:bg-[#0B0E14] flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
            <span>Workspace</span>
            <span aria-hidden="true">/</span>
            <span className="font-mono tabular-nums">{entries.length} proxies</span>
            <span aria-hidden="true">·</span>
            <span>All about:blank launches load inline</span>
          </div>
          <h1 className="text-lg font-bold tracking-tight text-zinc-950 dark:text-white">
            Proxy Iframes
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setShowAddModal(true);
            }}
            className="h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>Add Proxy</span>
          </button>
        </div>
      </header>

      {/* Main Split Workspace: Proxy Selector Rail + Full-Bleed Embedded Iframe Stage */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left Proxy Directory Rail */}
        <aside className="shrink-0 lg:w-64 xl:w-72 border-b lg:border-b-0 lg:border-r border-zinc-200/80 dark:border-white/[0.07] bg-white dark:bg-[#0B0E14] flex flex-col max-h-48 lg:max-h-none">
          <div className="p-3 border-b border-zinc-200/70 dark:border-white/[0.06]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search proxies…"
                aria-label="Search proxy iframes"
                className="w-full h-8 pl-8 pr-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {filteredEntries.map((item, idx) => {
              const isActive = activeEntry?.id === item.id;
              return (
                <div
                  key={item.id}
                  onClick={() => setActiveId(item.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveId(item.id);
                    }
                  }}
                  className={`group flex items-start justify-between gap-2 px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                    isActive
                      ? 'border-blue-500/50 bg-blue-500/[0.07] dark:bg-blue-500/[0.14]'
                      : 'border-transparent hover:bg-zinc-100/80 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {item.kind === 'embed' ? (
                        <Code2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <Globe className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                      )}
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {item.name}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-1">
                      {idx === 0 && item.builtIn
                        ? 'Default Embed · about:blank inline'
                        : item.description}
                    </p>
                  </div>

                  <div
                    className="flex items-center gap-0.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleFavorite(item.id)}
                      aria-label={item.favorite ? 'Unpin proxy' : 'Pin proxy'}
                      className={`p-1 rounded hover:bg-zinc-200/70 dark:hover:bg-white/[0.08] cursor-pointer ${
                        item.favorite
                          ? 'text-amber-500'
                          : 'text-zinc-400 opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      <Star className={`h-3 w-3 ${item.favorite ? 'fill-current' : ''}`} />
                    </button>
                    {!item.builtIn && (
                      <button
                        type="button"
                        onClick={() => handleDeleteEntry(item.id)}
                        aria-label={`Remove ${item.name}`}
                        className="p-1 rounded text-zinc-400 hover:text-rose-500 hover:bg-zinc-200/70 dark:hover:bg-white/[0.08] opacity-0 group-hover:opacity-100 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            <div className="pt-2.5 mt-2 border-t border-zinc-200/70 dark:border-white/[0.06] px-2.5 pb-1">
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                More proxies coming soon…
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-400 dark:text-zinc-500">
                Or click Add Proxy above to load your own link or embed.
              </p>
            </div>
          </div>
        </aside>

        {/* Embedded Iframe Stage */}
        <div
          ref={stageRef}
          className="flex-1 min-w-0 min-h-0 flex flex-col bg-black"
        >
          {/* Stage Control Bar */}
          <div className="shrink-0 h-11 px-3 sm:px-4 border-b border-zinc-200/80 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {childDepth > 0 && (
                <button
                  type="button"
                  onClick={handlePopAboutBlank}
                  className="h-7 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.12] bg-zinc-50 dark:bg-white/[0.04] hover:border-blue-500/40 text-xs font-semibold text-zinc-800 dark:text-zinc-100 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                  <span>Back to Launcher</span>
                </button>
              )}
              <Layers className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                {activeEntry?.name || 'Proxy Embed'}
              </span>
              {childDepth > 0 && (
                <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0">
                  · about:blank active
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                title="Reload embedded frame"
                className="h-7 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:border-blue-500/40 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className="h-3 w-3 shrink-0" />
                <span>Reload</span>
              </button>
              {activeEntry?.kind === 'url' && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenInBrowser(
                      normalizeUrlInput(activeEntry.source),
                      activeEntry.name,
                    )
                  }
                  title="Open in Browser tab"
                  className="h-7 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:border-blue-500/40 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <ExternalLink className="h-3 w-3 shrink-0" />
                  <span className="hidden sm:inline">Open Tab</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleToggleFullscreen()}
                title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                className="h-7 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:border-blue-500/40 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                {fullscreen ? (
                  <Minimize2 className="h-3 w-3 shrink-0" />
                ) : (
                  <Maximize2 className="h-3 w-3 shrink-0" />
                )}
                <span className="hidden sm:inline">
                  {fullscreen ? 'Exit' : 'Fullscreen'}
                </span>
              </button>
            </div>
          </div>

          {/* Live Embed Viewport */}
          <div className="relative flex-1 min-h-0 w-full bg-black">
            <iframe
              key={`${activeEntry?.id || 'frame'}-${reloadNonce}`}
              ref={iframeRef}
              title={activeEntry?.name || 'Embedded Proxy Frame'}
              allow="fullscreen; autoplay; clipboard-read; clipboard-write; gamepad; pointer-lock"
              allowFullScreen
              className="w-full h-full border-0 block bg-black"
            />
          </div>
        </div>
      </div>

      {/* Add Proxy Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowAddModal(false)}
        >
          <div
            className="w-full max-w-lg rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#0D1017] p-5 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-zinc-950 dark:text-white">
                  Add Proxy to Iframes
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Add any proxy URL or HTML/script embed. All about:blank launches load inside the frame.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddProxy} className="space-y-3.5">
              <div className="inline-flex items-center gap-1 p-1 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#07090D]">
                <button
                  type="button"
                  onClick={() => setDraftKind('url')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    draftKind === 'url'
                      ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  Proxy URL
                </button>
                <button
                  type="button"
                  onClick={() => setDraftKind('embed')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    draftKind === 'embed'
                      ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  HTML / Script Embed
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Proxy Name
                  </label>
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="e.g. Interstellar Mirror"
                    className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Short Note (optional)
                  </label>
                  <input
                    type="text"
                    value={draftDesc}
                    onChange={(e) => setDraftDesc(e.target.value)}
                    placeholder="Fast mirror or launcher"
                    className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  {draftKind === 'url' ? 'Website / Proxy URL' : 'Embed HTML or <script> Code'}
                </label>
                {draftKind === 'url' ? (
                  <input
                    type="text"
                    value={draftSource}
                    onChange={(e) => handleAutoDetectKind(e.target.value)}
                    placeholder="https://example-proxy.org"
                    spellCheck={false}
                    className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
                  />
                ) : (
                  <textarea
                    rows={5}
                    value={draftSource}
                    onChange={(e) => handleAutoDetectKind(e.target.value)}
                    placeholder={'<script>\nfetch("https://...")\n.then(r=>r.text())\n.then(h=>{document.write(h);document.close()})\n</script>'}
                    spellCheck={false}
                    className="w-full p-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500 resize-y"
                  />
                )}
              </div>

              {formError && (
                <div className="text-xs text-rose-600 dark:text-rose-400">
                  {formError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Save & Embed
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
