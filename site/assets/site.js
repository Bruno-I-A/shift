/* Shift Systems · v2 — comportamento compartilhado (vanilla, zero deps) */
(function () {
  'use strict';
  window.shiftReady = true;
  var motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ===== header: vira pílula ao rolar ===== */
  var header = document.getElementById('site-header');
  if (header) {
    var onScroll = function () {
      header.classList.toggle('scrolled', window.scrollY > 24);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  /* ===== menu mobile ===== */
  var menuBtn = document.getElementById('menu-btn');
  var mobileMenu = document.getElementById('mobile-menu');
  if (menuBtn && mobileMenu) {
    mobileMenu.inert = true;
    mobileMenu.setAttribute('aria-hidden', 'true');
    var main = document.querySelector('main');
    var footer = document.querySelector('footer');
    var setMenu = function (open) {
      mobileMenu.classList.toggle('open', open);
      mobileMenu.inert = !open;
      mobileMenu.setAttribute('aria-hidden', String(!open));
      menuBtn.setAttribute('aria-expanded', String(open));
      menuBtn.setAttribute('aria-label', open ? 'fechar menu' : 'abrir menu');
      document.body.style.overflow = open ? 'hidden' : '';
      if (main) main.inert = open;
      if (footer) footer.inert = open;
      if (open) mobileMenu.querySelector('a').focus();
      else menuBtn.focus();
    };
    menuBtn.addEventListener('click', function () {
      setMenu(!mobileMenu.classList.contains('open'));
    });
    mobileMenu.addEventListener('click', function (e) {
      if (e.target.closest('a') || e.target === mobileMenu) setMenu(false);
    });
    document.addEventListener('keydown', function (e) {
      if (!mobileMenu.classList.contains('open')) return;
      if (e.key === 'Escape') setMenu(false);
      if (e.key === 'Tab') {
        var links = Array.from(mobileMenu.querySelectorAll('a'));
        var focusables = [menuBtn].concat(links);
        var first = focusables[0], last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
    window.matchMedia('(min-width: 1024px)').addEventListener('change', function (e) {
      if (e.matches && mobileMenu.classList.contains('open')) setMenu(false);
    });
  }

  /* ===== entrada no scroll (convenção em site.css: .reveal, .stagger, .reveal-words) =====
     Um observer só. O JS apenas marca .in (entrou) e, terminada a entrada, .done
     (o componente volta às próprias transições). Esconder e animar é com o CSS,
     que já ignora tudo isso com movimento pausado ou reduzido. */
  document.querySelectorAll('.reveal-words').forEach(function (el) {
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    var w = 0;
    nodes.forEach(function (node) {
      var parts = node.textContent.split(/(\s+)/);
      if (parts.length === 1 && !parts[0]) return;
      var frag = document.createDocumentFragment();
      parts.forEach(function (part) {
        if (!part) return;
        if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); return; }
        var span = document.createElement('span');
        span.className = 'rw';
        span.style.setProperty('--w', String(Math.min(w++, 14)));
        span.textContent = part;
        frag.appendChild(span);
      });
      node.parentNode.replaceChild(frag, node);
    });
  });
  var settle = function (el) {
    var steps = el.classList.contains('stagger') ? Math.min(el.children.length, 9) * 70
      : el.classList.contains('reveal-words') ? el.querySelectorAll('.rw').length * 45 : 350;
    setTimeout(function () { el.classList.add('done'); }, 900 + Math.min(steps, 700));
  };
  var pending = [];
  var reveal = function (el) {
    if (el.classList.contains('in')) return;
    el.classList.add('in');
    io.unobserve(el);
    if (!el.hasAttribute('data-draw')) settle(el);
  };
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      /* entrou na tela, ou já ficou para trás (recarregou no meio, pulou por âncora) */
      if (en.isIntersecting || en.boundingClientRect.bottom < 0) reveal(en.target);
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0 });
  document.querySelectorAll('.reveal, .stagger, .reveal-words, [data-draw]').forEach(function (el) {
    pending.push(el);
    io.observe(el);
  });
  /* rede de segurança quando a rolagem para. O observer só avisa quando o estado
     muda; um elemento pulado numa rolagem rápida (estava abaixo, passou para cima
     sem nenhum quadro na tela) não gera aviso, e a faixa de -8% embaixo nunca é
     alcançada no fim da página. Parou de rolar: tudo o que está na tela ou já
     ficou para trás entra. Primeiro lê todas as posições, depois escreve. */
  var sweepTimer = 0;
  var sweep = function () {
    var vh = window.innerHeight;
    var due = [];
    pending = pending.filter(function (el) {
      if (el.classList.contains('in')) return false;
      var r = el.getBoundingClientRect();
      if (!r.width && !r.height) return true; /* dentro de aba oculta: entra quando a aba abrir */
      if (r.top < vh) { due.push(el); return false; }
      return true;
    });
    due.forEach(reveal);
    if (!pending.length) window.removeEventListener('scroll', onScrollSettle);
  };
  var onScrollSettle = function () {
    clearTimeout(sweepTimer);
    sweepTimer = setTimeout(sweep, 120);
  };
  if (pending.length) window.addEventListener('scroll', onScrollSettle, { passive: true });

  /* ===== barra de progresso de leitura ===== */
  var prog = document.getElementById('scroll-progress');
  if (prog) {
    var progTicking = false;
    var updateProg = function () {
      progTicking = false;
      var max = document.documentElement.scrollHeight - window.innerHeight;
      prog.style.transform = 'scaleX(' + (max > 0 ? window.scrollY / max : 0) + ')';
    };
    window.addEventListener('scroll', function () {
      if (!progTicking) { progTicking = true; requestAnimationFrame(updateProg); }
    }, { passive: true });
    updateProg();
  }


  /* ===== contadores animados ===== */
  var cio = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (!en.isIntersecting) return;
      cio.unobserve(en.target);
      var el = en.target;
      var to = parseFloat(el.getAttribute('data-count-to') || '0');
      var dec = parseInt(el.getAttribute('data-decimals') || '0', 10);
      if (motionPreference.matches || document.documentElement.classList.contains('motion-paused')) { el.textContent = to.toFixed(dec); return; }
      var dur = 1400, t0 = performance.now();
      var tick = function (t) {
        var p = Math.min(1, (t - t0) / dur);
        var eased = 1 - Math.pow(1 - p, 3);
        el.textContent = (to * eased).toFixed(dec);
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }, { threshold: 0.5 });
  document.querySelectorAll('[data-count-to]').forEach(function (el) { cio.observe(el); });

  /* ===== spotlight segue o cursor nos cards .spot ===== */
  document.querySelectorAll('.spot').forEach(function (card) {
    card.addEventListener('mousemove', function (e) {
      var r = card.getBoundingClientRect();
      card.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      card.style.setProperty('--my', (e.clientY - r.top) + 'px');
    });
  });

  /* ===== banner de cookies — DESATIVADO por padrão =====
     o site hoje não usa cookies de rastreamento, então não há banner.
     no dia que adicionar analytics/pixel, ligue com UMA linha antes do site.js:
       <script>window.SHIFT_ENABLE_COOKIE_BANNER = true;</script>
     e carregue os scripts de medição apenas se window.shiftConsent() === 'all'. */
  (function () {
    if (window.SHIFT_ENABLE_COOKIE_BANNER !== true) return;
    var KEY = 'shift-consent';
    var saved = null;
    try { saved = localStorage.getItem(KEY); } catch (err) { /* storage bloqueado */ }
    window.shiftConsent = function () { return saved; };
    if (saved) return;

    var el = document.createElement('div');
    el.id = 'cookie-banner';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Aviso de cookies');
    el.innerHTML =
      '<p>A gente usa cookies só para medir o que funciona no site e melhorar sua experiência. ' +
      'Você decide: <a href="privacidade.html">política de privacidade</a>.</p>' +
      '<div class="cb-actions">' +
      '<button data-consent="all" class="btn-primary rounded-full px-6 py-2.5 text-sm font-medium">Aceitar cookies</button>' +
      '<button data-consent="essential" class="btn-ghost rounded-full px-6 py-2.5 text-sm">Só o essencial</button>' +
      '</div>';
    document.body.appendChild(el);

    function choose(v) {
      saved = v;
      try { localStorage.setItem(KEY, v); } catch (err) { /* storage bloqueado */ }
      el.remove();
      window.dispatchEvent(new CustomEvent('shift:consent', { detail: v }));
    }
    el.querySelector('[data-consent="all"]').addEventListener('click', function () { choose('all'); });
    el.querySelector('[data-consent="essential"]').addEventListener('click', function () { choose('essential'); });
  })();

  /* ===== ano do rodapé ===== */
  document.querySelectorAll('[data-year]').forEach(function (el) {
    el.textContent = new Date().getFullYear();
  });
})();

/* Reflexo no emblema da abertura. */
(() => {
  const front = document.querySelector('.front');
  const emblem = front?.querySelector('.front-mark');
  if (!emblem) return;
  const fine = matchMedia('(hover:hover) and (prefers-reduced-motion:no-preference)');
  let frame = 0;
  let x = 0;
  front.addEventListener('pointermove', event => {
    if (!fine.matches || document.documentElement.classList.contains('motion-paused')) return;
    x = event.clientX;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      emblem.style.setProperty('--light', (91 - 76 * x / innerWidth) + '%');
    });
  });
})();
