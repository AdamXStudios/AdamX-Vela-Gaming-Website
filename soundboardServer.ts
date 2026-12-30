import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Express, Request, Response } from 'express';

export type SoundCategory =
  | 'memes'
  | 'gaming'
  | 'sfx'
  | 'anime'
  | 'voices'
  | 'music'
  | 'other';

export interface SoundboardItem {
  id: string;
  name: string;
  mp3: string;
  color: string;
  category: SoundCategory;
  searchKey: string;
}

interface RawSoundEntry {
  name?: unknown;
  color?: unknown;
  mp3?: unknown;
}

interface CachedCatalog {
  items: SoundboardItem[];
  mp3Set: Set<string>;
  categoryCounts: Record<SoundCategory, number>;
  jsonPayload: string;
  etag: string;
  fetchedAt: number;
  source: string;
}

interface CachedAudioClip {
  buffer: Buffer;
  contentType: string;
  etag: string;
  size: number;
  lastUsed: number;
}

const CATALOG_MIRRORS = [
  'https://cdn.jsdelivr.net/gh/genizymath/soundboard@main/sounds.js',
  'https://raw.githubusercontent.com/genizymath/soundboard/main/sounds.js',
  'https://cdn.statically.io/gh/genizymath/soundboard/main/sounds.js',
];

const AUDIO_MIRRORS = [
  'https://cdn.jsdelivr.net/gh/genizymath/soundboard@main',
  'https://www.myinstants.com',
  'https://raw.githubusercontent.com/genizymath/soundboard/main',
];

const CATALOG_TTL_MS = 30 * 60 * 1000; // 30 minutes
const DISK_CACHE_PATH = path.join(os.tmpdir(), 'adamx-soundboard-catalog-v1.json');

// 64 MB in-memory LRU cache for MP3 audio clips so repeated plays hit RAM in <2ms
const MAX_AUDIO_CACHE_BYTES = 64 * 1024 * 1024;
const MAX_AUDIO_CACHE_ITEMS = 600;
const MAX_SINGLE_CLIP_BYTES = 8 * 1024 * 1024;

let catalogCache: CachedCatalog | null = null;
let catalogInFlight: Promise<CachedCatalog> | null = null;

const audioCache = new Map<string, CachedAudioClip>();
let audioCacheBytes = 0;
const audioInFlight = new Map<string, Promise<CachedAudioClip>>();

const COLOR_HEX_RE = /^#[0-9a-fA-F]{3,6}$/;
const COLOR_RGB_RE = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/;

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function normalizeColor(raw: unknown): string {
  if (typeof raw !== 'string') return '#10b981';
  const trimmed = raw.trim();
  if (COLOR_HEX_RE.test(trimmed)) return trimmed.toLowerCase();
  const rgbMatch = trimmed.match(COLOR_RGB_RE);
  if (rgbMatch) {
    const r = clampByte(Number(rgbMatch[1]));
    const g = clampByte(Number(rgbMatch[2]));
    const b = clampByte(Number(rgbMatch[3]));
    return (
      '#' +
      [r, g, b]
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('')
    );
  }
  return '#10b981';
}

const CATEGORY_RULES: Array<{ category: SoundCategory; regex: RegExp }> = [
  {
    category: 'gaming',
    regex:
      /\b(minecraft|roblox|fortnite|gta|wasted|fnaf|freddy|jumpscare|mario|luigi|sonic|zelda|pokemon|pikachu|valorant|csgo|cod|hitmarker|headshot|clash\s*royale|heheheha|brawl|geometry\s*dash|fire\s*in\s*the\s*hole|undertale|sans|megalovania|portal|tf2|half\s*life|gmod|halo|doom|lethal\s*company|ultrakill|dark\s*souls|elden\s*ring|subway\s*surfers|angry\s*birds|pvz|terraria|kirby|pacman|tetris|xbox|playstation|ps2|wii|mii|nintendo|discord|among\s*us|amogus|impostor|villager|creeper|ender|oof|xp\s*orb|level\s*up|game\s*over|mission\s*passed|finish\s*him|fatality|mk|mortal\s*kombat|street\s*fighter|hadouken|ko|valorant|league|overwatch|apex|pubg|bf1|bf|cod|mw2|tactical\s*nuke|ac130|en\s*passant|chess)\b/i,
  },
  {
    category: 'anime',
    regex:
      /\b(anime|naruto|sasuke|goku|vegeta|dragon\s*ball|ultra\s*instinct|jojo|dio|za\s*warudo|ora\s*ora|muda|one\s*piece|luffy|zoro|demon\s*slayer|jujutsu|gojo|domain\s*expansion|sukuna|nani|omae|yamete|uwu|ara\s*ara|senpai|bakamitai|attack\s*on\s*titan|bleach|bankai|sharingan|rasengan|kamehameha|saiyan|kawaii|baka|chainsaw|berserk|death\s*note|persona|genshin|hatsune|miku|totoro|ghibli|pokemon|pikachu|shonen|waifu|onii\s*chan|yare\s*yare|to\s*be\s*continued|roundabout)\b/i,
  },
  {
    category: 'music',
    regex:
      /\b(song|music|beat|remix|theme|intro|outro|guitar|piano|violin|flute|sax|saxophone|trumpet|jazz|hip\s*hop|rap|trap|phonk|rock|metal|techno|dubstep|edm|drop|bass\s*boosted|slowed|symphony|opera|choir|anthem|rick\s*roll|never\s*gonna|elevator|jeopardy|kahoot|coconut\s*mall|crab\s*rave|careless\s*whisper|funky\s*town|free\s*bird|bad\s*to\s*the\s*bone|smooth\s*criminal|sigma\s*boy|thick\s*of\s*it|fein|carnival|astronomia|coffin\s*dance|sad\s*violin|mii\s*channel|wii\s*sports|halo\s*theme|imperial\s*march|star\s*wars\s*theme|mission\s*impossible|pink\s*panther|benny\s*hill|curb\s*your|seinfeld|subway\s*theme|chug\s*jug|gangnam|despacito|all\s*star|macarena|darude|sandstorm|nyan|trololo|epic\s*sax)\b/i,
  },
  {
    category: 'sfx',
    regex:
      /\b(alarm|siren|buzzer|bell|ding|dong|explosion|boom|gunshot|shot|laser|punch|slap|smack|crash|glass|shatter|horn|airhorn|honk|clap|applause|cricket|drum|rimshot|ba\s*dum|swoosh|whoosh|pop|click|beep|boing|spring|whistle|cartoon|slip|snore|cough|sneeze|burp|fart|thunder|rain|wind|splash|glitch|static|error|windows|shutdown|startup|iphone|ringtone|notification|shutter|countdown|timer|clock|tick|wrong|correct|trombone|wah|dramatic|suspense|dun\s*dun|record\s*scratch|vinyl|rewind|censor|bleep|air\s*raid|nuclear|nuke|flashbang|grenade|metal\s*pipe|taco\s*bell|vine\s*boom|bonk|knock|door|car|engine|brake|screech|police|ambulance|fire\s*truck|smoke\s*detector|chirp|beeping|airplane|terrain|pull\s*up|ea\s*sports|thx|netflix|tudum|ps1|gamecube)\b/i,
  },
  {
    category: 'voices',
    regex:
      /\b(voice|speech|hello|goodbye|excuse\s*me|listen|spongebob|patrick|squidward|mr\s*krabs|peter\s*griffin|stewie|family\s*guy|homer|simpson|shrek|donkey|batman|joker|darth\s*vader|yoda|gordon\s*ramsay|mrbeast|ishowspeed|speed|caseoh|kai\s*cenat|jynxzi|penguinz0|markiplier|pewdiepie|jacksepticeye|ksi|drake|kendrick|kanye|trump|biden|obama|snoop|morgan\s*freeman|narrator|announcer|british|russian|french|spanish|indian|italian|mom|dad|teacher|grandma|baby|scream|laugh|cry|crying|whisper|cough|emotional\s*damage|fbi\s*open\s*up|surprise\s*mother|toasty|leeroy|jenkins|john\s*cena|randy\s*orton|rko|walter\s*white|saul|jesse|gus|mike|homelander|omni\s*man|invincible|deadpool|wolverine|iron\s*man|thanos|spiderman)\b/i,
  },
  {
    category: 'memes',
    regex:
      /\b(meme|bruh|skibidi|ohio|sigma|rizz|gyatt|sus|troll|doge|stonks|yeet|goofy|ahh|quandale|bing\s*chilling|sheesh|huh|ayo|fanum|aura|brainrot|hawk|fahh|mog|chad|gigachad|mlg|illuminati|wide\s*putin|cat|meow|chipi|pedro|maxwell|oiia|dog|what\s*the\s*dog|cap|no\s*cap|ratio|cooked|let\s*him\s*cook|bro|lil\s*bro|npc|pov|grimace|smurf\s*cat|josh\s*hutcherson|metal\s*pipe|vine|bozo|packwatch|skill\s*issue|l\s*bozo|w\s*rizz|erm|actually|nerd|skull|moyai|moai|sus|sussy|baka|deez|ligma|amogus|poggers|pog|kekw|omegalul|pepe|wojak|soyjak|chud|stinky|monkey|gorilla|capybara|frog|duck|quack|goat|screaming|yippee|tbh|autism|creature|yippie|womp|womp\s*womp|cringe|based|ok\s*boomer|uno\s*reverse|get\s*out|hell\s*nah|aw\s*hell|nah|what\s*the\s*hell|wat|nuh\s*uh|yuh\s*uh|english\s*or\s*spanish|chill\s*guy|low\s*taper|ninja|fein|mango|still\s*water|those\s*who\s*know|67|six\s*seven)\b/i,
  },
];

function classifySound(name: string, mp3: string): SoundCategory {
  const haystack = `${name} ${mp3.replace(/^\/media\/sounds\//i, '').replace(/\.mp3$/i, '').replace(/[-_]+/g, ' ')}`;
  for (const rule of CATEGORY_RULES) {
    if (rule.regex.test(haystack)) {
      return rule.category;
    }
  }
  return 'other';
}

function makeStableId(mp3: string): string {
  return crypto.createHash('sha1').update(mp3).digest('hex').slice(0, 10);
}

/**
 * Strictly validates a soundboard audio path to prevent SSRF or directory traversal.
 * Only allows paths like `/media/sounds/some-clip.mp3` with zero traversal, protocol, or query tricks.
 */
export function validateSoundAudioPath(rawInput: unknown): string | null {
  if (typeof rawInput !== 'string') return null;
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length < 18 || trimmed.length > 320) return null;

  // Reject any URL schemes, backslashes, control chars, query/hash, or traversal BEFORE decoding
  if (
    trimmed.includes('://') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    trimmed.includes('?') ||
    trimmed.includes('#') ||
    /[\x00-\x1f\x7f]/.test(trimmed)
  ) {
    return null;
  }

  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    return null;
  }

  // Re-check AFTER decoding to prevent double-encoded traversal (%2e%2e, %2f, %5c)
  if (
    decoded.includes('://') ||
    decoded.includes('\\') ||
    decoded.includes('..') ||
    decoded.includes('//') ||
    decoded.includes('?') ||
    decoded.includes('#') ||
    /[\x00-\x1f\x7f]/.test(decoded)
  ) {
    return null;
  }

  if (!decoded.startsWith('/media/sounds/') || !decoded.toLowerCase().endsWith('.mp3')) {
    return null;
  }

  const relative = decoded.slice('/media/sounds/'.length);
  if (!relative || relative.includes('/')) {
    // Allow nested subdirs only if every segment is safe and non-empty
    const segments = relative.split('/');
    if (segments.length > 3) return null;
    for (const seg of segments) {
      if (!seg || seg === '.' || seg === '..') return null;
    }
  }

  return decoded;
}

function encodeAudioPathForUpstream(safePath: string): string {
  // Encode each path segment safely while keeping leading /media/sounds/ intact
  return safePath
    .split('/')
    .map((seg, idx) => (idx === 0 ? '' : encodeURIComponent(seg)))
    .join('/');
}

function parseSoundsJsSafely(rawJs: string): RawSoundEntry[] {
  // Find `export const sounds =` (or `sounds =`) to skip any header block comments containing `[...]`
  const exportMatch = rawJs.match(/export\s+const\s+sounds\s*=/);
  const searchFrom = exportMatch && typeof exportMatch.index === 'number'
    ? exportMatch.index + exportMatch[0].length
    : 0;

  const arrStart = rawJs.indexOf('[', searchFrom);
  const arrEnd = rawJs.lastIndexOf(']');
  if (arrStart === -1 || arrEnd <= arrStart) {
    throw new Error('Could not locate sounds array in upstream source');
  }

  const slice = rawJs
    .slice(arrStart, arrEnd + 1)
    // Remove trailing commas before closing brackets/braces if upstream ever introduces them
    .replace(/,\s*([}\]])/g, '$1');

  const parsed = JSON.parse(slice);
  if (!Array.isArray(parsed)) {
    throw new Error('Parsed sounds payload is not an array');
  }
  return parsed as RawSoundEntry[];
}

function buildCatalogObject(rawEntries: RawSoundEntry[], source: string): CachedCatalog {
  const seenMp3 = new Set<string>();
  const items: SoundboardItem[] = [];
  const categoryCounts: Record<SoundCategory, number> = {
    memes: 0,
    gaming: 0,
    sfx: 0,
    anime: 0,
    voices: 0,
    music: 0,
    other: 0,
  };

  for (const entry of rawEntries) {
    if (!entry || typeof entry !== 'object') continue;
    const rawName = typeof entry.name === 'string' ? entry.name.trim() : '';
    const safeMp3 = validateSoundAudioPath(entry.mp3);
    if (!rawName || !safeMp3) continue;
    if (seenMp3.has(safeMp3)) continue;
    seenMp3.add(safeMp3);

    const category = classifySound(rawName, safeMp3);
    categoryCounts[category] += 1;

    const cleanName = rawName.replace(/\s+/g, ' ').slice(0, 120);
    items.push({
      id: makeStableId(safeMp3),
      name: cleanName,
      mp3: safeMp3,
      color: normalizeColor(entry.color),
      category,
      searchKey: `${cleanName.toLowerCase()} ${safeMp3
        .slice('/media/sounds/'.length, -4)
        .replace(/[-_]+/g, ' ')
        .toLowerCase()}`,
    });
  }

  // Build compact wire payload (omit searchKey to save bandwidth; client computes lowercase instantly)
  const wireItems = items.map(({ id, name, mp3, color, category }) => ({
    id,
    name,
    mp3,
    color,
    category,
  }));

  const jsonPayload = JSON.stringify({
    total: wireItems.length,
    categories: categoryCounts,
    sounds: wireItems,
    updatedAt: Date.now(),
  });

  const etag = `"sb-${crypto.createHash('sha1').update(jsonPayload).digest('hex').slice(0, 16)}"`;

  return {
    items,
    mp3Set: seenMp3,
    categoryCounts,
    jsonPayload,
    etag,
    fetchedAt: Date.now(),
    source,
  };
}

function tryLoadDiskCatalogFallback(): CachedCatalog | null {
  try {
    if (!fs.existsSync(DISK_CACHE_PATH)) return null;
    const raw = fs.readFileSync(DISK_CACHE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as RawSoundEntry[];
    if (!Array.isArray(parsed) || parsed.length < 50) return null;
    return buildCatalogObject(parsed, 'disk-cache');
  } catch {
    return null;
  }
}

function saveDiskCatalogFallback(items: SoundboardItem[]): void {
  try {
    const compact = items.map(({ name, color, mp3 }) => ({ name, color, mp3 }));
    fs.writeFileSync(DISK_CACHE_PATH, JSON.stringify(compact), 'utf8');
  } catch {
    // Non-fatal
  }
}

async function fetchCatalogFromMirrors(): Promise<CachedCatalog> {
  const errors: string[] = [];

  for (const url of CATALOG_MIRRORS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const resp = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Accept: 'text/javascript, application/javascript, text/plain, */*',
        },
      });
      clearTimeout(timer);
      if (!resp.ok) {
        errors.push(`${url} -> HTTP ${resp.status}`);
        continue;
      }
      const text = await resp.text();
      if (text.length < 1000) {
        errors.push(`${url} -> body too small (${text.length}b)`);
        continue;
      }
      const rawEntries = parseSoundsJsSafely(text);
      const built = buildCatalogObject(rawEntries, url);
      if (built.items.length < 50) {
        errors.push(`${url} -> too few valid sounds (${built.items.length})`);
        continue;
      }
      saveDiskCatalogFallback(built.items);
      return built;
    } catch (err) {
      clearTimeout(timer);
      errors.push(`${url} -> ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Fallback to disk cache if upstream mirrors are momentarily unreachable
  const diskFallback = tryLoadDiskCatalogFallback();
  if (diskFallback) {
    return diskFallback;
  }

  throw new Error(`Unable to fetch soundboard catalog (${errors.join('; ')})`);
}

async function getSoundboardCatalog(forceRefresh = false): Promise<CachedCatalog> {
  const now = Date.now();
  if (!forceRefresh && catalogCache && now - catalogCache.fetchedAt < CATALOG_TTL_MS) {
    return catalogCache;
  }

  if (catalogInFlight) {
    return catalogInFlight;
  }

  catalogInFlight = fetchCatalogFromMirrors()
    .then((fresh) => {
      catalogCache = fresh;
      return fresh;
    })
    .finally(() => {
      catalogInFlight = null;
    });

  try {
    return await catalogInFlight;
  } catch (err) {
    if (catalogCache) {
      // Serve stale cache rather than failing if refresh errored
      return catalogCache;
    }
    throw err;
  }
}

function touchAudioCache(key: string, entry: CachedAudioClip): void {
  entry.lastUsed = Date.now();
  // Move to end of Map for O(1) LRU order
  audioCache.delete(key);
  audioCache.set(key, entry);
}

function storeAudioInLruCache(key: string, entry: CachedAudioClip): void {
  if (entry.size > MAX_SINGLE_CLIP_BYTES) return;

  const existing = audioCache.get(key);
  if (existing) {
    audioCacheBytes -= existing.size;
    audioCache.delete(key);
  }

  // Evict least-recently-used entries until we are within memory & item budget
  while (
    audioCache.size >= MAX_AUDIO_CACHE_ITEMS ||
    (audioCacheBytes + entry.size > MAX_AUDIO_CACHE_BYTES && audioCache.size > 0)
  ) {
    const oldestKey = audioCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = audioCache.get(oldestKey);
    if (oldest) audioCacheBytes -= oldest.size;
    audioCache.delete(oldestKey);
  }

  audioCache.set(key, entry);
  audioCacheBytes += entry.size;
}

async function fetchAudioClipFromMirrors(safePath: string): Promise<CachedAudioClip> {
  const encodedPath = encodeAudioPathForUpstream(safePath);
  const errors: string[] = [];

  for (const origin of AUDIO_MIRRORS) {
    const targetUrl = `${origin}${encodedPath}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    try {
      const resp = await fetch(targetUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Accept: 'audio/mpeg, audio/*;q=0.9, */*;q=0.5',
        },
      });
      clearTimeout(timer);

      if (!resp.ok) {
        errors.push(`${origin} -> ${resp.status}`);
        continue;
      }

      const contentTypeHeader = (resp.headers.get('content-type') || '').toLowerCase();
      // Reject HTML error pages masquerading as 200
      if (contentTypeHeader.includes('text/html')) {
        errors.push(`${origin} -> returned text/html`);
        continue;
      }

      const arrayBuf = await resp.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      if (buffer.length < 128) {
        errors.push(`${origin} -> empty/tiny audio (${buffer.length}b)`);
        continue;
      }
      if (buffer.length > MAX_SINGLE_CLIP_BYTES) {
        errors.push(`${origin} -> exceeds max clip size (${buffer.length}b)`);
        continue;
      }

      const etag = `"clip-${crypto.createHash('sha1').update(buffer).digest('hex').slice(0, 16)}"`;
      const clip: CachedAudioClip = {
        buffer,
        contentType: 'audio/mpeg',
        etag,
        size: buffer.length,
        lastUsed: Date.now(),
      };
      storeAudioInLruCache(safePath, clip);
      return clip;
    } catch (err) {
      clearTimeout(timer);
      errors.push(`${origin} -> ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  throw new Error(`Audio clip unavailable (${errors.join('; ')})`);
}

async function getAudioClip(safePath: string): Promise<{ clip: CachedAudioClip; hit: boolean }> {
  const cached = audioCache.get(safePath);
  if (cached) {
    touchAudioCache(safePath, cached);
    return { clip: cached, hit: true };
  }

  let pending = audioInFlight.get(safePath);
  if (!pending) {
    pending = fetchAudioClipFromMirrors(safePath).finally(() => {
      audioInFlight.delete(safePath);
    });
    audioInFlight.set(safePath, pending);
  }

  const clip = await pending;
  return { clip, hit: false };
}

function sanitizeDownloadFilename(rawName: unknown, fallbackPath: string): string {
  const fallbackBase = path.basename(fallbackPath, '.mp3');
  const candidate = typeof rawName === 'string' && rawName.trim() ? rawName.trim() : fallbackBase;
  const cleaned = candidate
    .replace(/[^a-zA-Z0-9._\-\s]/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 80);
  const finalBase = cleaned || 'sound-clip';
  return finalBase.toLowerCase().endsWith('.mp3') ? finalBase : `${finalBase}.mp3`;
}

export function attachSoundboardServer(app: Express): void {
  const handleCatalogRequest = async (req: Request, res: Response) => {
    try {
      const force = req.query.refresh === '1';
      const catalog = await getSoundboardCatalog(force);

      if (req.headers['if-none-match'] === catalog.etag) {
        res.status(304).end();
        return;
      }

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
      res.setHeader('ETag', catalog.etag);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(catalog.jsonPayload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load sound catalog';
      res.status(502).json({ error: msg });
    }
  };

  const handleAudioRequest = async (req: Request, res: Response) => {
    const safePath = validateSoundAudioPath(req.query.p);
    if (!safePath) {
      res.status(400).json({ error: 'Invalid audio clip path' });
      return;
    }

    try {
      const { clip, hit } = await getAudioClip(safePath);

      if (req.headers['if-none-match'] === clip.etag && req.query.download !== '1') {
        res.status(304).end();
        return;
      }

      res.setHeader('Content-Type', clip.contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('ETag', clip.etag);
      res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Audio-Cache', hit ? 'HIT' : 'MISS');

      if (req.query.download === '1') {
        const filename = sanitizeDownloadFilename(req.query.name, safePath);
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      }

      const rangeHeader = req.headers.range;
      if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
        const parts = rangeHeader.replace(/^bytes=/, '').split('-');
        const start = Number.parseInt(parts[0], 10);
        const end = parts[1] ? Number.parseInt(parts[1], 10) : clip.size - 1;

        if (
          !Number.isNaN(start) &&
          !Number.isNaN(end) &&
          start >= 0 &&
          end >= start &&
          end < clip.size
        ) {
          const chunk = clip.buffer.subarray(start, end + 1);
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${clip.size}`);
          res.setHeader('Content-Length', String(chunk.length));
          res.end(chunk);
          return;
        }
      }

      res.setHeader('Content-Length', String(clip.size));
      res.status(200).end(clip.buffer);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to stream audio clip';
      res.status(502).json({ error: msg });
    }
  };

  // School-filter-neutral primary endpoints + direct aliases
  app.get('/api/audio-kit/catalog', handleCatalogRequest);
  app.get('/api/audio-kit/clip', handleAudioRequest);
  app.get('/api/soundboard/catalog', handleCatalogRequest);
  app.get('/api/soundboard/audio', handleAudioRequest);

  // Warm the catalog asynchronously right after boot so the first visit is instant
  setTimeout(() => {
    void getSoundboardCatalog(false).catch(() => {
      // Ignore boot warmup failure; next request retries
    });
  }, 1200);
}
