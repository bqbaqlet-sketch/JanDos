export const ROOT = new URL('../', import.meta.url);
export const CENTER = { lat: 44.845, lng: 65.502 };
export const MODEL = 'dinov2-small-q8';
export const pathUrl = path => new URL(path, ROOT).href;
export const mapPoint = ({ lat, lng }) => ({ lat: Math.round(lat * 1000) / 1000, lng: Math.round(lng * 1000) / 1000 });
export const exactText = ({ lat, lng }) => lat.toFixed(5) + ', ' + lng.toFixed(5);
const pointText = ({ lat, lng }) => lat.toFixed(3) + ', ' + lng.toFixed(3);

const demos = [
  ['Боня', 'lost', 44.852, 65.509],
  ['Ақтөс', 'lost', 44.844, 65.498],
  ['Ричи', 'found', 44.837, 65.514],
  ['Луна', 'lost', 44.849, 65.484],
  ['Тобик', 'found', 44.863, 65.519],
  ['Снежок', 'lost', 44.824, 65.513],
];
let demoCache;
export async function demoNotices() {
  demoCache ||= fetch(pathUrl('data/demo-vectors.json')).then(r => r.ok ? r.json() : {}).catch(() => ({}));
  const vectors = await demoCache;
  return demos.map(([title, kind, lat, lng], index) => {
    const n = index + 1;
    return { id: 'demo-' + n, demo: true, title, kind, species: 'dog', point: { lat, lng },
      image: 'data/dogs/dog-' + n + '.jpg', query: 'data/dogs/dog-' + n + '-query.jpg',
      model: MODEL, vector: vectors[n]?.reference, queryVector: vectors[n]?.query };
  });
}

async function api(path, options) {
  const response = await fetch(pathUrl(path), options);
  if (!response.ok) throw Error('HTTP ' + response.status);
  return response.status === 204 ? undefined : response.json();
}

export async function petCatalog() {
  const demos = await demoNotices();
  try {
    const records = await api('api/notices');
    if (!Array.isArray(records)) throw Error('Invalid catalog');
    return { items: [...records, ...demos], online: true };
  } catch { return { items: demos, online: false }; }
}

const readKeys = () => {
  try { return JSON.parse(localStorage.getItem('jandos-post-keys') || '{}') || {}; }
  catch { return {}; }
};

export function isMyNotice(id) { return Boolean(readKeys()[id]); }

export async function publishNotice(payload) {
  const result = await api('api/notices', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  try { localStorage.setItem('jandos-post-keys', JSON.stringify({ ...readKeys(), [result.notice.id]: result.deletionKey })); } catch { /* Storage disabled. */ }
  return result.notice;
}

export async function removeNotice(id) {
  const keys = readKeys();
  await api('api/notices/' + id, { method: 'DELETE', headers: keys[id] ? { 'X-Notice-Key': keys[id] } : {} });
  delete keys[id];
  try { localStorage.setItem('jandos-post-keys', JSON.stringify(keys)); } catch { /* Storage disabled. */ }
}

export async function photoGps(file) {
  try {
    const coords = await globalThis.exifr.gps(file);
    if (Number.isFinite(coords?.latitude) && Number.isFinite(coords?.longitude)) {
      return { lat: coords.latitude, lng: coords.longitude };
    }
  } catch { /* Many cameras and messaging apps remove the location metadata. */ }
  return null;
}

export function currentPoint() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(Error('Geolocation unavailable')); return; }
    navigator.geolocation.getCurrentPosition(({ coords }) => resolve({
      lat: coords.latitude, lng: coords.longitude,
    }), reject, { timeout: 9000, enableHighAccuracy: true, maximumAge: 30000 });
  });
}

const addressCache = new Map();
export async function streetAt(raw, language) {
  const point = mapPoint(raw);
  const cell = pointText(point);
  const key = language + ':' + cell;
  if (addressCache.has(key)) return addressCache.get(key);
  const request = new URL('https://photon.komoot.io/reverse');
  // A precise EXIF point stays on the device. The map and reverse lookup use the rounded cell.
  request.search = new URLSearchParams({ lat: point.lat, lon: point.lng, limit: 1 });
  if (language === 'en') request.searchParams.set('lang', 'en');
  try {
    const res = await fetch(request, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) return { display: cell, street: '' };
    const json = await res.json();
    const item = json?.features?.[0]?.properties;
    const street = item?.street || (item?.osm_key === 'highway' ? item.name : '');
    const town = item?.city || item?.locality || '';
    const number = item?.housenumber || '';
    const result = {
      display: [town, [street, number].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || cell,
      street: [town, street].filter(Boolean).join(' · '),
    };
    addressCache.set(key, result);
    return result;
  } catch { return { display: cell, street: '' }; }
}

export async function compressPhoto(file) {
  if (!file?.size || file.size > 22_000_000) throw Error('Photo size');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (image.width < 32 || image.height < 32 || image.width * image.height > 75_000_000) throw Error('Photo dimensions');
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 900 / Math.max(image.width, image.height));
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.78));
    if (!blob || blob.size > 440_000) throw Error('Photo size');
    return blob;
  } finally { URL.revokeObjectURL(url); }
}

export const asBase64 = async blob => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let start = 0; start < bytes.length; start += 16_384) binary += String.fromCharCode(...bytes.subarray(start, start + 16_384));
  return btoa(binary);
};

let worker;
let nextId = 0;
export function photoVector(blob, progress) {
  worker ||= new Worker(new URL('./pet-worker.js', import.meta.url), { type: 'module' });
  const active = worker;
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      active.removeEventListener('message', onMessage);
      active.removeEventListener('error', onError);
      clearTimeout(timeout);
    };
    const fail = message => { cleanup(); reject(Error(message)); };
    const onError = event => {
      if (worker === active) { worker.terminate(); worker = null; }
      fail(event.message || 'Model worker failed');
    };
    const onMessage = ({ data }) => {
      if (data.id !== id) return;
      if (Number.isFinite(data.progress)) { progress?.(data.progress); return; }
      if (data.error) { fail(data.error); return; }
      cleanup();
      resolve(data.vector);
    };
    const timeout = setTimeout(() => fail('Model load timeout'), 100_000);
    active.addEventListener('message', onMessage);
    active.addEventListener('error', onError);
    active.postMessage({ id, photo: blob });
  });
}

export function similarity(a, b) {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; normA += a[i] ** 2; normB += b[i] ** 2; }
  return dot / Math.sqrt(normA * normB);
}

export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function openDirections({ lat, lng }) {
  return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(lat + ',' + lng);
}

export async function loadVetLocations() {
  const response = await fetch(pathUrl('data/vets.json'));
  if (!response.ok) throw Error('Veterinary directory unavailable');
  const locations = await response.json();
  return Array.isArray(locations) ? locations.filter(vet => Number.isFinite(vet.lat) && Number.isFinite(vet.lng)) : [];
}
