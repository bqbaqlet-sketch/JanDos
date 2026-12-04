import { pathUrl } from './pet-data.js';

export async function getJanDosAccount() {
  try {
    const response = await fetch(pathUrl('api/session'), { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    const info = response.ok ? await response.json() : null;
    return info && Object.hasOwn(info, 'user') ? info : null;
  } catch { return null; }
}

const escapeText = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c]);

async function submit(endpoint, body) {
  const response = await fetch(pathUrl('api/session/' + endpoint), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(9000),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result;
}

let googleScript;
function googleLibrary() {
  if (globalThis.google?.accounts?.id) return Promise.resolve(globalThis.google.accounts.id);
  if (!googleScript) {
    googleScript = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      const fail = () => {
        script.remove();
        googleScript = null;
        reject(Error('Google library unavailable'));
      };
      const wait = setTimeout(fail, 10000);
      script.onload = () => {
        clearTimeout(wait);
        if (globalThis.google?.accounts?.id) resolve(globalThis.google.accounts.id);
        else fail();
      };
      script.onerror = () => { clearTimeout(wait); fail(); };
      document.head.append(script);
    });
  }
  return googleScript;
}

export function mountJanDosAccount(host, language, user, updateUser, googleClientId) {
  const t = (ru, kk, en) => ({ ru, kk, en })[language] || ru;
  const section = document.createElement('section');
  section.className = 'pet-page jan-account';
  host.replaceChildren(section);

  function showProfile(account, accessCode) {
    section.innerHTML = `<div class="pet-panel">
      <h1>${t('Профиль JanDos', 'JanDos профилі', 'JanDos profile')}</h1>
      <p>${escapeText(account.name)}</p>
      ${accessCode ? `<div class="jan-access"><strong>${t('Ваш ключ входа', 'Кіру кілтіңіз', 'Your sign-in key')}</strong>
        <code id="jan-new-code">${escapeText(accessCode)}</code>
        <p>${t('Сохраните ключ. Он понадобится, чтобы войти на другом устройстве.', 'Кілтті сақтап қойыңыз. Ол басқа құрылғыдан кіру үшін қажет.', 'Save this key to sign in on another device.')}</p>
        <button id="jan-copy-code" type="button" class="btn line">${t('Копировать ключ', 'Кілтті көшіру', 'Copy key')}</button></div>` : ''}
      <div class="pet-actions">
        <a class="btn" href="#/izdeu/mine">${t('Мои объявления', 'Менің хабарландыруларым', 'My notices')}</a>
        <button id="jan-sign-out" type="button" class="btn line">${t('Выйти', 'Шығу', 'Sign out')}</button>
      </div>
      <p class="pet-status" role="status"></p>
    </div>`;
    const copy = section.querySelector('#jan-copy-code');
    if (copy) copy.onclick = async () => {
      const status = section.querySelector('[role=status]');
      try {
        await navigator.clipboard.writeText(accessCode);
        status.textContent = t('Ключ скопирован.', 'Кілт көшірілді.', 'Key copied.');
      } catch { status.textContent = t('Выделите и скопируйте ключ вручную.', 'Кілтті қолмен көшіріңіз.', 'Select and copy the key manually.'); }
    };
    section.querySelector('#jan-sign-out').onclick = async event => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await submit('logout', {});
        updateUser(null);
        showForm(false);
      } catch {
        button.disabled = false;
        section.querySelector('[role=status]').textContent = t('Выход не выполнен. Повторите попытку.', 'Шығу орындалмады. Қайталап көріңіз.', 'Could not sign out. Try again.');
      }
    };
  }

  function showForm(register) {
    section.innerHTML = `<form class="pet-panel">
      <h1>${register ? t('Создать профиль', 'Профиль жасау', 'Create profile') : t('Вход в JanDos', 'JanDos-қа кіру', 'Sign in to JanDos')}</h1>
      ${!register && googleClientId ? `<div class="jan-google">
        <div id="jan-google-signin"></div>
        <p id="jan-google-status" class="pet-status" role="status"></p>
      </div>` : ''}
      <p class="muted">${register
        ? t('Выберите имя. JanDos создаст ключ для входа.', 'Есім таңдаңыз. JanDos кіру кілтін жасайды.', 'Choose a name. JanDos will generate your sign-in key.')
        : t('Введите имя профиля и сохранённый ключ.', 'Профиль есімін және сақталған кілтті енгізіңіз.', 'Enter your profile name and saved key.')}</p>
      <label for="jan-name">${t('Имя профиля', 'Профиль есімі', 'Profile name')}</label>
      <input id="jan-name" name="name" autocomplete="username" required minlength="3" maxlength="24">
      ${register ? `<p class="muted">${t('От 3 до 24 символов. Подойдут буквы, цифры, дефис и подчёркивание.', '3–24 таңба. Әріптер, сандар, дефис пен астын сызу таңбасын қолданыңыз.', '3–24 letters, numbers, hyphens or underscores.')}</p>` :
        `<label for="jan-code">${t('Ключ входа', 'Кіру кілті', 'Sign-in key')}</label>
        <input id="jan-code" name="code" type="password" autocomplete="current-password" required maxlength="65">`}
      <div class="pet-actions">
        <button type="submit" class="btn">${register ? t('Создать', 'Жасау', 'Create') : t('Войти', 'Кіру', 'Sign in')}</button>
        <button id="jan-switch" type="button" class="pet-text-link">
          ${register ? t('У меня уже есть профиль', 'Профилім бар', 'I have a profile') : t('Создать профиль', 'Профиль жасау', 'Create a profile')}
        </button>
      </div>
      <p class="pet-status" role="status"></p>
    </form>`;
    const googleButton = section.querySelector('#jan-google-signin');
    if (googleButton) void showGoogleButton(googleButton, section.querySelector('#jan-google-status'));
    section.querySelector('#jan-switch').onclick = () => showForm(!register);
    section.querySelector('form').onsubmit = async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = Object.fromEntries(new FormData(form));
      const controls = Array.from(form.elements);
      for (const node of controls) node.disabled = true;
      const status = form.querySelector(':scope > [role=status]');
      try {
        const result = await submit(register ? 'register' : 'login', data);
        updateUser(result.user);
        showProfile(result.user, result.accessCode);
      } catch (error) {
        const messages = {
          invalid_name: t('Укажите имя из 3–24 букв, цифр, дефисов или знаков подчёркивания.', '3–24 таңбадан тұратын есім енгізіңіз.', 'Enter 3–24 letters, numbers, hyphens or underscores.'),
          name_taken: t('Это имя уже занято.', 'Бұл есім бос емес.', 'That name is taken.'),
          invalid_credentials: t('Проверьте имя и ключ.', 'Есім мен кілтті тексеріңіз.', 'Check the profile name and key.'),
        };
        status.textContent = messages[error.message] || t('Вход временно недоступен. Повторите попытку.', 'Кіру уақытша қолжетімсіз. Қайталап көріңіз.', 'Sign-in is unavailable. Try again.');
      } finally { for (const node of controls) node.disabled = false; }
    };
  }

  async function showGoogleButton(button, status) {
    try {
      const provider = await googleLibrary();
      if (!button.isConnected) return;
      const { nonce } = await submit('google/challenge', {});
      if (!button.isConnected) return;
      provider.initialize({
        client_id: googleClientId, nonce, ux_mode: 'popup',
        callback: async ({ credential }) => {
          if (!button.isConnected || !credential) return;
          try {
            const result = await submit('google/credential', { credential, nonce });
            if (!button.isConnected) return;
            updateUser(result.user);
            showProfile(result.user);
          } catch (error) {
            if (!button.isConnected) return;
            status.textContent = error.message === 'google_expired'
              ? t('Время входа истекло. Нажмите кнопку ещё раз.', 'Кіру мерзімі өтті. Түймені қайта басыңыз.', 'Sign-in expired. Click the button again.')
              : t('Не удалось войти через Google. Повторите попытку.', 'Google арқылы кіру орындалмады. Қайталап көріңіз.', 'Google sign-in failed. Please try again.');
            button.replaceChildren();
            void showGoogleButton(button, status);
          }
        },
      });
      provider.renderButton(button, { type: 'standard', size: 'large', text: 'signin_with', theme: 'outline', locale: language });
    } catch {
      if (button.isConnected) status.textContent = t(
        'Google-вход не загрузился. Обновите страницу или войдите по ключу.',
        'Google арқылы кіру жүктелмеді. Бетті жаңартыңыз немесе кілтпен кіріңіз.',
        'Google sign-in did not load. Refresh the page or sign in with your key.',
      );
    }
  }

  if (user) showProfile(user);
  else showForm(false);
}
