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
    '.cp-ver{font:500 11.5px/1 var(--font-mono,var(--mono,ui-monospace,monospace));color:var(--blue,var(--muted));border:1px solid var(--blue,var(--line,#444));border-radius:10px;padding:4px 8px;white-space:nowrap;align-self:center;display:inline-flex}';
  document.head.appendChild(css);
  var brand = document.querySelector('.brand');
  if (brand && brand.tagName !== 'A') {
    var a = document.createElement('a'); a.className = brand.className; a.href = home; a.title = 'All tools'; a.innerHTML = brand.innerHTML;
    a.style.cssText = 'color:inherit;text-decoration:none'; brand.replaceWith(a);
  }
  var own = document.getElementById('b-theme');
  if (own) { /* pages with their own theme button: a Home button beside it, styled like it */
    var h = document.createElement('a'); h.href = home; h.id = 'cp-home'; h.className = own.className; h.innerHTML = HOME; h.title = 'Back to all tools';
    h.style.cssText = 'text-decoration:none;display:inline-flex;align-items:center;justify-content:center;color:inherit'; own.parentNode.insertBefore(h, own);
  } else if (!document.getElementById('cp-theme-btn')) { /* Positioning Kit, Brain Matrix */
    var host = document.querySelector('header') || document.body, n = document.createElement('div'); n.className = 'cp-nav';
    n.innerHTML = '<a href="' + home + '" id="cp-home">' + HOME + '</a><button type="button" id="cp-theme-btn" title="Switch dark / light">Theme</button>';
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
