import {
  CENTER, MODEL, pathUrl, mapPoint, exactText, petCatalog, publishNotice, removeNotice,
  isMyNotice, photoGps, currentPoint, streetAt, compressPhoto, asBase64, photoVector,
  similarity, distanceKm, openDirections,
} from './pet-data.js';

const tr = language => (ru, kk, en) => ({ ru, kk, en })[language] || ru;
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const labelForKind = (kind, t) => kind === 'lost'
  ? t('Пропал', 'Жоғалды', 'Lost') : t('Найден', 'Табылды', 'Found');
const labelForSpecies = (species, t) => ({
  dog: t('Собака', 'Ит', 'Dog'), cat: t('Кошка', 'Мысық', 'Cat'), other: t('Другое животное', 'Басқа жануар', 'Other animal'),
})[species] || '';
const placeText = (notice, t) => notice.place || (notice.demo
  ? t('Кызылорда · учебная точка', 'Қызылорда · оқу нүктесі', 'Kyzylorda · demo location')
  : notice.point.lat.toFixed(3) + ', ' + notice.point.lng.toFixed(3));
const deviceError = t => t('Телефон не передал координаты. Поставьте точку на карте.', 'Телефон координаттарды бермеді. Картадан орын таңдаңыз.', 'Location is unavailable. Choose a point on the map.');
const imageError = t => t('Не удалось открыть фото. Попробуйте JPG, PNG или WebP до 22 МБ.', 'Фото ашылмады. 22 МБ-қа дейінгі JPG, PNG немесе WebP қолданып көріңіз.', 'Could not open the photo. Try JPG, PNG or WebP under 22 MB.');
const modelError = t => t('Модель не загрузилась. Проверьте подключение и повторите попытку.', 'Модель жүктелмеді. Байланысты тексеріп, қайталап көріңіз.', 'The model could not load. Check your connection and try again.');

function initMap(element, point, zoom, t) {
  if (!globalThis.L) {
    element.textContent = t('Карта не загрузилась.', 'Карта жүктелмеді.', 'Map unavailable.');
    return null;
  }
  const map = L.map(element, { scrollWheelZoom: false }).setView([point.lat, point.lng], zoom);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  return map;
}

function markerIcon(kind) {
  return L.divIcon({
    className: 'pin-wrap', html: '<span class="city-pin ' + kind + '"></span>',
    iconSize: [30, 37], iconAnchor: [15, 34], popupAnchor: [0, -34],
  });
}

function pointButton(text, href = '#/map') {
  return '<a class="pet-text-link" href="' + esc(href) + '">' + esc(text) + '</a>';
}

function profileCard(notice, t, score) {
  const match = Number.isFinite(score) ? '<span class="pet-chip match">'
    + (score >= 0.62 ? t('Высокое сходство', 'Ұқсастығы жоғары', 'High similarity')
      : score >= 0.46 ? t('Похожее фото', 'Ұқсас фото', 'Similar photo') : t('Слабое сходство', 'Ұқсастығы төмен', 'Low similarity')) + '</span>' : '';
  return `<article class="pet-item">
    <div class="pet-item-image"><img src="${esc(pathUrl(notice.image))}" alt="${esc(notice.title)}" loading="lazy">
    <span class="pet-chip pet-${esc(notice.kind)}">${labelForKind(notice.kind, t)}</span></div>
    <div class="pet-item-body">
      <div class="pet-item-meta">${esc(labelForSpecies(notice.species, t))}${notice.demo ? ' · ' + t('Учебное', 'Оқу мысалы', 'Demo') : ''}</div>
      <h3>${esc(notice.title)}</h3>
      <p class="pet-address">${esc(placeText(notice, t))}</p>
      ${notice.note ? '<p class="pet-item-note">' + esc(notice.note) + '</p>' : ''}
      <div class="pet-item-actions">${match}${pointButton(t('На карте', 'Картада', 'On map'), '#/map/' + notice.id)}
        ${notice.mine || isMyNotice(notice.id) ? '<button type="button" class="pet-text-link pet-delete" data-delete="' + esc(notice.id) + '">' + t('Удалить', 'Жою', 'Delete') + '</button>' : ''}
      </div>
    </div>
  </article>`;
}

function fileDrop(id, t) {
  return `<label class="pet-drop" for="${id}">
    <input id="${id}" type="file" accept="image/jpeg,image/png,image/webp,image/*">
    <span class="pet-upload-symbol" aria-hidden="true">+</span>
    <span><strong>${t('Выбрать фото', 'Фото таңдау', 'Choose a photo')}</strong>
    <small>${t('JPG, PNG или WebP', 'JPG, PNG немесе WebP', 'JPG, PNG or WebP')}</small></span>
  </label>`;
}

export function mountPetSearch(host, language, onlyMine, hasAccount) {
  const t = tr(language);
  const section = document.createElement('section');
  section.className = 'pet-page';
  host.replaceChildren(section);
  section.innerHTML = `
    <header class="pet-hero">
      <div class="pet-hero-copy">
        <h1>${t('Найдите питомца по фото', 'Үй жануарын фотодан табыңыз', 'Find a pet by photo')}</h1>
        <p>${t('Сравните фото с объявлениями о пропаже и находке или добавьте своё.', 'Фотоны жоғалған және табылған жануарлар хабарландыруларымен салыстырыңыз немесе өз хабарландыруыңызды қосыңыз.', 'Compare a photo with lost and found notices or add your own.')}</p>
        <a class="pet-hero-link" href="#/map">${t('Открыть карту Кызылорды', 'Қызылорда картасын ашу', 'Open the Kyzylorda map')}</a>
      </div>
      <div class="pet-hero-media"><img src="${pathUrl('data/dogs/dog-5.jpg')}" alt="" fetchpriority="high"></div>
    </header>
    <div class="pet-tabs" aria-label="${t('Действия с объявлениями', 'Хабарландыру әрекеттері', 'Notice actions')}">
      <button type="button" class="pet-tab" data-action="search" aria-pressed="true">${t('Поиск по фото', 'Фото арқылы іздеу', 'Search by photo')}</button>
      <button type="button" class="pet-tab" data-action="post" aria-pressed="false">${t('Опубликовать', 'Жариялау', 'Post a notice')}</button>
    </div>
    <div id="pet-search" class="pet-panel">
      <div class="pet-search-layout">
        <div>
          <h2>${t('Загрузите снимок', 'Фото жүктеңіз', 'Upload a photo')}</h2>
          <p class="muted">${t('Лучше всего подходит чёткий кадр, на котором хорошо видно животное.', 'Жануар анық көрінетін фото қолайлы.', 'Choose a clear photo that shows the animal well.')}</p>
          ${fileDrop('pet-query', t)}
        </div>
        <div class="pet-search-controls">
          <label for="pet-search-kind">${t('Искать среди', 'Іздеу санаты', 'Search in')}</label>
          <select id="pet-search-kind">
            <option value="all">${t('Всех объявлений', 'Барлық хабарландыру', 'All notices')}</option>
            <option value="lost">${t('Пропавших животных', 'Жоғалған жануарлар', 'Lost pets')}</option>
            <option value="found">${t('Найденных животных', 'Табылған жануарлар', 'Found pets')}</option>
          </select>
          <button type="button" class="btn" id="pet-run" disabled>${t('Найти похожие', 'Ұқсасын табу', 'Find matches')}</button>
          <button type="button" class="btn line" id="pet-example">${t('Попробовать пример', 'Мысалды көру', 'Try an example')}</button>
        </div>
      </div>
      <p class="pet-status" id="pet-search-status" role="status"></p>
      <div id="pet-results" class="pet-results" hidden>
        <div class="pet-results-heading"><img id="pet-query-preview" alt="${t('Фото для поиска', 'Іздеу фотосы', 'Search photo')}"><div>
          <h2>${t('Похожие объявления', 'Ұқсас хабарландырулар', 'Similar notices')}</h2>
          <p class="muted">${t('Сверьте окрас, приметы и место на карте.', 'Түсін, белгілерін және картадағы орнын салыстырыңыз.', 'Compare markings and check the location on the map.')}</p></div></div>
        <div id="pet-matches" class="pet-grid"></div>
      </div>
    </div>
    <div id="pet-post" class="pet-panel" hidden>
      ${hasAccount ? '' : `<h2>${t('Опубликовать объявление', 'Хабарландыру жариялау', 'Post a notice')}</h2>
        <p class="muted">${t('Войдите, чтобы добавить фото и управлять своим объявлением.', 'Фото қосу және хабарландыруды басқару үшін кіріңіз.', 'Sign in to add a photo and manage your notice.')}</p>
        <a class="btn" href="#/login">${t('Войти в JanDos', 'JanDos-қа кіру', 'Sign in to JanDos')}</a>`}
      <form id="pet-post-form"${hasAccount ? '' : ' hidden'}>
        <h2>${t('Новое объявление', 'Жаңа хабарландыру', 'New notice')}</h2>
        <div class="pet-post-fields">
          <div><label for="pet-post-kind">${t('Что случилось?', 'Не болды?', 'What happened?')}</label>
            <select id="pet-post-kind"><option value="lost">${t('Питомец пропал', 'Жануар жоғалды', 'Pet is missing')}</option><option value="found">${t('Питомец найден', 'Жануар табылды', 'Pet was found')}</option></select></div>
          <div><label for="pet-species">${t('Вид животного', 'Жануар түрі', 'Animal type')}</label>
            <select id="pet-species"><option value="dog">${labelForSpecies('dog', t)}</option><option value="cat">${labelForSpecies('cat', t)}</option><option value="other">${labelForSpecies('other', t)}</option></select></div>
          <div><label for="pet-title">${t('Кличка или краткое название', 'Жануар аты немесе қысқаша тақырып', 'Name or short title')}</label><input id="pet-title" required maxlength="64"></div>
          <div><label for="pet-note">${t('Приметы', 'Ерекше белгілері', 'Markings')}</label><input id="pet-note" maxlength="240" placeholder="${t('Например, белое пятно на груди', 'Мысалы, кеудесінде ақ дақ', 'For example, a white patch on its chest')}"></div>
        </div>
        ${fileDrop('pet-photo', t)}
        <img id="pet-post-preview" class="pet-post-preview" alt="${t('Фото объявления', 'Хабарландыру фотосы', 'Notice photo')}" hidden>
        <p class="pet-status" id="pet-photo-status" role="status"></p>
        <div class="pet-location">
          <h3>${t('Где сделано фото?', 'Фото қай жерде түсірілді?', 'Where was the photo taken?')}</h3>
          <p id="pet-location-status" class="muted" role="status">${t('Поищем координаты в самом файле после загрузки.', 'Фото жүктелген соң файлдан GPS іздейміз.', 'We’ll check the file for GPS information.')}</p>
          <div class="pet-actions">
            <button id="pet-use-location" type="button" class="btn line">${t('Фото сделано здесь', 'Фото осы жерде түсірілген', 'Photo was taken here')}</button>
            <button id="pet-pick-location" type="button" class="btn line" aria-expanded="false">${t('Указать на карте', 'Картада көрсету', 'Pick on the map')}</button>
          </div>
          <div id="pet-pick-map" class="pet-mini-map" hidden></div>
          <p class="muted pet-location-note">${t('Фото и приблизительная точка будут видны всем посетителям. Исходные GPS-данные удаляются из публикуемой копии.', 'Фото мен жуық орын барлық келушілерге көрінеді. Жарияланатын фотодан бастапқы GPS деректері жойылады.', 'All visitors can see the photo and approximate location. Original GPS metadata is removed from the published photo.')}</p>
        </div>
        <button id="pet-post-button" class="btn" type="submit" disabled>${t('Опубликовать объявление', 'Хабарландыру жариялау', 'Publish notice')}</button>
        <p class="pet-status" id="pet-post-status" role="status"></p>
      </form>
    </div>
    <section class="pet-board"><div class="pet-board-heading">
      <h2>${onlyMine ? t('Мои объявления', 'Менің хабарландыруларым', 'My notices') : t('Объявления', 'Хабарландырулар', 'Notices')}</h2>
      ${onlyMine ? pointButton(t('Все объявления', 'Барлық хабарландыру', 'All notices'), '#/izdeu') : ''}
      <span id="pet-board-status" class="muted" role="status"></span>
    </div><div id="pet-board-list" class="pet-grid"></div></section>`;

  const by = id => section.querySelector('#' + id);
  const searchStatus = by('pet-search-status');
  const postStatus = by('pet-post-status');
  const photoStatus = by('pet-photo-status');
  const postButton = by('pet-post-button');
  const queryButton = by('pet-run');
  let board = [];
  let online = false;
  let searchPhoto = null, postPhoto = null, queryUrl, postUrl, picked, pickMap, pin, place = '';
  let locationAction = 0, photoAction = 0, queryAction = 0, busy = false, posting = false;
  const updatePostButton = () => { postButton.disabled = !hasAccount || !online || !postPhoto || !picked || posting; };
  function showTab(tab) {
    by('pet-search').hidden = tab !== 'search';
    by('pet-post').hidden = tab !== 'post';
    for (const control of section.querySelectorAll('[data-action]')) control.setAttribute('aria-pressed', String(control.dataset.action === tab));
    if (tab === 'post') pickMap?.invalidateSize();
  }

  function updateBoard() {
    const visible = onlyMine ? board.filter(notice => notice.mine || isMyNotice(notice.id)) : board;
    by('pet-board-list').innerHTML = visible.length ? visible.map(notice => profileCard(notice, t)).join('')
      : '<p class="muted">' + t('Здесь пока нет объявлений.', 'Мұнда әлі хабарландыру жоқ.', 'No notices yet.') + '</p>';
    by('pet-board-status').textContent = online ? '' : t('Сервис объявлений недоступен. Показаны учебные записи.', 'Қызмет қолжетімсіз. Оқу хабарландырулары көрсетілді.', 'Notice service unavailable. Demo records shown.');
    updatePostButton();
  }

  async function refreshBoard() {
    const result = await petCatalog();
    if (!section.isConnected) return;
    board = result.items;
    online = result.online;
    updateBoard();
  }
  void refreshBoard();

  function setSearchPhoto(blob) {
    if (queryUrl) URL.revokeObjectURL(queryUrl);
    queryUrl = URL.createObjectURL(blob);
    searchPhoto = blob;
    queryButton.disabled = busy;
    by('pet-query-preview').src = queryUrl;
  }

  async function runSearch(example) {
    if (busy || (!example && !searchPhoto)) return;
    busy = true;
    queryButton.disabled = by('pet-example').disabled = by('pet-query').disabled = true;
    by('pet-results').hidden = true;
    searchStatus.textContent = t('Загружаем модель и сравниваем фото…', 'Модель жүктелуде, фотолар салыстырылуда…', 'Loading the model and comparing photos…');
    const progress = percent => {
      searchStatus.textContent = t('Загрузка модели ', 'Модель жүктелуде ', 'Loading model ') + percent + '%';
    };
    try {
      if (!board.length) await refreshBoard();
      const sample = example && board.find(item => item.id === 'demo-1');
      if (sample) {
        const response = await fetch(pathUrl(sample.query));
        if (!response.ok) throw Error('Demo photo unavailable');
        setSearchPhoto(await compressPhoto(await response.blob()));
        by('pet-search-kind').value = 'all';
      }
      const vector = sample?.queryVector || await photoVector(searchPhoto, progress);
      const kind = by('pet-search-kind').value;
      const index = board.filter(item => kind === 'all' || kind === item.kind);
      const scores = await Promise.all(index.map(async item => {
        let feature = item.vector;
        if (!feature && item.demo) {
          const response = await fetch(pathUrl(item.image));
          if (!response.ok) return null;
          feature = await photoVector(await compressPhoto(await response.blob()), progress);
          item.vector = feature;
        }
        if (!feature || item.model !== MODEL) return null;
        return { item, score: similarity(vector, feature) };
      }));
      if (!section.isConnected) return;
      const ranked = scores.filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 3);
      by('pet-matches').innerHTML = ranked.map(({ item, score }) => profileCard(item, t, score)).join('');
      by('pet-results').hidden = !ranked.length;
      searchStatus.textContent = !ranked.length ? t('В этой категории пока нет фото для сравнения.', 'Бұл санатта салыстыратын фото жоқ.', 'No photos in this category yet.')
        : ranked[0].score < 0.46 ? t('Явного совпадения нет. Ниже самые близкие варианты.', 'Айқын сәйкестік жоқ. Ең ұқсас нұсқалар төменде.', 'No clear match. Closest results are shown below.')
        : sample?.queryVector ? t('Учебный пример · признаки снимка рассчитаны заранее.', 'Оқу мысалы · фото белгілері алдын ала есептелген.', 'Demo example · image features were computed in advance.') : '';
    } catch (error) {
      console.warn('JanDos image search failed:', error.message);
      searchStatus.textContent = modelError(t);
    } finally {
      busy = false;
      queryButton.disabled = !searchPhoto;
      by('pet-example').disabled = by('pet-query').disabled = false;
    }
  }

  async function setPoint(point, source, action = ++locationAction) {
    if (action !== locationAction) return;
    picked = point;
    place = '';
    const address = by('pet-location-status');
    address.textContent = source + ' · ' + exactText(point);
    if (pickMap) {
      if (pin) pin.setLatLng([point.lat, point.lng]);
      else pin = L.marker([point.lat, point.lng], { icon: markerIcon('search'), keyboard: false }).addTo(pickMap);
      pickMap.setView([point.lat, point.lng], Math.max(pickMap.getZoom(), 14));
    }
    updatePostButton();
    const resolved = await streetAt(point, language);
    if (action !== locationAction || !section.isConnected) return;
    address.textContent = source + ' · ' + resolved.display + ' · ' + exactText(point);
    place = resolved.street;
  }

  by('pet-query').addEventListener('change', async event => {
    const seq = ++queryAction;
    const file = event.target.files[0];
    queryButton.disabled = true;
    searchPhoto = null;
    by('pet-results').hidden = true;
    if (!file) return;
    try {
      const blob = await compressPhoto(file);
      if (seq !== queryAction || !section.isConnected) return;
      setSearchPhoto(blob);
      searchStatus.textContent = file.name;
    } catch { if (seq === queryAction) searchStatus.textContent = imageError(t); }
  });
  queryButton.onclick = () => runSearch(false);
  by('pet-example').onclick = () => runSearch(true);

  by('pet-photo').addEventListener('change', async event => {
    const file = event.target.files[0];
    const seq = ++photoAction;
    const locationSeq = ++locationAction;
    picked = null; place = ''; postPhoto = null;
    if (pin) { pin.remove(); pin = null; }
    if (postUrl) { URL.revokeObjectURL(postUrl); postUrl = null; }
    by('pet-post-preview').hidden = true;
    by('pet-location-status').textContent = t('Читаем GPS снимка…', 'Фотоның GPS деректері оқылуда…', 'Reading photo GPS…');
    updatePostButton();
    if (!file) return;
    try {
      const [blob, gps] = await Promise.all([compressPhoto(file), photoGps(file)]);
      if (seq !== photoAction || !section.isConnected) return;
      postPhoto = blob;
      photoStatus.textContent = '';
      postUrl = URL.createObjectURL(blob);
      by('pet-post-preview').src = postUrl;
      by('pet-post-preview').hidden = false;
      if (gps) void setPoint(gps, t('GPS снимка', 'Фотоның GPS дерегі', 'Photo GPS'), locationSeq);
      else if (locationSeq === locationAction) by('pet-location-status').textContent = t('В файле нет GPS. Укажите место съёмки.', 'Файлда GPS жоқ. Түсірілген жерді көрсетіңіз.', 'No GPS in this file. Choose where it was taken.');
      updatePostButton();
    } catch { if (seq === photoAction) photoStatus.textContent = imageError(t); }
  });

  by('pet-use-location').onclick = async event => {
    const button = event.currentTarget;
    const action = ++locationAction;
    button.disabled = true;
    try {
      const point = await currentPoint();
      await setPoint(point, t('Точка с телефона', 'Телефонның орны', 'Device location'), action);
    } catch { if (action === locationAction) by('pet-location-status').textContent = deviceError(t); }
    finally { button.disabled = false; }
  };

  by('pet-pick-location').onclick = event => {
    const box = by('pet-pick-map');
    box.hidden = !box.hidden;
    event.currentTarget.setAttribute('aria-expanded', String(!box.hidden));
    if (box.hidden) return;
    if (!pickMap) {
      pickMap = initMap(box, picked || CENTER, picked ? 15 : 13, t);
      pickMap?.on('click', event => void setPoint(
        { lat: event.latlng.lat, lng: event.latlng.lng }, t('Точка на карте', 'Картадағы нүкте', 'Map location'),
      ));
      if (pickMap && picked) pin = L.marker([picked.lat, picked.lng], { icon: markerIcon('search'), keyboard: false }).addTo(pickMap);
    }
    pickMap?.invalidateSize();
  };

  by('pet-post-form').onsubmit = async event => {
    event.preventDefault();
    if (!hasAccount || !online || !postPhoto || !picked || posting) return;
    posting = true;
    const fields = Array.from(event.currentTarget.elements).filter(node => node !== postButton && !node.disabled);
    for (const field of fields) field.disabled = true;
    updatePostButton();
    postStatus.textContent = t('Извлекаем признаки из фото…', 'Фото белгілері есептелуде…', 'Extracting image features…');
    try {
      const [vector, image] = await Promise.all([photoVector(postPhoto, percent => {
        postStatus.textContent = t('Загрузка модели ', 'Модель жүктелуде ', 'Loading model ') + percent + '%';
      }), asBase64(postPhoto)]);
      let notice;
      try {
        notice = await publishNotice({ vector, image, model: MODEL, point: mapPoint(picked), place,
          kind: by('pet-post-kind').value, species: by('pet-species').value,
          title: by('pet-title').value, note: by('pet-note').value });
      } catch {
        postStatus.textContent = t('Сервер не сохранил объявление. Попробуйте ещё раз.', 'Сервер хабарландыруды сақтамады. Қайталап көріңіз.', 'Server could not save this notice. Please try again.');
        return;
      }
      if (!section.isConnected) return;
      board.unshift(notice);
      updateBoard();
      event.target.reset();
      postPhoto = null; picked = null; place = ''; locationAction++;
      if (pin) { pin.remove(); pin = null; }
      if (postUrl) { URL.revokeObjectURL(postUrl); postUrl = null; }
      by('pet-post-preview').hidden = true;
      by('pet-location-status').textContent = t('Поищем координаты в самом файле после загрузки.', 'Фото жүктелген соң файлдан GPS іздейміз.', 'We’ll check the file for GPS information.');
      postStatus.replaceChildren(document.createTextNode(t('Объявление опубликовано. ', 'Хабарландыру жарияланды. ', 'Notice published. ')));
      const link = document.createElement('a');
      link.href = '#/map/' + notice.id;
      link.textContent = t('Показать на карте', 'Картада көрсету', 'Show on map');
      postStatus.append(link);
    } catch (error) {
      console.warn('JanDos upload failed:', error.message);
      postStatus.textContent = modelError(t);
    } finally {
      posting = false;
      for (const field of fields) field.disabled = false;
      updatePostButton();
    }
  };

  section.addEventListener('click', async event => {
    const tab = event.target.closest('[data-action]');
    if (tab) showTab(tab.dataset.action);
    const button = event.target.closest('[data-delete]');
    if (!button || !confirm(t('Удалить это объявление?', 'Осы хабарландыруды жоясыз ба?', 'Delete this notice?'))) return;
    button.disabled = true;
    try {
      await removeNotice(button.dataset.delete);
      board = board.filter(item => item.id !== button.dataset.delete);
      updateBoard();
      button.closest('.pet-item')?.remove();
    } catch {
      by('pet-board-status').textContent = t('Удаление не удалось.', 'Жою сәтсіз болды.', 'Could not delete the notice.');
      button.disabled = false;
    }
  });

  return () => {
    pickMap?.remove();
    if (queryUrl) URL.revokeObjectURL(queryUrl);
    if (postUrl) URL.revokeObjectURL(postUrl);
  };
}

export function mountCityMap(host, language, selected) {
  const t = tr(language);
  const section = document.createElement('section');
  section.className = 'pet-page city-page';
  host.replaceChildren(section);
  section.innerHTML = `
    <header class="city-heading"><div><h1>${t('Карта Кызылорды', 'Қызылорда картасы', 'Kyzylorda map')}</h1>
      <p class="muted">${t('Места съёмки животных и ветеринарные услуги поблизости.', 'Жануарлар түсірілген орындар және жақын ветеринарлық қызметтер.', 'Pet photo locations and nearby veterinary services.')}</p></div>
      <button id="city-locate" type="button" class="btn line">${t('Моё местоположение', 'Менің орналасқан жерім', 'My location')}</button>
    </header>
    <div class="city-filters">
      <label><input type="checkbox" id="layer-notices" checked><span class="city-legend pet"></span>${t('Объявления', 'Хабарландырулар', 'Notices')}</label>
      <label><input type="checkbox" id="layer-vets" checked><span class="city-legend vet"></span>${t('Ветеринарные услуги', 'Ветеринарлық қызметтер', 'Veterinary services')}</label>
      <span id="city-map-status" class="muted" role="status"></span>
    </div>
    <div class="city-layout">
      <div class="city-map" id="city-map" aria-label="${t('Интерактивная карта', 'Интерактивті карта', 'Interactive map')}"></div>
      <section class="city-side"><div id="city-selected" class="city-selected" hidden></div>
        <h2>${t('Ветеринарные услуги', 'Ветеринарлық қызметтер', 'Veterinary services')}</h2>
        <div id="city-vets"><p class="muted">${t('Загружаем точки…', 'Нүктелер жүктелуде…', 'Loading places…')}</p></div>
      </section>
    </div>`;
  const by = id => section.querySelector('#' + id);
  const status = by('city-map-status');
  const map = initMap(by('city-map'), CENTER, 13, t);
  const notices = map && L.layerGroup().addTo(map);
  const clinics = map && L.layerGroup().addTo(map);
  const markers = new Map();
  let reference = CENTER, vetPoints = [], userMarker;

  function vetCards() {
    const sorted = [...vetPoints].map(vet => ({ ...vet, km: distanceKm(reference, vet) })).sort((a, b) => a.km - b.km);
    by('city-vets').innerHTML = sorted.length ? sorted.map(vet => `<article class="city-vet">
      <button type="button" class="pet-text-link" data-vet="${esc(vet.id)}">${esc(vet.name)}</button>
      <p class="muted">${esc(vet.address)}</p>
      <div class="pet-item-actions">
        <span>${vet.km.toFixed(1)} ${t('км', 'км', 'km')}</span>
        <a href="${esc(openDirections(vet))}" target="_blank" rel="noopener noreferrer">${t('Маршрут', 'Бағыт', 'Directions')}</a>
        ${vet.source?.startsWith('https://') ? '<a href="' + esc(vet.source) + '" target="_blank" rel="noopener noreferrer">' + t('Источник', 'Дереккөз', 'Source') + '</a>' : ''}
      </div>
    </article>`).join('') : '<p class="muted">' + t('Нет данных о клиниках.', 'Клиникалар туралы дерек жоқ.', 'No veterinary places available.') + '</p>';
  }

  function showNotice(notice) {
    const panel = by('city-selected');
    panel.innerHTML = profileCard(notice, t);
    panel.hidden = false;
    panel.querySelector('.pet-item-actions')?.remove();
  }

  Promise.allSettled([
    petCatalog().then(({ items }) => {
      if (!section.isConnected) return;
      for (const item of items) {
        const marker = map && L.marker([item.point.lat, item.point.lng], {
          icon: markerIcon('notice'), title: item.title,
        }).bindTooltip(esc(item.title)).addTo(notices).on('click', () => showNotice(item));
        markers.set(item.id, marker);
      }
      const focus = items.find(item => item.id === selected);
      if (focus) {
        map?.setView([focus.point.lat, focus.point.lng], 16);
        markers.get(focus.id)?.openTooltip();
        showNotice(focus);
      }
    }),
    fetch(pathUrl('data/vets.json')).then(res => {
      if (!res.ok) throw Error('Veterinary directory unavailable');
      return res.json();
    }).then(data => {
      if (!section.isConnected) return;
      vetPoints = Array.isArray(data) ? data.filter(v => Number.isFinite(v.lat) && Number.isFinite(v.lng)) : [];
      for (const vet of vetPoints) {
        const popup = '<strong>' + esc(vet.name) + '</strong><p>' + esc(vet.address) + '</p><a href="'
          + esc(openDirections(vet)) + '" target="_blank" rel="noopener noreferrer">' + t('Маршрут', 'Бағыт', 'Directions') + '</a>';
        const marker = map && L.marker([vet.lat, vet.lng], { title: vet.name, icon: markerIcon('clinic') })
          .bindPopup(popup).addTo(clinics);
        markers.set('vet-' + vet.id, marker);
      }
      vetCards();
    }).catch(() => { if (section.isConnected) vetCards(); }),
  ]);

  for (const [id, layer] of [['layer-notices', notices], ['layer-vets', clinics]]) {
    by(id).onchange = event => {
      if (!map) return;
      if (event.target.checked) layer.addTo(map);
      else map.removeLayer(layer);
    };
  }
  by('city-locate').onclick = async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      reference = await currentPoint();
      if (!section.isConnected) return;
      if (map) {
        userMarker?.remove();
        userMarker = L.circleMarker([reference.lat, reference.lng], { radius: 8, color: '#1870a8', fillOpacity: 0.85 }).addTo(map);
        map.setView([reference.lat, reference.lng], 14);
      }
      status.textContent = t('Список отсортирован от вашего места.', 'Тізім сіздің орныңыз бойынша сұрыпталды.', 'Sorted from your location.');
      vetCards();
    } catch { status.textContent = t('Местоположение недоступно.', 'Орналасқан жер қолжетімсіз.', 'Location unavailable.'); }
    finally { button.disabled = false; }
  };
  by('city-vets').addEventListener('click', event => {
    const button = event.target.closest('[data-vet]');
    if (!button || !map) return;
    const marker = markers.get('vet-' + button.dataset.vet);
    if (!marker) return;
    by('layer-vets').checked = true;
    clinics.addTo(map);
    map.setView(marker.getLatLng(), 16);
    marker.openPopup();
  });
  return () => map?.remove();
}
