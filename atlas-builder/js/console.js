/* Activity console: a bar fixed to the bottom of the page that always shows what is being worked on, with a log you can open. */
(function () {
  'use strict';
  var MAX = 120, lines = [], last = '', t0 = Date.now();
  var $ = function (s) { return document.querySelector(s); };
  function stamp() { var d = new Date(); return [d.getHours(), d.getMinutes(), d.getSeconds()].map(function (n) { return String(n).padStart(2, '0'); }).join(':'); }
  function log(text, tone) {
    if (!text) return;
    var line = $('#cline'), dot = $('#cdot'), box = $('#clog');
    if (!line) return;
    line.textContent = text; line.className = tone || '';
    dot.className = 'cdot ' + (tone || '') + (/…$/.test(text) ? ' busy' : '');
    var key = (tone || '') + '|' + text;
    if (key === last) return;
    last = key; lines.push({ t: stamp(), text: text, tone: tone || '' }); if (lines.length > MAX) lines.shift();
    var row = document.createElement('div'); row.className = 'crow ' + (tone || '');
    var a = document.createElement('time'); a.textContent = stamp(); var b = document.createElement('span'); b.textContent = text;
    row.append(a, b); box.append(row); while (box.children.length > MAX) box.firstChild.remove();
    $('#cclear').hidden = false; box.scrollTop = box.scrollHeight;
  }
  function init() {
    var tg = $('#ctoggle'), box = $('#clog');
    if (!tg) return;
    tg.addEventListener('click', function () { var open = box.hidden; box.hidden = !open; tg.setAttribute('aria-expanded', String(open)); tg.textContent = open ? 'Hide console' : 'Console'; if (open) box.scrollTop = box.scrollHeight; });
    $('#cclear').addEventListener('click', function () { box.textContent = ''; lines = []; last = ''; this.hidden = true; });
  }
  window.APConsole = { log: log, lines: function () { return lines.slice(); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
