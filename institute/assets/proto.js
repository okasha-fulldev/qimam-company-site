/*
 * Qimam company site: clickable prototype runtime.
 * Renders each page's <template id="dc-tpl"> with the page's Component
 * (sc-for / sc-if / {{holes}} / onClick) and re-renders on setState.
 * This is a design prototype helper, not production code.
 */
(function () {
  'use strict';

  class DCLogic {
    constructor(props) { this.props = props || {}; this.state = {}; }
    setState(patch) {
      const p = typeof patch === 'function' ? patch(this.state) : patch;
      this.state = Object.assign({}, this.state, p);
      scheduleRender();
    }
  }
  window.DCLogic = DCLogic;

  let comp, tpl, root, pending = false;

  function get(path, scope) {
    path = path.replace(/^\s*\{\{\s*|\s*\}\}\s*$/g, '');
    let v = scope;
    for (const k of path.split('.')) {
      if (v == null) return undefined;
      v = v[k];
    }
    return v;
  }
  const HOLE = /\{\{\s*([\w$.]+)\s*\}\}/g;
  const WHOLE = /^\{\{\s*([\w$.]+)\s*\}\}$/;
  function interp(str, scope) {
    return str.replace(HOLE, (_, p) => { const v = get(p, scope); return v == null ? '' : String(v); });
  }
  function truthy(v) { return Array.isArray(v) ? v.length > 0 : !!v; }

  function renderChildren(parent, src, scope) {
    for (const n of src.childNodes) {
      const out = renderNode(n, scope);
      if (out) parent.appendChild(out);
    }
  }

  function renderNode(n, scope) {
    if (n.nodeType === 3) return document.createTextNode(n.data.indexOf('{{') < 0 ? n.data : interp(n.data, scope));
    if (n.nodeType !== 1) return null;
    if (n.localName === 'template' && n.hasAttribute('data-sc')) {
      const frag = document.createDocumentFragment();
      if (n.getAttribute('data-sc') === 'for') {
        const list = get(n.getAttribute('list') || '', scope) || [];
        const as = n.getAttribute('as') || 'item';
        Array.from(list).forEach((item, i) => {
          const s = Object.create(scope);
          s[as] = item; s.$index = i;
          renderChildren(frag, n.content, s);
        });
      } else if (truthy(get(n.getAttribute('value') || '', scope))) {
        renderChildren(frag, n.content, scope);
      }
      return frag;
    }
    const el = document.importNode(n, false);
    for (const at of Array.from(el.attributes)) {
      let name = at.name;
      const val = at.value;
      if (name.startsWith('hint-')) { el.removeAttribute(name); continue; }
      if (/^on[a-z]+$/.test(name) && WHOLE.test(val)) {
        el.removeAttribute(name);
        const fn = get(val, scope);
        if (typeof fn === 'function') { (el.__h || (el.__h = {}))[name.slice(2)] = fn; }
        continue;
      }
      if (val.indexOf('{{') < 0) continue;
      if (name.startsWith('dc-a-')) { el.removeAttribute(name); name = name.slice(5); }
      const m = val.match(WHOLE);
      if (m) {
        const v = get(m[1], scope);
        if (name.startsWith('aria-') || name.startsWith('data-')) el.setAttribute(name, v == null ? '' : String(v));
        else if (v === false || v == null) el.removeAttribute(name);
        else if (v === true) el.setAttribute(name, '');
        else el.setAttribute(name, String(v));
      } else {
        el.setAttribute(name, interp(val, scope));
      }
    }
    renderChildren(el, n.localName === 'template' ? n.content : n, scope);
    return el;
  }

  // Patch the live DOM to match the new render, so videos keep playing
  // and typed form values stay put.
  function morph(a, b) {
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) { a.replaceWith(b); return; }
    if (a.nodeType !== 1) { if (a.data !== b.data) a.data = b.data; return; }
    for (const at of Array.from(a.attributes)) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
    for (const at of Array.from(b.attributes)) if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
    a.__h = b.__h;
    morphChildren(a, b);
  }
  function morphChildren(a, b) {
    const ac = Array.from(a.childNodes), bc = Array.from(b.childNodes);
    bc.forEach((n, i) => { if (i < ac.length) morph(ac[i], n); else a.appendChild(n); });
    for (let i = bc.length; i < ac.length; i++) ac[i].remove();
  }

  // Typed text survives re-renders even when a section above it appears or disappears.
  function fieldKeys() {
    const seen = {};
    return Array.from(root.querySelectorAll('input:not([type=radio]):not([type=checkbox]):not([type=submit]), textarea')).map(el => {
      const lab = el.closest('label');
      const labText = lab ? (lab.firstChild && lab.firstChild.textContent || '').trim() : '';
      const k = [el.localName, el.type, el.name || el.id || labText].join('|');
      seen[k] = (seen[k] || 0) + 1;
      return [k + '#' + seen[k], el];
    });
  }
  function snapshotFields() {
    const m = new Map();
    fieldKeys().forEach(([k, el]) => { if (el.value) m.set(k, el.value); });
    return m;
  }
  function restoreFields(m) {
    fieldKeys().forEach(([k, el]) => { if (m.has(k) && !el.value) el.value = m.get(k); });
  }

  function render(first) {
    pending = false;
    const scope = Object.assign({}, comp.renderVals());
    const next = document.createElement('div');
    renderChildren(next, tpl.content, scope);
    if (first) { while (next.firstChild) root.appendChild(next.firstChild); }
    else {
      const vals = snapshotFields(), vids = Array.from(root.querySelectorAll('video'));
      morphChildren(root, next);
      // Put back the same playing <video> if it was rebuilt.
      root.querySelectorAll('video').forEach(v => {
        const old = vids.find(o => !o.isConnected && o.getAttribute('src') === v.getAttribute('src'));
        if (old) v.replaceWith(old);
      });
      restoreFields(vals);
    }
    root.querySelectorAll('video[autoplay]').forEach(v => { v.muted = true; if (v.paused) v.play().catch(() => {}); });
  }
  function scheduleRender() {
    if (pending) return;
    pending = true;
    Promise.resolve().then(() => render(false));
  }

  function dispatch(e) {
    let el = e.target;
    while (el && el !== document) {
      if (el.__h && el.__h[e.type]) { el.__h[e.type].call(comp, e); return; }
      el = el.parentNode;
    }
  }

  function toast(msg) {
    let t = document.getElementById('proto-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'proto-toast';
      t.setAttribute('role', 'status');
      t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#0A2E40;color:#fff;padding:12px 20px;border-radius:10px;font:600 14px/1.6 "IBM Plex Sans Arabic","IBM Plex Sans",sans-serif;z-index:99999;box-shadow:0 12px 30px -12px rgba(0,0,0,.5);opacity:0;transition:opacity .2s';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.style.opacity = '1';
    clearTimeout(t._h);
    t._h = setTimeout(() => { t.style.opacity = '0'; }, 2200);
  }

  function boot() {
    tpl = document.getElementById('dc-tpl');
    root = document.getElementById('dc-root');
    const src = document.querySelector('script[type="text/x-dc"]');
    const Component = new Function('DCLogic', src.textContent + '\n;return Component;')(DCLogic);
    comp = new Component({});
    ['click', 'input', 'change', 'submit', 'mouseenter', 'mouseleave', 'focus', 'blur'].forEach(t =>
      document.addEventListener(t, dispatch, t === 'mouseenter' || t === 'mouseleave' || t === 'focus' || t === 'blur'));
    render(true);

    const en = document.documentElement.lang === 'en';
    document.addEventListener('click', e => {
      const a = e.target.closest && e.target.closest('a[href="#"]');
      if (a && !(a.__h && a.__h.click)) {
        e.preventDefault();
        toast(en ? 'This link will work in the final website' : 'هذا الرابط يعمل في النسخة النهائية من الموقع');
      }
      const f = e.target.closest && e.target.closest('button[type="submit"], input[type="submit"]');
      if (f && !(f.__h && f.__h.click)) { e.preventDefault(); toast(en ? 'Prototype only: the form is not sent' : 'نموذج تجريبي: لا يتم إرسال البيانات'); }
    });
    document.addEventListener('submit', e => e.preventDefault());

    if (location.hash) {
      const target = document.getElementById(location.hash.slice(1));
      if (target) setTimeout(() => target.scrollIntoView(), 50);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
