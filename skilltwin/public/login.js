const $ = (id) => document.getElementById(id);

let mode = new URLSearchParams(location.search).get('mode') === 'signup' ? 'signup' : 'signin';
let googleEnabled = false;

const OAUTH_ERRORS = {
  google_not_configured: 'Google sign-in is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to your .env file.',
  google_cancelled: 'Google sign-in was cancelled. Please try again or use email.',
  google_state_invalid: 'Google sign-in session expired. Please try again.',
  google_unverified_email: 'Your Google account email is not verified.',
  google_auth_failed: 'Could not complete Google sign-in. Please try again.'
};

function showAlert(message, tone = 'error') {
  const el = $('auth-alert');
  if (!message) {
    el.hidden = true;
    el.textContent = '';
    delete el.dataset.tone;
    return;
  }
  el.hidden = false;
  el.dataset.tone = tone;
  el.textContent = message;
}

function setMode(nextMode) {
  mode = nextMode;
  const isSignup = mode === 'signup';

  $('tab-signin').classList.toggle('active', !isSignup);
  $('tab-signup').classList.toggle('active', isSignup);
  $('tab-signin').setAttribute('aria-selected', String(!isSignup));
  $('tab-signup').setAttribute('aria-selected', String(isSignup));

  $('name-group').hidden = !isSignup;
  $('pw-hint').hidden = !isSignup;
  $('auth-name').required = isSignup;
  $('auth-password').autocomplete = isSignup ? 'new-password' : 'current-password';

  $('auth-window-title').textContent = isSignup ? 'intervai-create-account' : 'intervai-sign-in';
  $('auth-heading').textContent = isSignup ? 'Create your account' : 'Welcome back';
  $('auth-sub').textContent = isSignup
    ? 'Start practicing with IntervAI and save your Skill DNA across sessions.'
    : 'Sign in to continue your IntervAI practice and track your Skill DNA.';
  $('google-btn-label').textContent = isSignup ? 'Sign up with Google' : 'Sign in with Google';
  $('auth-submit').textContent = isSignup ? 'Create IntervAI account' : 'Sign in to IntervAI';
  $('switch-prompt').textContent = isSignup ? 'Already have an account?' : 'New to IntervAI?';
  $('switch-mode').textContent = isSignup ? 'Sign in' : 'Create an account';
  showAlert('');
}

$('tab-signin').onclick = () => setMode('signin');
$('tab-signup').onclick = () => setMode('signup');
$('switch-mode').onclick = () => setMode(mode === 'signin' ? 'signup' : 'signin');

$('toggle-pw').onclick = () => {
  const input = $('auth-password');
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  $('toggle-pw').textContent = show ? 'Hide' : 'Show';
  $('toggle-pw').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
};

$('google-btn').onclick = () => {
  if (!googleEnabled) {
    showAlert(
      `Google OAuth needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env (redirect URI: ${location.origin}/api/auth?action=google_callback).`,
      'info'
    );
    return;
  }
  location.href = '/api/auth?action=google';
};

$('guest-btn').onclick = () => {
  sessionStorage.setItem('intervai_guest', '1');
  location.href = '/';
};

$('auth-form').onsubmit = async (e) => {
  e.preventDefault();
  showAlert('');

  const name = $('auth-name').value.trim();
  const email = $('auth-email').value.trim();
  const password = $('auth-password').value;

  if (mode === 'signup' && name.length < 2) {
    return showAlert('Please enter your full name (at least 2 characters).');
  }
  if (!email) {
    return showAlert('Please enter your email address.');
  }
  if (mode === 'signup' && password.length < 8) {
    return showAlert('Password must be at least 8 characters.');
  }

  $('auth-submit').disabled = true;
  try {
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: mode, name, email, password })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Authentication failed.');
    }
    sessionStorage.removeItem('intervai_guest');
    sessionStorage.setItem('intervai_play_intro', '1');
    location.href = '/';
  } catch (err) {
    showAlert(err.message);
  } finally {
    $('auth-submit').disabled = false;
  }
};

// Interactive crystalline emblem tilt + click shatter pulse
const stage = $('stage');
const emblemBox = $('emblemBox');
const vhSvg = $('vhSvg');
const cursorLight = $('cursorLight');

window.addEventListener('pointermove', (e) => {
  const w = window.innerWidth || 1;
  const h = window.innerHeight || 1;
  const normX = (e.clientX / w) * 2 - 1;
  const normY = (e.clientY / h) * 2 - 1;
  emblemBox.style.transform = `rotateX(${(-normY * 9).toFixed(2)}deg) rotateY(${(normX * 11).toFixed(2)}deg)`;

  const rect = vhSvg.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    const cx = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const cy = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
    cursorLight.setAttribute('cx', `${cx.toFixed(1)}%`);
    cursorLight.setAttribute('cy', `${cy.toFixed(1)}%`);
  }
});

window.addEventListener('pointerleave', () => {
  emblemBox.style.transform = 'rotateX(0deg) rotateY(0deg)';
});

emblemBox.addEventListener('click', () => {
  stage.classList.add('shattered');
  setTimeout(() => {
    stage.classList.remove('shattered');
    stage.classList.add('flare-active');
    setTimeout(() => stage.classList.remove('flare-active'), 900);
  }, 380);
});

setMode(mode);

const oauthError = new URLSearchParams(location.search).get('error');
if (oauthError && OAUTH_ERRORS[oauthError]) {
  showAlert(OAUTH_ERRORS[oauthError]);
}

fetch('/api/auth?action=session')
  .then((r) => r.json())
  .then((data) => {
    googleEnabled = Boolean(data.googleEnabled);
    if (data.authenticated) {
      location.replace('/');
    }
  })
  .catch(() => {});
