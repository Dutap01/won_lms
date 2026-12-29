// 퍼블리싱 문서(화면명세서/스타일가이드) 공통 스크립트
// 빌드 없이 브라우저에서 바로 연다 (파일 더블클릭 또는 Vite 개발 서버 /assets/...).
//
// 1) 왼쪽 탭: <main class="page"> 안의 <section class="panel" data-tab="키" data-title="이름" data-group="묶음">
//    를 모아 #tabs 에 탭을 만든다. 주소 #키 로 바로 열리고, 탭이 바뀌면 document 에 'doc:tab' 이벤트를 보낸다.
// 2) 코드 블록: <script type="text/x-code"> 내용을 복사 버튼이 달린 <pre> 로 바꾼다.
// 3) 색 견본: [data-sw] 안의 "이름 #hex 설명|..." 를 누르면 클래스가 복사되는 칸으로 바꾼다.
// 4) 동작하는 화면 목업: <x-dc> 템플릿 + 바로 뒤 <script type="text/x-dc"> 의 Component(renderVals/setState) 를 그린다.
//    지원 문법: {{경로}} (텍스트·속성), <sc-for list as>, <sc-if value>, onClick/onChange, <helmet>.
(function () {
  'use strict';

  // ───────── 알림·복사 ─────────
  var toastEl;
  function toast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'toast'; toastEl.setAttribute('role', 'status'); toastEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg; toastEl.classList.add('on');
    clearTimeout(toast.t); toast.t = setTimeout(function () { toastEl.classList.remove('on'); }, 1800);
  }
  function copy(text, msg) {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { toast(msg); }, function () { toast(text); });
    } else {
      toast(text);
    }
  }

  // ───────── 화면 목업 렌더러 ─────────
  function DCLogic(props) { this.props = props || {}; this.state = {}; }
  DCLogic.prototype.setState = function (patch) {
    var next = typeof patch === 'function' ? patch(this.state) : patch;
    this.state = Object.assign({}, this.state, next);
    if (this.__render) this.__render();
  };
  DCLogic.prototype.forceUpdate = function () { if (this.__render) this.__render(); };

  var WHOLE = /^\{\{\s*([^{}]+?)\s*\}\}$/;
  var PART = /\{\{\s*([^{}]+?)\s*\}\}/g;
  var BOOL = { disabled: 1, checked: 1, selected: 1, readonly: 1, required: 1, hidden: 1 };

  function lookup(scope, path) {
    if (path === 'true') return true;
    if (path === 'false') return false;
    if (path === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    var parts = path.split('.'), v = scope;
    for (var i = 0; i < parts.length; i++) { if (v == null) return undefined; v = v[parts[i]]; }
    return v;
  }
  function interpolate(str, scope) {
    return str.replace(PART, function (_, p) { var v = lookup(scope, p); return v == null ? '' : String(v); });
  }
  function stripBraces(s) { return (s || '').replace(/^\{\{\s*|\s*\}\}$/g, ''); }
  function eventName(attr, el) {
    var name = attr.slice(2).toLowerCase();
    if (name === 'change') {
      var tag = el.tagName, type = (el.getAttribute('type') || '').toLowerCase();
      if (tag === 'TEXTAREA' || (tag === 'INPUT' && type !== 'checkbox' && type !== 'radio')) return 'input';
    }
    return name;
  }

  function renderNode(src, scope, out) {
    if (src.nodeType === 3) { out.appendChild(document.createTextNode(interpolate(src.nodeValue, scope))); return; }
    if (src.nodeType !== 1) return;
    var tag = src.tagName.toLowerCase();
    if (tag === 'sc-for') {
      var list = lookup(scope, stripBraces(src.getAttribute('list'))) || [];
      var as = src.getAttribute('as') || 'item';
      for (var i = 0; i < list.length; i++) {
        var inner = Object.create(scope); inner[as] = list[i]; inner.$index = i;
        renderChildren(src, inner, out);
      }
      return;
    }
    if (tag === 'sc-if') {
      if (lookup(scope, stripBraces(src.getAttribute('value')))) renderChildren(src, scope, out);
      return;
    }
    var el = document.createElement(tag), props = [];
    for (var a = 0; a < src.attributes.length; a++) {
      var name = src.attributes[a].name, raw = src.attributes[a].value;
      if (name.indexOf('hint-') === 0) continue;
      var whole = WHOLE.exec(raw);
      if (/^on[a-z]/i.test(name)) {
        var fn = whole ? lookup(scope, whole[1]) : null;
        if (typeof fn === 'function') {
          var ev = eventName(name, src);
          if (ev === 'input') {
            // 한글 입력 조합 중에 다시 그리면 글자가 끊기므로 조합이 끝난 뒤에 반영한다
            el.addEventListener('input', (function (f) { return function (e) { if (!e.isComposing) f(e); }; })(fn));
            el.addEventListener('compositionend', fn);
          } else {
            el.addEventListener(ev, fn);
          }
        }
        continue;
      }
      var value = whole ? lookup(scope, whole[1]) : (raw.indexOf('{{') >= 0 ? interpolate(raw, scope) : raw);
      var lname = name.toLowerCase();
      if (BOOL[lname]) {
        var on = whole ? !!value : true;
        if (on) el.setAttribute(lname, '');
        props.push([lname === 'readonly' ? 'readOnly' : lname, on]);
        continue;
      }
      if (lname === 'value' && (tag === 'input' || tag === 'textarea' || tag === 'select')) {
        props.push(['value', value == null ? '' : String(value)]);
        continue;
      }
      el.setAttribute(name, value == null ? '' : String(value));
    }
    renderChildren(src, scope, el);
    for (var p = 0; p < props.length; p++) el[props[p][0]] = props[p][1];
    out.appendChild(el);
  }
  function renderChildren(src, scope, out) {
    for (var i = 0; i < src.childNodes.length; i++) renderNode(src.childNodes[i], scope, out);
  }

  function mount(host, template, component) {
    component.__render = function () {
      var active = document.activeElement;
      var fields = host.querySelectorAll('input, textarea, select');
      var key = host.contains(active) ? Array.prototype.indexOf.call(fields, active) : -1;
      var selStart = null, selEnd = null;
      if (key >= 0) { try { selStart = active.selectionStart; selEnd = active.selectionEnd; } catch (e) { /* 선택 범위 없음 */ } }
      var frag = document.createDocumentFragment();
      renderChildren(template, component.renderVals() || {}, frag);
      host.replaceChildren(frag);
      if (key >= 0) {
        var again = host.querySelectorAll('input, textarea, select')[key];
        if (again) {
          again.focus();
          if (selStart !== null) { try { again.setSelectionRange(selStart, selEnd); } catch (e) { /* date 등 */ } }
        }
      }
    };
    component.__render();
    if (typeof component.componentDidMount === 'function') component.componentDidMount();
  }

  function bootScreens() {
    document.querySelectorAll('x-dc').forEach(function (host) {
      var script = host.nextElementSibling;
      if (!script || script.getAttribute('type') !== 'text/x-dc') return;
      var helmet = host.querySelector('helmet');
      if (helmet) { while (helmet.firstChild) document.head.appendChild(helmet.firstChild); helmet.remove(); }
      var template = document.createElement('div');
      while (host.firstChild) template.appendChild(host.firstChild);
      var props = {};
      try {
        var decl = JSON.parse(script.getAttribute('data-props') || '{}');
        Object.keys(decl).forEach(function (k) {
          if (k.charAt(0) !== '$' && decl[k] && 'default' in decl[k]) props[k] = decl[k]['default'];
        });
      } catch (e) { /* data-props 없음 */ }
      try {
        var Component = new Function('DCLogic', script.textContent + '\n;return Component;')(DCLogic);
        var component = new Component(props);
        if (!component.state) component.state = {};
        component.props = props;
        mount(host, template, component);
      } catch (e) {
        host.textContent = '화면을 그리지 못했습니다: ' + e.message;
        if (window.console) console.error(e);
      }
      host.style.visibility = 'visible';
    });
  }

  // ───────── 코드 블록 ─────────
  function bootCode() {
    document.querySelectorAll('script[type="text/x-code"]').forEach(function (s) {
      var text = s.textContent.replace(/^\n+|\s+$/g, '');
      var pre = document.createElement('pre'), code = document.createElement('code');
      code.textContent = text; pre.appendChild(code);
      var btn = document.createElement('button'); btn.type = 'button'; btn.textContent = '복사';
      btn.addEventListener('click', function () { copy(text, '코드를 복사했습니다'); });
      s.parentNode.insertBefore(pre, s); s.parentNode.insertBefore(btn, s); s.remove();
    });
  }

  // ───────── 색 견본 ─────────
  function bootSwatches() {
    document.querySelectorAll('[data-sw]').forEach(function (box) {
      var items = box.textContent.trim().split('|');
      box.textContent = '';
      items.forEach(function (s) {
        var m = s.trim().match(/^(\S+)\s+(#[0-9a-f]{6})\s*(.*)$/i);
        if (!m) return;
        var b = document.createElement('button'); b.type = 'button'; b.className = 'sw';
        var chip = document.createElement('div'); chip.className = 'chip'; chip.style.background = m[2];
        if (m[2].toLowerCase() === '#ffffff') chip.style.borderBottom = '1px solid #eceeea';
        var meta = document.createElement('div'); meta.className = 'meta';
        var name = document.createElement('b'); name.textContent = m[1];
        var cls = document.createElement('div'); cls.className = 'mono'; cls.textContent = 'bg-' + m[1] + ' · ' + m[2];
        var use = document.createElement('div'); use.className = 'u'; use.textContent = m[3] === '—' ? '' : m[3];
        meta.appendChild(name); meta.appendChild(cls); meta.appendChild(use);
        b.appendChild(chip); b.appendChild(meta);
        b.setAttribute('aria-label', m[1] + ' ' + m[2] + ' 클래스 복사');
        b.addEventListener('click', function () { copy('bg-' + m[1], 'bg-' + m[1] + ' 복사했습니다'); });
        box.appendChild(b);
      });
    });
  }

  // ───────── 왼쪽 탭 ─────────
  function bootTabs() {
    var tabs = document.getElementById('tabs');
    var panels = Array.prototype.slice.call(document.querySelectorAll('.page > .panel[data-tab]'));
    if (!tabs || !panels.length) return;
    var lastGroup = '';

    function select(key, updateHash) {
      if (!panels.some(function (p) { return p.dataset.tab === key; })) key = panels[0].dataset.tab;
      panels.forEach(function (p) {
        var on = p.dataset.tab === key;
        p.hidden = !on;
        var b = document.getElementById('tab-' + p.dataset.tab);
        b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
      });
      if (updateHash && location.hash !== '#' + key) {
        // 파일을 바로 연 경우(file://) 브라우저에 따라 replaceState 가 막힌다
        try { history.replaceState(null, '', '#' + key); } catch (e) { try { location.replace('#' + key); } catch (e2) { /* 주소 갱신 생략 */ } }
      }
      document.dispatchEvent(new CustomEvent('doc:tab', { detail: key }));
    }

    panels.forEach(function (p, i) {
      if (p.dataset.group && p.dataset.group !== lastGroup) {
        lastGroup = p.dataset.group;
        var gh = document.createElement('div'); gh.className = 'grp'; gh.setAttribute('aria-hidden', 'true');
        gh.textContent = lastGroup; tabs.appendChild(gh);
      }
      var b = document.createElement('button');
      b.type = 'button'; b.setAttribute('role', 'tab'); b.id = 'tab-' + p.dataset.tab;
      b.setAttribute('aria-controls', 'panel-' + p.dataset.tab);
      var n = document.createElement('span'); n.className = 'n'; n.setAttribute('aria-hidden', 'true'); n.textContent = i + 1;
      b.appendChild(n); b.appendChild(document.createTextNode(p.dataset.title));
      b.addEventListener('click', function () { select(p.dataset.tab, true); });
      tabs.appendChild(b);

      p.id = 'panel-' + p.dataset.tab; p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', b.id);
      if (p.dataset.group && !p.classList.contains('screen')) {
        var crumb = document.createElement('p'); crumb.className = 'crumb'; crumb.textContent = p.dataset.group;
        p.insertBefore(crumb, p.firstChild);
      }
      var pager = document.createElement('nav'); pager.className = 'pager'; pager.setAttribute('aria-label', '이전·다음');
      [[panels[i - 1], '← 이전', ''], [panels[i + 1], '다음 →', 'next']].forEach(function (x) {
        if (!x[0]) return;
        var pb = document.createElement('button'); pb.type = 'button'; if (x[2]) pb.className = x[2];
        var small = document.createElement('small'); small.textContent = x[1];
        pb.appendChild(small); pb.appendChild(document.createTextNode(x[0].dataset.title));
        pb.addEventListener('click', function () {
          select(x[0].dataset.tab, true);
          document.getElementById('tab-' + x[0].dataset.tab).focus();
          if (window.scrollTo) try { window.scrollTo(0, 0); } catch (e) { /* jsdom 등 */ }
        });
        pager.appendChild(pb);
      });
      p.appendChild(pager);
    });

    tabs.setAttribute('role', 'tablist');
    tabs.addEventListener('keydown', function (e) {
      var fwd = e.key === 'ArrowDown' || e.key === 'ArrowRight', back = e.key === 'ArrowUp' || e.key === 'ArrowLeft';
      if (!fwd && !back) return;
      var all = Array.prototype.slice.call(tabs.querySelectorAll('[role=tab]'));
      var i = all.indexOf(document.activeElement); if (i < 0) return;
      var n = all[(i + (fwd ? 1 : all.length - 1)) % all.length];
      n.focus(); n.click(); e.preventDefault();
    });
    // 문서 안의 <a href="#키"> (화면 목업끼리 이동) 도 탭 전환으로 처리
    window.addEventListener('hashchange', function () {
      select(location.hash.slice(1), false);
      if (window.scrollTo) try { window.scrollTo(0, 0); } catch (e) { /* jsdom 등 */ }
    });
    select(location.hash.slice(1), false);
  }

  window.DocUI = { toast: toast, copy: copy };

  // 목업이 그려지기 전 템플릿({{ }})이 잠깐 보이지 않게
  document.write('<style>x-dc{visibility:hidden}</style>');
  function boot() { bootScreens(); bootCode(); bootSwatches(); bootTabs(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
