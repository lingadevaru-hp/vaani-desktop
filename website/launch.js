const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const nav = $('nav');
const menu = $('.menu');
const overview = $('#overview');
const how = $('#how');
const walk = $('.walk');
const steps = $$('.steps button');
const scene = $('.scene');
const dialog = $('dialog');
const player = scene.cloneNode(true);
$('#player').append(player);

const desktopLinux = /Linux/i.test(navigator.userAgent) && !/Android|CrOS/i.test(navigator.userAgent);
const shortcut = desktopLinux ? 'Ctrl + /' : 'Right Alt';
$$('[data-shortcut]').forEach(label => { label.textContent = shortcut; });

// Prefer the same release feed as the desktop updater. Keep the public download
// page as the fallback for missing builds, blocked cross-origin reads or no JS.
async function resolveDownloads() {
  const feed = new URL('https://vaani.lingadevaru.net/updates/latest.json');
  try {
    const response = await fetch(feed, {credentials: 'omit', referrerPolicy: 'no-referrer'});
    if (!response.ok) return;
    const {platforms} = await response.json();
    for (const [os, format] of [['linux', 'appimage'], ['windows', 'nsis']]) {
      const target = os + '-x86_64';
      const asset = platforms?.[target + '-' + format] ?? platforms?.[target];
      if (typeof asset?.url !== 'string' || !URL.canParse(asset.url, feed)) continue;
      const url = new URL(asset.url, feed);
      const extension = os === 'linux' ? '.appimage' : '.exe';
      const path = url.pathname.toLowerCase();
      if (url.origin !== feed.origin || url.username || url.password ||
          !(path.endsWith(extension) || path === '/download/' + os)) continue;
      $$('[data-platform="' + os + '"]').forEach(link => { link.href = url.href; });
    }
  } catch {
    // The two platform links still work without the optional feed.
  }
}
resolveDownloads();

function openMenu(open) {
  menu.setAttribute('aria-expanded', String(open));
  nav.classList.toggle('open', open);
}
menu.onclick = () => openMenu(!nav.classList.contains('open'));
document.addEventListener('click', event => {
  if (!menu.contains(event.target)) openMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && nav.classList.contains('open')) {
    openMenu(false);
    menu.focus();
  }
});

const examples = [
  ['en', 'Um hey can we meet at five today actually make that six', 'Hey, can we meet at 6 today?'],
  ['kn', 'ಅಂ ಇವತ್ತು ಸಂಜೆ ಐದು ಗಂಟೆಗೆ ಭೇಟಿಯಾಗೋಣ ಇಲ್ಲ ಆರು ಗಂಟೆಗೆ', 'ಇವತ್ತು ಸಂಜೆ ಆರು ಗಂಟೆಗೆ ಭೇಟಿಯಾಗೋಣ.'],
  ['hi', 'अच्छा आज शाम पाँच बजे मिलते हैं नहीं छह बजे', 'आज शाम छह बजे मिलते हैं।'],
  ['hi-Latn', 'Yaar aaj five baje milte hain actually six karte hain', 'Yaar, aaj 6 baje milte hain.']
];
const tabs = $$('.tabs button');
tabs.forEach((button, index) => {
  button.onclick = () => {
    const [language, speech, message] = examples[index];
    tabs.forEach(tab => tab.setAttribute('aria-pressed', String(tab === button)));
    $$('.examples p').forEach((p, i) => {
      p.lang = language;
      p.textContent = i ? message : speech;
    });
  };
});

// One illustrative sequence shared by the scroll story and the timed demo.
const speech = 'Hey Priya um can we move the design review to three actually four pm tomorrow';
const polished = 'Hi Priya,\n\nCan we move the design review to 4 pm tomorrow?';
function showStage(root, stage, phrase = speech) {
  root.dataset.stage = stage;
  root.querySelector('.message span').textContent = stage === 2 ? polished : '';
  root.querySelector('.heard span').textContent = [
    'Hold ' + shortcut + ' to speak', phrase || 'Listening…', 'Text inserted'
  ][stage];
}
let selected = -1;
function selectStep(index) {
  if (index === selected) return;
  selected = index;
  steps.forEach((btn, i) => btn.setAttribute('aria-pressed', String(index === i)));
  showStage(scene, index);
}
steps.forEach((step, index) => {
  step.onclick = () => {
    const distance = how.clientHeight - walk.offsetHeight;
    if (distance > 0) {
      const top = how.offsetTop - $('header').offsetHeight + distance * (index + .5) / 3;
      window.scrollTo({top, behavior: 'instant'});
    }
    selectStep(index);
  };
});

const toggle = $('#toggle');
const seek = $('input');
let playing = false;
let elapsed = 0;
let from = 0;
let frame;
let lastCue;
function playbackButton(button, active, action) {
  button.querySelector('use').setAttribute('href', active ? '#pause' : '#play');
  button.setAttribute('aria-label', (active ? 'Pause ' : 'Play ') + action);
}
function cue(seconds) {
  elapsed = Math.min(12, Math.max(0, seconds));
  seek.value = elapsed;
  const stage = elapsed < 2 ? 0 : elapsed < 8.2 ? 1 : 2;
  const words = Math.max(0, Math.ceil((elapsed - 2) * 2.7));
  const id = stage + '-' + words;
  if (id === lastCue) return;
  lastCue = id;
  showStage(player, stage, speech.split(' ').slice(0, words).join(' '));
  $('time').textContent = '0:' + String(Math.floor(elapsed)).padStart(2,'0') + ' / 0:12';
}
function tick(now) {
  cue((now - from) / 1000);
  if (elapsed >= 12) setPlaying(false);
  else frame = requestAnimationFrame(tick);
}
function setPlaying(active) {
  cancelAnimationFrame(frame);
  playing = active;
  playbackButton(toggle, active, 'demo');
  if (active) {
    if (elapsed >= 12) cue(0);
    from = performance.now() - elapsed * 1000;
    frame = requestAnimationFrame(tick);
  }
}
toggle.onclick = () => setPlaying(!playing);
seek.oninput = () => {
  cue(Number(seek.value));
  from = performance.now() - elapsed * 1000;
};
$$('[data-demo]').forEach(btn => {
  btn.onclick = () => {
    dialog.showModal();
    cue(0);
    setPlaying(true);
    scheduleWave();
  };
});
$('#close-demo').onclick = () => dialog.close();
dialog.addEventListener('click', event => {
  const rect = dialog.getBoundingClientRect();
  if (event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right ||
    event.clientY < rect.top || event.clientY > rect.bottom)) dialog.close();
});
dialog.onclose = () => {
  setPlaying(false);
  scheduleWave();
};

// A single low-frequency canvas pass draws multiple families of sound curves.
const canvas = $('canvas');
const ctx = canvas.getContext('2d');
const motion = $('#motion');
let paused = reduced.matches;
let visible = true;
let phase = 0;
let offset = 0;
let lastPaint = 0;
let animation;
let width, height, spectrum;
const bars = [5,10,17,8,20,32,15,10,22,35,25,16,28,38,24,13,16,28,18,10,21,15,7,11,5];
bars.forEach((height, i) => {
  const bar = document.createElement('i');
  bar.style.cssText = '--bar:'+height+'px;--delay:-'+(i * .31 % 1.7)+'s;--color:hsl('+(184 + i * 4.2)+' 100% 74%)';
  $('.meter').append(bar);
});
function sizeWave() {
  const ratio = Math.min(devicePixelRatio || 1, 1.8);
  width = canvas.clientWidth;
  height = canvas.clientHeight;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  if (!ctx) return;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  spectrum = ctx.createLinearGradient(0, 0, width, 0);
  ['#30bcff','#1878ff','#313bff','#6c4bff','#9352ff','#cf74ff','#ff92d1']
    .forEach((color, i) => spectrum.addColorStop(i / 6, color));
  paint();
}
function paint() {
  if (!ctx) return;
  ctx.clearRect(0,0,width,height);
  const a = Math.sin(phase + offset * 3.1);
  const b = Math.cos(phase * .83 + offset * 3.6);
  const amp = Math.min(height * .48,width * .235);
  ctx.save();
  ctx.translate(0,height / 2);
  ctx.strokeStyle = spectrum;
  function bundle(count, opacity, draw) {
    for (let i = 0; i <= count; i++) {
      const t = i/count;
      ctx.globalAlpha = opacity * (.36 + .64 * Math.sin(Math.PI * t));
      ctx.lineWidth = i === 0 || i === count ? 1.3 : .86;
      ctx.beginPath();
      draw(t);
      ctx.stroke();
    }
  }
  function move(x,y) {ctx.moveTo(width*x,amp*y);}
  function curve(x,y,u,v,z,w) {ctx.bezierCurveTo(width*x,amp*y,width*u,amp*v,width*z,amp*w);}
  bundle(72,.59,t => {
    move(-.04,-.18 + .92*t);
    curve(.12,1.15-t*.92, .135,-1.49+t*1.4+a*.19, .302,-.47+t*.87);
    curve(.38,.006+t*.62-a*.09, .42,.15-t*.43, .5,0);
    curve(.642,-.266+t*.763, .66,-1.12+t*1.6+b*.18, .79,-.26+t*.86);
    curve(.905,.50+t*.206-b*.16, .962,.07-t*.92, 1.07,-.5+t*.9);
  });
  bundle(45,.47,t => {
    move(-.05,.37-t*1.16);
    curve(.122,-1.13+t*1.14, .186,1.45-t*1.12+b*.23, .326,.35-t*.81);
    curve(.4,-.23-t*.647-b*.12, .46,.12+t*.08, .51,0);
    curve(.635,-.30-t*.2, .71,1.56-t*2.32+a*.18, .857,.01-t*.67);
    curve(.95,-.971+t*.374-a*.114, .982,-.95+t*1.75, 1.06,.11+t*.6);
  });
  bundle(21,.16,t => {
    move(-.08,.08+t*.88);
    curve(.125,.2-t*2, .22,1.93-t*1.4, .4,.07+t*.08);
    curve(.52,-1.17+t*1.067, .67,-1.38+t*.84, .78,-.32+t*1.04);
    curve(.86,.45+t*1.185, .93,.6-t*1.2, 1.07,-.7+t*.35);
  });
  ctx.restore();
}
function animate(now) {
  if (now - lastPaint > 32) {
    phase += Math.min(70, now - lastPaint) * .00095;
    lastPaint = now;
    paint();
  }
  animation = requestAnimationFrame(animate);
}
function scheduleWave() {
  cancelAnimationFrame(animation);
  const active = !paused && visible && !document.hidden && !dialog.open;
  overview.classList.toggle('paused', !active);
  playbackButton(motion, !paused, 'animation');
  if (active && ctx) animation = requestAnimationFrame(animate);
}
motion.onclick = () => {
  paused = !paused;
  scheduleWave();
};
reduced.onchange = () => {
  paused = reduced.matches;
  scheduleWave();
  syncScroll();
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) setPlaying(false);
  scheduleWave();
});
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  scheduleWave();
}).observe(overview);
new ResizeObserver(sizeWave).observe(canvas);

const links = $$('nav a');
const sections = links.map(link => $(link.hash));
let current;
function syncScroll() {
  const y = window.scrollY + $('header').offsetHeight;
  offset = Math.min(1, scrollY / overview.offsetHeight);
  const distance = how.clientHeight - walk.offsetHeight;
  if (distance > 0) {
    const progress = (y - how.offsetTop) / distance;
    selectStep(Math.min(2, Math.max(0, Math.floor(progress * 3))));
  } else if (selected === -1) selectStep(0);
  const index = sections.reduce((prev, section, i) =>
    section.offsetTop <= y + innerHeight * .22 ? i : prev, 0);
  if (current !== index) {
    current = index;
    links.forEach((link, i) => {
      if (i === index) link.setAttribute('aria-current','location');
      else link.removeAttribute('aria-current');
    });
  }
}
window.addEventListener('scroll', syncScroll, {passive:true});
window.addEventListener('resize', syncScroll);
syncScroll();
scheduleWave();
