import { questions } from './questions.js';

const $ = (id) => document.getElementById(id);
let userId = localStorage.getItem('uid') || crypto.randomUUID();
localStorage.setItem('uid', userId);
let authMode = 'guest';

function runIntroAnimation() {
  const root = document.documentElement;
  const url = new URL(location.href);
  if (url.searchParams.has('intro')) {
    url.searchParams.delete('intro');
    history.replaceState({}, '', url.pathname + url.search + url.hash);
  }
  const shouldPlay = root.classList.contains('intro-pending') || sessionStorage.getItem('intervai_play_intro') === '1';
  sessionStorage.removeItem('intervai_play_intro');
  if (!shouldPlay) return;

  const overlay = $('vhtech-intro');
  if (!overlay) {
    root.classList.remove('intro-pending');
    return;
  }

  let finished = false;
  const finishIntro = () => {
    if (finished) return;
    finished = true;
    root.classList.remove('intro-pending', 'intro-playing');
  };

  $('skip-intro')?.addEventListener('click', finishIntro, { once: true });
  overlay.addEventListener('animationend', (e) => {
    if (e.target === overlay) finishIntro();
  });
  setTimeout(finishIntro, 2750);

  requestAnimationFrame(() => {
    root.classList.remove('intro-pending');
    root.classList.add('intro-playing');
  });
}

function syncCandidateBadge() {
  if (!$('candidate-badge')) return;
  const val = $('name')?.value.trim();
  $('candidate-badge').textContent = val || 'Ready for coding round';
}

function updateGauge(ok = 0, total = 0) {
  const pct = total > 0 ? Math.round((ok / total) * 100) : 0;
  const circ = 452.39;
  if ($('gauge-ring')) $('gauge-ring').style.strokeDashoffset = String(circ * (1 - pct / 100));
  if ($('gauge-score')) $('gauge-score').textContent = `${pct}%`;
  if ($('gauge-tests')) $('gauge-tests').textContent = `${ok} / ${total}`;
}

async function initAuth() {
  const isGuest = sessionStorage.getItem('intervai_guest') === '1';
  try {
    const res = await fetch('/api/auth?action=session');
    const data = await res.json();
    if (data.authenticated && data.user) {
      authMode = 'user';
      userId = data.user.id;
      if ($('name') && !$('name').value) $('name').value = data.user.name;
      syncCandidateBadge();
      if ($('account-pill')) {
        $('account-pill').textContent = data.user.name;
        $('account-pill').hidden = false;
      }
      if ($('auth-action')) $('auth-action').textContent = 'Sign out';
      loadHistory();
      return;
    }
    if (!isGuest) {
      location.replace('/login.html');
      return;
    }
  } catch {
    if (!isGuest) {
      location.replace('/login.html');
      return;
    }
  }

  authMode = 'guest';
  if ($('account-pill')) {
    $('account-pill').textContent = 'Guest';
    $('account-pill').hidden = false;
  }
  if ($('auth-action')) $('auth-action').textContent = 'Sign in';
  syncCandidateBadge();
  loadHistory();
}

$('name')?.addEventListener('input', syncCandidateBadge);
document.querySelectorAll('.mini-chip[data-pick]').forEach((chip) => {
  chip.addEventListener('click', () => {
    if (!running && $('picker')) $('picker').value = chip.dataset.pick;
  });
});

$('auth-action')?.addEventListener('click', async () => {
  if (authMode === 'user') {
    await fetch('/api/auth?action=signout', { method: 'POST' }).catch(() => {});
  }
  sessionStorage.removeItem('intervai_guest');
  location.href = '/login.html';
});

let current, clock, secondsLeft, recognition;
let speech = '', passed = 0, switches = 0, listening = false, energy = 0, running = false;

questions.forEach((q, i) => $('picker').add(new Option(`${q.title} (${q.level})`, i)));

function addLine(text, mine) {
  const p = document.createElement('p');
  p.textContent = text;
  if (mine) p.className = 'me';
  $('log').append(p);
  $('log').scrollTop = $('log').scrollHeight;
}

function speak(text) {
  addLine(text);
  const voice = new SpeechSynthesisUtterance(text);
  voice.lang = 'en-IN';
  voice.onstart = () => (energy = 1);
  speechSynthesis.speak(voice);
}

function setActive(on) {
  running = on;
  ['code', 'run', 'finish', 'mic', 'ask', 'why', 'sabotage'].forEach((id) => ($(id).disabled = !on));
  ['start', 'picker', 'start-inline'].forEach((id) => {
    if ($(id)) $(id).disabled = on;
  });
  if ($('session-status')) {
    $('session-status').textContent = on ? 'LIVE' : 'READY';
    if (on) $('session-status').dataset.live = 'true';
    else delete $('session-status').dataset.live;
  }
}

$('start-inline')?.addEventListener('click', () => $('start').click());

$('start').onclick = () => {
  current = questions[$('picker').value];
  speech = ''; passed = 0; switches = 0; secondsLeft = 20 * 60;
  $('qtitle').textContent = current.title;
  $('qtext').textContent = current.text;
  $('code').value = current.starter;
  $('log').textContent = '';
  $('result').textContent = '';
  delete $('result').dataset.state;
  if ($('session-file')) $('session-file').textContent = `${current.fn}.js · ${current.level}`;
  if ($('switches-count')) $('switches-count').textContent = '0';
  updateGauge(0, current.tests.length);
  syncCandidateBadge();
  setActive(true);
  speak(`Let's begin with ${current.title}. Tell me your approach before you code.`);
  clock = setInterval(() => {
    secondsLeft--;
    const m = Math.floor(secondsLeft / 60);
    $('timer').textContent = `${m}:${String(secondsLeft % 60).padStart(2, '0')}`;
    if (secondsLeft <= 0) finish();
  }, 1000);
};

// runs the code in a worker so an infinite loop can't freeze the page
function runTests() {
  const source = `${$('code').value}
    onmessage = (e) => {
      let ok = 0;
      for (const [args, want] of e.data) {
        try {
          if (JSON.stringify(${current.fn}(...args)) === JSON.stringify(want)) ok++;
        } catch (err) {}
      }
      postMessage(ok);
    };`;
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const worker = new Worker(url);

  return new Promise((resolve) => {
    const done = (ok, message) => {
      clearTimeout(limit);
      worker.terminate();
      URL.revokeObjectURL(url);
      passed = ok;
      $('result').textContent = message || `${ok}/${current.tests.length} tests passed`;
      $('result').dataset.state = !message && ok === current.tests.length ? 'pass' : 'fail';
      updateGauge(ok, current.tests.length);
      resolve();
    };
    const limit = setTimeout(() => done(0, 'Time limit exceeded'), 2000);
    worker.onmessage = (e) => done(e.data);
    worker.onerror = (e) => done(0, e.message);
    worker.postMessage(current.tests);
  });
}

async function send(mode) {
  const res = await fetch('/api/interview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode, userId, speech, passed, switches,
      name: $('name').value,
      question: `${current.title}: ${current.text}`,
      code: $('code').value,
      total: current.tests.length
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Server error, check Vercel logs');
  return data;
}

$('run').onclick = async () => {
  await runTests();
  if (original !== null && passed === current.tests.length) endSabotage(true);
};

$('ask').onclick = async () => {
  const said = $('say').value.trim();
  if (said) {
    speech += `\nCandidate: ${said}`;
    addLine(said, true);
    $('say').value = '';
  }
  $('ask').disabled = true;
  try {
    const { reply } = await send('chat');
    speech += `\nInterviewer: ${reply}`;
    speak(reply);
  } catch (err) {
    addLine(err.message);
  }
  $('ask').disabled = !running;
};

async function finish() {
  clearInterval(clock);
  stopMic();
  endSabotage(false);
  stopGhost();
  speech += `\nCandidate: ${$('say').value}`;
  setActive(false);
  delete $('result').dataset.state;
  $('result').textContent = 'Running final tests…';
  await runTests();
  delete $('result').dataset.state;
  $('result').textContent = 'Generating scorecard…';
  try {
    showCard(await send('score'));
    $('result').textContent = `${passed}/${current.tests.length} tests passed`;
    $('result').dataset.state = passed === current.tests.length ? 'pass' : 'fail';
    loadHistory();
  } catch (err) {
    $('result').textContent = `${err.message}. Press Finish to retry.`;
    $('result').dataset.state = 'fail';
    $('finish').disabled = false;
  }
}
$('finish').onclick = finish;

function showCard(r) {
  $('verdict').textContent = `${r.verdict}: ${r.score}/100`;
  $('summary').textContent = r.summary;
  $('bars').replaceChildren(...['correctness', 'quality', 'communication', 'problemSolving'].map((key) => {
    const label = document.createElement('label');
    const scoreVal = Number(r[key]) || 0;
    const bar = Object.assign(document.createElement('progress'), { max: 100, value: scoreVal });
    label.append(`${key === 'problemSolving' ? 'problem solving' : key} ${scoreVal}`, bar);
    return label;
  }));
  const notes = [...(r.strengths || []).map((s) => `Good: ${s}`), ...(r.fixes || []).map((s) => `Improve: ${s}`), `Tab switches: ${switches}`];
  $('notes').replaceChildren(...notes.map((text) => Object.assign(document.createElement('li'), { textContent: text })));
  $('card').showModal();
}
$('close').onclick = () => $('card').close();

async function loadHistory() {
  try {
    const rows = await (await fetch(`/api/history?userId=${userId}`)).json();
    showDna(rows);
    $('history').replaceChildren(...rows.map((r) => Object.assign(document.createElement('li'), {
      textContent: `${new Date(r.created_at).toLocaleDateString('en-IN')}, ${(r.question || 'Session').split(':')[0]}, ${r.score}/100, ${r.verdict}`
    })));
  } catch {
    $('history').textContent = 'History is not available right now.';
  }
}

function stopMic() {
  listening = false;
  recognition?.stop();
  $('mic').textContent = 'Mic on';
}

$('mic').onclick = () => {
  if (listening) return stopMic();
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) return addLine('Mic is not supported here. Use Chrome or type your answer.');
  recognition = new Recognition();
  recognition.lang = 'en-IN';
  recognition.continuous = true;
  recognition.onresult = (e) => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      $('say').value += e.results[i][0].transcript + ' ';
    }
    energy = 1;
  };
  recognition.onerror = stopMic;
  recognition.onend = () => listening && recognition.start();
  recognition.start();
  listening = true;
  $('mic').textContent = 'Mic off';
};

$('code').addEventListener('input', () => (energy = 0.6));
$('code').addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || e.shiftKey) return;
  e.preventDefault();
  e.target.setRangeText('  ', e.target.selectionStart, e.target.selectionEnd, 'end');
});
document.addEventListener('visibilitychange', () => {
  if (running && document.hidden) {
    switches++;
    if ($('switches-count')) $('switches-count').textContent = String(switches);
  }
});

// the "twin": rings that react to your typing and voice
const ctx = $('orb').getContext('2d');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
function draw(t) {
  ctx.clearRect(0, 0, 300, 220);
  ctx.lineWidth = 1.6;
  for (let ring = 0; ring < 5; ring++) {
    ctx.beginPath();
    for (let a = 0; a <= Math.PI * 2 + 0.05; a += 0.05) {
      const wobble = Math.sin(a * (3 + ring) + t / 500) * (3 + energy * 14);
      const r = 35 + ring * 13 + wobble;
      ctx.lineTo(150 + Math.cos(a) * r, 110 + Math.sin(a) * r);
    }
    ctx.strokeStyle = ring % 2 ? '#6f95ff' : '#e08253';
    ctx.globalAlpha = 1 - ring * 0.16;
    ctx.stroke();
  }
  energy *= 0.96;
  if (!calm) requestAnimationFrame(draw);
}
draw(0);
runIntroAnimation();
initAuth();

// ---- why this line ----
$('why').onclick = () => {
  const lines = $('code').value.split('\n');
  const picks = lines.map((text, i) => i).filter((i) => lines[i].trim().length > 6 && !lines[i].startsWith('function'));
  if (!picks.length) return addLine('Write some code first.');
  const i = picks[Math.floor(Math.random() * picks.length)];
  const start = lines.slice(0, i).join('\n').length + (i ? 1 : 0);
  $('code').focus();
  $('code').setSelectionRange(start, start + lines[i].length);
  const question = `Why did you write "${lines[i].trim()}"? What breaks if I remove it?`;
  speech += `\nInterviewer: ${question}`;
  speak(question);
};

// ---- sabotage round ----
let original = null, sabotageClock, sabotageStart;

function localBug(code) {
  return [['<=', '<'], ['===', '!=='], ['+ 1', '+ 2'], ['- 1', '- 0'], ['>', '>='], ['<', '<=']]
    .filter(([from]) => code.includes(from))
    .map(([from, to]) => code.replace(from, to));
}

function endSabotage(fixed) {
  if (original === null) return;
  clearInterval(sabotageClock);
  const took = Math.round((Date.now() - sabotageStart) / 1000);
  speech += `\nDebug round: ${fixed ? `bug fixed in ${took}s` : 'bug not fixed'}`;
  addLine(fixed ? `Bug fixed in ${took} seconds.` : 'Debug round over. Your original code is back.');
  if (!fixed) $('code').value = original;
  original = null;
  $('sabotage').disabled = !running;
}

$('sabotage').onclick = async () => {
  await runTests();
  if (passed !== current.tests.length) return addLine('Pass all tests first, then I will sabotage it.');
  $('sabotage').disabled = true;
  const good = $('code').value;
  let ideas = [];
  try {
    ideas.push((await send('sabotage')).code);
  } catch (err) {
    console.warn(err);
  }
  for (const bad of [...ideas, ...localBug(good)]) {
    if (!bad || !running) continue;
    $('code').value = bad;
    await runTests();
    if (passed < current.tests.length) {
      original = good;
      sabotageStart = Date.now();
      speak('I planted a bug. You have two minutes. Fix it and run the tests.');
      sabotageClock = setTimeout(() => endSabotage(false), 120000);
      return;
    }
  }
  $('code').value = good;
  passed = current.tests.length;
  $('sabotage').disabled = false;
  addLine('Could not plant a bug this time. Try again.');
};

// ---- ghost race: replay your previous attempt ----
let frames = [], ghostTimers = [], startedAt = 0;

$('start').addEventListener('click', () => {
  frames = [];
  startedAt = Date.now();
  const past = JSON.parse(localStorage.getItem(`ghost:${current.fn}`) || '[]');
  $('ghost').hidden = !past.length;
  $('ghost').textContent = 'Your last attempt is typing here…';
  ghostTimers = past.map(([at, code]) => setTimeout(() => ($('ghost').textContent = code), at));
});

$('code').addEventListener('input', () => {
  if (original !== null) return;
  const at = Date.now() - startedAt;
  if (!frames.length || at - frames.at(-1)[0] > 1500) frames.push([at, $('code').value]);
});

function stopGhost() {
  ghostTimers.forEach(clearTimeout);
  if (!frames.length) return;
  frames.push([Date.now() - startedAt, $('code').value]);
  localStorage.setItem(`ghost:${current.fn}`, JSON.stringify(frames.slice(-300)));
  frames = [];
}

// ---- paste detector ----
$('code').addEventListener('paste', (e) => {
  const size = e.clipboardData.getData('text').length;
  if (size > 40) speech += `\nNote: candidate pasted ${size} characters into the editor`;
});

// ---- skill DNA and next question ----
function showDna(rows) {
  if (!rows.length) return;
  const skills = ['correctness', 'quality', 'communication', 'problemSolving'].map((key) => ({
    key,
    value: Math.round(rows.reduce((sum, r) => sum + Number(r.report?.[key] || 0), 0) / rows.length)
  }));
  $('dna').replaceChildren(...skills.map(({ key, value }) => {
    const label = document.createElement('label');
    label.append(`${key} ${value}`, Object.assign(document.createElement('progress'), { max: 100, value }));
    return label;
  }));

  const average = skills.reduce((sum, s) => sum + s.value, 0) / skills.length;
  if ($('dna-headline')) $('dna-headline').textContent = `${Math.round(average)} / 100`;
  const level = average >= 65 ? 'Medium' : 'Easy';
  const done = rows.map((r) => (r.question || '').split(':')[0]);
  let next = questions.findIndex((q) => q.level === level && !done.includes(q.title));
  if (next < 0) next = questions.findIndex((q) => q.level === level);
  if (!running) $('picker').value = next;
  const weakest = skills.reduce((a, b) => (b.value < a.value ? b : a));
  $('dna').append(`Work on ${weakest.key}. Suggested next: ${questions[next].title}.`);
}
