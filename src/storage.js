/* Tout reste dans le navigateur : les notes dans le localStorage, les images à part (Cache API),
   car le localStorage est plafonné à environ 5 Mo. */

const NOTES_KEY = "onyx-outline-v1";
const IMAGE_CACHE = "onyx-notes-images";
const IMAGE_MAX_PX = 1600; // plus grand côté : lisible en plein écran, environ 200 Ko en WebP

export const readNotes = () => localStorage.getItem(NOTES_KEY);
export const writeNotes = (body) => localStorage.setItem(NOTES_KEY, body);

async function shrink(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, IMAGE_MAX_PX / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
  if (!blob) throw new Error("conversion de l'image impossible");
  return blob;
}

const cacheKey = (path) => "/__onyx-img/" + path;
const urls = new Map(); // chemin -> promesse d'URL d'objet

/* Renvoie le chemin à ranger dans les notes. */
export async function saveImage(file) {
  const blob = await shrink(file);
  const path = Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + ".webp";
  const cache = await caches.open(IMAGE_CACHE);
  await cache.put(cacheKey(path), new Response(blob, { headers: { "Content-Type": blob.type } }));
  urls.set(path, Promise.resolve(URL.createObjectURL(blob)));
  return path;
}

async function loadImage(path) {
  const cache = await caches.open(IMAGE_CACHE);
  const hit = await cache.match(cacheKey(path));
  if (!hit) throw new Error("image absente de ce navigateur");
  return URL.createObjectURL(await hit.blob());
}

export function imageUrl(path) {
  if (!urls.has(path)) {
    const url = loadImage(path);
    urls.set(path, url);
    url.catch(() => urls.delete(path));
  }
  return urls.get(path);
}
