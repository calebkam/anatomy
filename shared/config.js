/* Settings codes: a tool's settings as one line of text to copy, paste and share.
   A code looks like  AP1.pk.eyJ...  : format, tool, then the settings as base64url JSON.
   Works offline; nothing is sent anywhere. */
(function (root) {
  'use strict';
  const b64 = s => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64 = t => {
    const bin = atob(t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4));
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
  };
  /* values: a flat object of numbers, strings and booleans */
  function encode(tool, values) {
    return 'AP1.' + tool + '.' + b64(JSON.stringify(values));
  }
  /* Returns only the keys that exist in `known` with the same type; throws a plain-language Error otherwise. */
  function decode(text, tool, known) {
    const t = String(text || '').replace(/\s+/g, '');
    const m = /^AP1\.([a-z]+)\.([A-Za-z0-9_-]+)$/.exec(t);
    if (!m) throw new Error('That is not a settings code. Codes start with AP1.');
    if (m[1] !== tool) throw new Error('That code is for a different tool.');
    let obj;
    try { obj = JSON.parse(unb64(m[2])); } catch (e) { throw new Error('The code is damaged or cut short. Copy it again in full.'); }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('The code is damaged or cut short. Copy it again in full.');
    const out = {};
    for (const k of Object.keys(obj)) {
      if (!(k in known) || typeof obj[k] !== typeof known[k]) continue;
      if (typeof obj[k] === 'number' && !Number.isFinite(obj[k])) continue;
      out[k] = obj[k];
    }
    if (!Object.keys(out).length) throw new Error('The code has no settings this version understands.');
    return out;
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* fall through */ }
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.cssText = 'position:fixed;left:-9999px;top:0'; document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* none */ }
    ta.remove(); return ok;
  }
  root.CPConfig = { encode, decode, copy };
  if (typeof module !== 'undefined') module.exports = root.CPConfig;
})(typeof self !== 'undefined' ? self : this);
