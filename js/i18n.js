// Lightweight non-invasive Traditional Chinese <-> English UI localization layer.
// Zero overhead in default 'zh' mode; lossless WeakMap restoration when toggling back.

import { EXACT_MAP, PATTERNS, FALLBACK_PHRASES } from './i18nDict.js';

const STORAGE_KEY = 'director_studio_ui_lang';
const CJK_RE = /[\u4e00-\u9fff]/;
const TRANSLATABLE_ATTRS = ['title', 'placeholder', 'aria-label', 'data-tooltip'];
const SKIP_TEXT_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'TEXTAREA']);
const SKIP_SUBTREE_IDS = new Set([
  'prompt-output-box',
  'storyboard-content',
  'code-model-input',
  'ai-director-prompt',
]);

const origTextMap = new WeakMap(); // Text -> { orig, lastEn }
const origAttrMap = new WeakMap(); // Element -> Map<attr, { orig, lastEn }>
const touchedTextNodes = new Set(); // WeakRef-free fallback: we walk DOM on restore
let origDocTitle = document.title;
let currentLang = 'zh';
let observer = null;
let isApplying = false;
let pendingNodes = new Set();
let rafId = 0;

function isSkippedElement(el) {
  let cur = el;
  while (cur && cur.nodeType === 1) {
    if (cur.dataset && cur.dataset.i18nSkip === 'true') return true;
    if (cur.id && SKIP_SUBTREE_IDS.has(cur.id)) return true;
    cur = cur.parentElement;
  }
  return false;
}

function normalizePunctuation(str) {
  return str
    .replace(/（/g, ' (')
    .replace(/）/g, ') ')
    .replace(/「/g, '"')
    .replace(/」/g, '"')
    .replace(/：/g, ': ')
    .replace(/、/g, ', ')
    .replace(/，/g, ', ')
    .replace(/。/g, '.')
    .replace(/！/g, '!')
    .replace(/？/g, '?')
    .replace(/；/g, '; ')
    .replace(/｜/g, ' | ')
    .replace(/　/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}

export function translateString(raw) {
  if (typeof raw !== 'string' || !CJK_RE.test(raw)) return raw;
  const m = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!m) return raw;
  const [, lead, core, trail] = m;
  if (!core) return raw;

  // Tier 1: Exact O(1) dictionary match
  if (Object.prototype.hasOwnProperty.call(EXACT_MAP, core)) {
    return lead + EXACT_MAP[core] + trail;
  }

  // Handle multi-line strings line by line if exact match misses
  if (core.includes('\n')) {
    const lines = core.split('\n').map((line) => translateSingleLine(line));
    return lead + lines.join('\n') + trail;
  }

  return lead + translateSingleLine(core) + trail;
}

function translateSingleLine(line) {
  if (!line || !CJK_RE.test(line)) return line;
  const trimmed = line.trim();
  if (Object.prototype.hasOwnProperty.call(EXACT_MAP, trimmed)) {
    return line.replace(trimmed, EXACT_MAP[trimmed]);
  }

  let out = trimmed;

  // Tier 2: Regex patterns for parameterized / dynamic strings
  for (let i = 0; i < PATTERNS.length; i++) {
    const [re, repl] = PATTERNS[i];
    if (re.test(out)) {
      out = out.replace(re, repl);
      if (!CJK_RE.test(out)) return normalizePunctuation(out);
    }
  }

  // Tier 3: Ordered phrase fallback for remaining CJK fragments
  if (CJK_RE.test(out)) {
    for (let i = 0; i < FALLBACK_PHRASES.length; i++) {
      const [zh, en] = FALLBACK_PHRASES[i];
      if (out.includes(zh)) {
        out = out.split(zh).join(en);
        if (!CJK_RE.test(out)) break;
      }
    }
  }

  return out !== trimmed ? normalizePunctuation(out) : line;
}

function translateTextNode(node) {
  if (!node || node.nodeType !== 3) return;
  const parent = node.parentElement;
  if (!parent) return;
  if (SKIP_TEXT_TAGS.has(parent.tagName)) return;
  if (isSkippedElement(parent)) return;

  const val = node.nodeValue;
  if (!val) return;

  let rec = origTextMap.get(node);
  if (currentLang === 'en') {
    if (!rec) {
      if (!CJK_RE.test(val)) return;
      rec = { orig: val, lastEn: null };
      origTextMap.set(node, rec);
    } else if (val !== rec.lastEn) {
      // Underlying app code updated the text dynamically
      if (CJK_RE.test(val)) {
        rec.orig = val;
        rec.lastEn = null;
      } else {
        return;
      }
    }
    const translated = translateString(rec.orig);
    rec.lastEn = translated;
    if (node.nodeValue !== translated) {
      node.nodeValue = translated;
    }
  } else if (rec) {
    if (node.nodeValue !== rec.orig) {
      node.nodeValue = rec.orig;
    }
    origTextMap.delete(node);
  }
}

function translateElementAttrs(el) {
  if (!el || el.nodeType !== 1) return;
  if (el.dataset && el.dataset.i18nSkip === 'true') return;
  // Note: allow translating title/placeholder on TEXTAREA/INPUT even if textContent is skipped
  let attrRecords = origAttrMap.get(el);

  for (let i = 0; i < TRANSLATABLE_ATTRS.length; i++) {
    const attr = TRANSLATABLE_ATTRS[i];
    if (!el.hasAttribute(attr)) continue;
    const val = el.getAttribute(attr);
    if (!val) continue;

    if (currentLang === 'en') {
      let rec = attrRecords ? attrRecords.get(attr) : null;
      if (!rec) {
        if (!CJK_RE.test(val)) continue;
        if (!attrRecords) {
          attrRecords = new Map();
          origAttrMap.set(el, attrRecords);
        }
        rec = { orig: val, lastEn: null };
        attrRecords.set(attr, rec);
      } else if (val !== rec.lastEn) {
        if (CJK_RE.test(val)) {
          rec.orig = val;
          rec.lastEn = null;
        } else {
          continue;
        }
      }
      const translated = translateString(rec.orig);
      rec.lastEn = translated;
      if (val !== translated) {
        el.setAttribute(attr, translated);
      }
    } else if (attrRecords && attrRecords.has(attr)) {
      const rec = attrRecords.get(attr);
      if (val !== rec.orig) {
        el.setAttribute(attr, rec.orig);
      }
      attrRecords.delete(attr);
    }
  }
}

function walkAndApply(root) {
  if (!root) return;
  if (root.nodeType === 3) {
    translateTextNode(root);
    return;
  }
  if (root.nodeType !== 1 && root.nodeType !== 11) return;

  if (root.nodeType === 1) {
    translateElementAttrs(root);
    if (root.dataset && root.dataset.i18nSkip === 'true') return;
  }

  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    null
  );
  let node = walker.nextNode();
  while (node) {
    if (node.nodeType === 1) {
      translateElementAttrs(node);
    } else if (node.nodeType === 3) {
      translateTextNode(node);
    }
    node = walker.nextNode();
  }
}

function flushPending() {
  rafId = 0;
  if (currentLang !== 'en' || pendingNodes.size === 0) {
    pendingNodes.clear();
    return;
  }
  const batch = Array.from(pendingNodes);
  pendingNodes.clear();

  isApplying = true;
  try {
    for (let i = 0; i < batch.length; i++) {
      const target = batch[i];
      if (target && target.isConnected) {
        walkAndApply(target);
      }
    }
  } finally {
    isApplying = false;
  }
}

function startObserver() {
  if (observer) return;
  observer = new MutationObserver((mutations) => {
    if (isApplying || currentLang !== 'en') return;
    for (let i = 0; i < mutations.length; i++) {
      const m = mutations[i];
      if (m.type === 'characterData') {
        pendingNodes.add(m.target);
      } else if (m.type === 'attributes') {
        pendingNodes.add(m.target);
      } else if (m.type === 'childList') {
        for (let j = 0; j < m.addedNodes.length; j++) {
          pendingNodes.add(m.addedNodes[j]);
        }
      }
    }
    if (pendingNodes.size > 0 && !rafId) {
      rafId = requestAnimationFrame(flushPending);
    }
  });

  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: TRANSLATABLE_ATTRS,
  });
}

function stopObserver() {
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  pendingNodes.clear();
}

export function getLang() {
  return currentLang;
}

export function setLang(lang) {
  const next = lang === 'en' ? 'en' : 'zh';
  const changed = next !== currentLang;
  currentLang = next;

  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Ignore storage quota / private mode errors
  }

  document.documentElement.lang = next === 'en' ? 'en' : 'zh-Hant';
  document.documentElement.dataset.lang = next;

  isApplying = true;
  try {
    if (next === 'en') {
      if (CJK_RE.test(document.title)) origDocTitle = document.title;
      document.title = translateString(origDocTitle);
      walkAndApply(document.body);
      startObserver();
    } else {
      stopObserver();
      document.title = origDocTitle;
      walkAndApply(document.body);
    }
  } finally {
    isApplying = false;
  }

  const sel = document.getElementById('lang-select');
  if (sel && sel.value !== next) sel.value = next;

  if (changed) {
    window.dispatchEvent(new CustomEvent('studio:langchange', { detail: { lang: next } }));
  }
  return next;
}

export function initI18n() {
  origDocTitle = document.title;
  let saved = 'zh';
  try {
    saved = localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'zh';
  } catch {
    saved = 'zh';
  }

  const sel = document.getElementById('lang-select');
  if (sel) {
    sel.value = saved;
    sel.addEventListener('change', () => {
      setLang(sel.value);
    });
  }

  if (saved === 'en') {
    setLang('en');
  } else {
    document.documentElement.lang = 'zh-Hant';
    document.documentElement.dataset.lang = 'zh';
  }

  window.__DIRECTOR_I18N__ = { getLang, setLang, translateString };
}
