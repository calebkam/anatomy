/* Shared navigation: a way back to the home page, and (where a page has no theme button of its own) a theme switch. */
(function () {
  if (window.parent !== window) return; /* embedded in another page: no navigation chrome */
  var HOME = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-6h4v6"/></svg>Home';
  var home = new URL('../', location.href).href;
  var css = document.createElement('style');
  css.textContent = '.cp-nav{display:flex;align-items:center;gap:6px;margin-left:auto}' +
    '.cp-nav a,.cp-nav button{font:500 12.5px/1 var(--font-ui,var(--ui,var(--sans,system-ui,sans-serif)));height:30px;padding:0 11px;display:inline-flex;align-items:center;gap:6px;text-decoration:none;cursor:pointer;' +
    'color:var(--ink,var(--fg,inherit));background:var(--panel,transparent);border:1px solid var(--line,#444);border-radius:6px}' +
    '.cp-nav a:hover,.cp-nav button:hover{border-color:var(--blue,var(--accent))}' +
    '#cp-home{background:var(--accent,#E5322D)!important;color:#fff!important;border:1px solid var(--accent,#E5322D)!important;font-weight:600!important;font-size:13px!important;padding:0 14px!important;height:32px!important;border-radius:7px!important;gap:7px!important}#cp-home:hover{filter:brightness(1.12)}' +
    '@media(max-width:760px){#cp-brand span{display:none}}' +
    '.cp-ver{font:500 11.5px/1 var(--font-mono,var(--mono,ui-monospace,monospace));color:var(--blue,var(--muted));border:1px solid var(--blue,var(--line,#444));border-radius:10px;padding:4px 8px;white-space:nowrap;align-self:center;display:inline-flex}';
  document.head.appendChild(css);
  var brand = document.querySelector('.brand');
  if (brand && brand.tagName !== 'A') {
    var a = document.createElement('a'); a.className = brand.className; a.href = home; a.title = 'All tools'; a.innerHTML = brand.innerHTML;
    a.style.cssText = 'color:inherit;text-decoration:none'; brand.replaceWith(a);
  }
  /* Home button: always first in the header, top left */
  var host = document.querySelector('header') || document.body;
  var h = document.createElement('a'); h.href = home; h.id = 'cp-home'; h.innerHTML = HOME; h.title = 'Back to all tools';
  h.style.cssText = 'text-decoration:none;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;margin-right:10px';
  var lead = document.createElement('div'); lead.id = 'cp-lead'; lead.style.cssText = 'display:inline-flex;align-items:center;flex:0 0 auto'; lead.appendChild(h);
  host.insertBefore(lead, host.firstChild);
  var bl = document.createElement('a'); bl.href = home; bl.id = 'cp-brand'; bl.title = 'Anatomy Print: all tools'; bl.innerHTML = '<svg viewBox="0 0 64 64" width="26" height="26" style="flex:0 0 auto" aria-hidden="true"><g stroke="#8a8f9c" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"><path fill="#E5322D" d="M29 44 C30 50 31 55 32 59 L40 59 C39 53 38 49 38 44 Z"/><path fill="#3B82FF" d="M38 42 C44 40 53 42 54 48 C55 54 48 58 42 56 C38 54 36 48 38 42 Z"/><path fill="#fff" d="M7 33 C4 19 15 7 30 7 C46 7 59 16 59 30 C59 38 54 43 47 43 C43 43 40 41 36 42 C30 44 22 46 15 43 C10 41 8 37 7 33 Z"/></g><g fill="none" stroke="#E5322D" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M17 31 C22 23 38 21 49 30"/><path d="M20 17 C24 20 24 24 21 26"/><path d="M47 18 C44 20 44 23 46 25"/></g><g fill="none" stroke="#3B82FF" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M33 12 C35 16 33 19 30 20"/><path d="M14 35 C18 38 22 38 25 36"/><path d="M44 37 C40 37 38 35 37 33"/></g></svg><span>Anatomy Print</span>';
  bl.style.cssText = 'text-decoration:none;display:inline-flex;align-items:center;gap:8px;flex:0 0 auto;margin-right:12px;font-weight:600;font-size:14px;white-space:nowrap;color:var(--ink,var(--fg,inherit))';
  lead.appendChild(bl);
  if (!document.getElementById('b-theme') && !document.getElementById('cp-theme-btn')) { /* Positioning Kit, Brain Matrix: add a theme button on the right */
    var n = document.createElement('div'); n.className = 'cp-nav';
    n.innerHTML = '<button type="button" id="cp-theme-btn" title="Switch dark / light">Theme</button>';
    host.appendChild(n); n.querySelector('button').addEventListener('click', function () { window.CPTheme.toggle(); });
  }
  /* version chip: the platform version (the one on the zip and the home page), the same in every tool */
  var ver = window.CP_VERSIONS && window.CP_VERSIONS.site;
  if (ver) {
    var chip = document.createElement('a'); chip.className = 'cp-ver'; chip.id = 'cp-version'; chip.href = new URL('../changelog/', location.href).href; chip.style.textDecoration = 'none'; chip.textContent = window.cpVer(ver); chip.title = 'Anatomy Print ' + window.cpVer(ver) + ' \u00b7 see the changelog';
    var anchor = document.getElementById('b-theme') || document.getElementById('cp-theme-btn');
    if (anchor) anchor.insertAdjacentElement('afterend', chip);
  }
})();
