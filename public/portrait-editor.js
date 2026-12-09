import { $, showFieldError } from './dom.js?v=ordine-nomi';

const size = 360;
const uploadSize = 288;
const inputLimit = 25 * 1024 * 1024;
const highEfficiencyPhoto = /\.hei[cf]$/i;

function openGalleryImage(file, url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = url;
  }).catch(error => {
    if (typeof createImageBitmap !== 'function') throw error;
    return createImageBitmap(file);
  });
}

async function encodePortrait(canvas) {
  const encode = (type, quality) => new Promise(resolve => canvas.toBlob(resolve, type, quality));
  const webp = await encode('image/webp', .82).catch(() => null);
  if (webp?.type === 'image/webp') return webp;
  const jpeg = await encode('image/jpeg', .78);
  return jpeg?.type === 'image/jpeg' ? jpeg : null;
}

export function setupPortraitEditor() {
  const dialog = $('portrait-dialog');
  const permission = $('portrait-permission');
  const sharingNotice = $('portrait-sharing');
  const fileInput = $('portrait-file');
  const nativeCamera = $('portrait-native-camera');
  const choose = $('portrait-choose');
  const camera = $('portrait-camera');
  const cameraSwitch = $('portrait-camera-switch');
  const video = $('portrait-video');
  const capture = $('portrait-capture');
  const snap = $('portrait-snap');
  const crop = $('portrait-crop');
  const canvas = $('portrait-canvas');
  const zoom = $('portrait-zoom');
  const x = $('portrait-x');
  const y = $('portrait-y');
  const confirm = $('portrait-confirm');
  const remove = $('portrait-remove');
  const change = $('portrait-change');
  const title = $('portrait-title');
  const context = canvas.getContext('2d');
  const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let session;
  let source;
  let releaseSource;
  let stream;
  let facing = 'user';
  let operation = 0;
  const pointers = new Map();
  let gesture;
  const error = message => showFieldError('portrait-error', message);
  const progress = message => showFieldError('portrait-progress', message);

  function discardSource() {
    releaseSource?.();
    source = releaseSource = undefined;
  }

  function stopCamera({ keepPreview = false } = {}) {
    stream?.getTracks().forEach(track => track.stop());
    stream = undefined;
    if (video.srcObject) video.srcObject = null;
    video.classList.remove('correct-front-camera');
    camera.textContent = 'Fotocamera';
    capture.hidden = !keepPreview;
    cameraSwitch.disabled = snap.disabled = true;
  }

  function syncPermission() {
    choose.disabled = camera.disabled = confirm.disabled = !permission.checked;
    if (!permission.checked) {
      operation++;
      stopCamera();
      progress('');
    }
  }

  function cropGeometry() {
    const originalWidth = source.naturalWidth || source.width;
    const originalHeight = source.naturalHeight || source.height;
    const scale = size / Math.min(originalWidth, originalHeight) * Number(zoom.value);
    const width = originalWidth * scale;
    const height = originalHeight * scale;
    const spaceX = Math.max(0, (width - size) / 2);
    const spaceY = Math.max(0, (height - size) / 2);
    return { width, height, spaceX, spaceY, scale };
  }

  function draw() {
    if (!source) return;
    const { spaceX, spaceY, scale } = cropGeometry();
    x.disabled = spaceX < .01;
    y.disabled = spaceY < .01;
    if (x.disabled) x.value = 0;
    if (y.disabled) y.value = 0;
    context.fillStyle = '#eceadf';
    context.fillRect(0, 0, size, size);
    const cropSize = size / scale;
    const left = spaceX * (1 - Number(x.value) / 100) / scale;
    const top = spaceY * (1 - Number(y.value) / 100) / scale;
    context.drawImage(source, left, top, cropSize, cropSize, 0, 0, size, size);
  }

  function startCrop(image, dispose) {
    discardSource();
    source = image;
    releaseSource = dispose;
    pointers.clear();
    gesture = undefined;
    zoom.value = 1;
    x.value = y.value = 0;
    zoom.disabled = confirm.disabled = false;
    draw();
    crop.hidden = false;
    change.hidden = false;
    title.textContent = 'Ritaglia la foto';
    zoom.focus({ preventScroll: true });
  }

  function showCropLoading() {
    discardSource();
    context.clearRect(0, 0, size, size);
    crop.hidden = false;
    crop.setAttribute('aria-busy', 'true');
    change.hidden = false;
    title.textContent = 'Ritaglia la foto';
    zoom.disabled = x.disabled = y.disabled = confirm.disabled = true;
    progress('Apertura foto…');
  }

  function showPhotoSources() {
    discardSource();
    crop.hidden = true;
    crop.removeAttribute('aria-busy');
    change.hidden = true;
    title.textContent = sharingNotice.hidden ? session.photoTitle : 'Condivisione delle foto';
    progress('');
  }

  async function loadFile(input) {
    const file = input.files[0];
    input.value = '';
    if (!file || !permission.checked || !dialog.open) return;
    const current = ++operation;
    if (file.size > inputLimit) {
      showPhotoSources();
      error('Scegli una foto da massimo 25 MB.');
      return;
    }
    error('');
    stopCamera();
    camera.disabled = false;
    showCropLoading();
    const isHeif = highEfficiencyPhoto.test(file.name) || /^image\/hei[cf]/i.test(file.type);
    const photo = isHeif && !file.type.startsWith('image/')
      ? file.slice(0, file.size, /\.heif$/i.test(file.name) ? 'image/heif' : 'image/heic')
      : file;
    const url = URL.createObjectURL(photo);
    let image;
    const dispose = () => {
      image?.close?.();
      URL.revokeObjectURL(url);
    };
    try {
      image = await openGalleryImage(photo, url);
      if (current !== operation || !dialog.open) return;
      startCrop(image, dispose);
    } catch {
      if (releaseSource === dispose) source = releaseSource = undefined;
      if (current === operation) {
        showPhotoSources();
        error(isHeif
          ? 'Questo browser non riesce ad aprire la foto HEIC. Aprila in Safari aggiornato o scegli una copia JPEG.'
          : 'Il browser non riesce ad aprire questa foto. Prova con JPG, PNG o WebP.');
      }
    } finally {
      if (releaseSource !== dispose) dispose();
      if (current === operation) {
        crop.removeAttribute('aria-busy');
        progress('');
      }
    }
  }

  function close() {
    if (dialog.open) dialog.close();
    operation++;
    stopCamera();
    pointers.clear();
    discardSource();
    gesture = session = undefined;
    crop.removeAttribute('aria-busy');
    progress('');
    context?.clearRect(0, 0, size, size);
  }

  permission.addEventListener('change', () => {
    session?.setPermission(permission.checked);
    syncPermission();
  });
  choose.addEventListener('click', () => {
    error('');
    fileInput.click();
  });
  fileInput.addEventListener('change', () => void loadFile(fileInput));
  nativeCamera.addEventListener('change', () => void loadFile(nativeCamera));
  function updateCameraPreview() {
    if (!stream || video.readyState < 2 || !video.videoWidth) return;
    snap.disabled = false;
    camera.textContent = 'Fotocamera';
    progress('');
  }

  async function playCameraPreview() {
    const activeStream = stream;
    try {
      await video.play();
      if (stream === activeStream) updateCameraPreview();
    } catch {
      if (stream !== activeStream || document.hidden || !video.paused) return;
      camera.textContent = 'Mostra anteprima';
      progress('Fotocamera attiva.');
    }
  }

  async function openCamera(mode, previous) {
    const current = ++operation;
    const pending = () => current === operation && dialog.open;
    const request = facingMode => navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode },
    });
    let selectedMode = mode;
    error('');
    stopCamera({ keepPreview: Boolean(previous) });
    camera.disabled = true;
    crop.hidden = true;
    change.hidden = true;
    progress(previous ? 'Cambio fotocamera…' : 'Apertura fotocamera…');
    try {
      const media = await request(previous ? { exact: mode } : { ideal: mode }).catch(error => {
        if (!previous || !pending()) throw error;
        selectedMode = previous;
        return request({ ideal: previous });
      });
      if (!pending()) {
        media.getTracks().forEach(track => track.stop());
        return;
      }
      stream = media;
      facing = media.getVideoTracks()[0]?.getSettings?.().facingMode || selectedMode;
      video.classList.toggle('correct-front-camera', appleMobile && facing === 'user');
      const switchLabel = facing === 'environment'
        ? 'Passa alla fotocamera interna'
        : 'Passa alla fotocamera posteriore';
      cameraSwitch.setAttribute('aria-label', switchLabel);
      cameraSwitch.title = switchLabel;
      cameraSwitch.disabled = false;
      if (previous && facing === previous) error('L’altra fotocamera non è disponibile.');
      capture.hidden = false;
      video.muted = true;
      video.playsInline = true;
      video.srcObject = media;
      void playCameraPreview();
    } catch {
      if (current === operation) {
        stopCamera();
        progress('');
        crop.hidden = !source;
        change.hidden = !source;
        error('Fotocamera non disponibile. Controlla il permesso del sito nel browser oppure scegli una foto dalla galleria.');
      }
    } finally {
      if (current === operation) camera.disabled = !permission.checked;
    }
  }

  camera.addEventListener('click', () => {
    if (stream) {
      void playCameraPreview();
    } else if (navigator.mediaDevices?.getUserMedia) {
      void openCamera('user');
    } else {
      error('');
      nativeCamera.click();
    }
  });
  cameraSwitch.addEventListener('click', () => {
    if (stream) void openCamera(facing === 'environment' ? 'user' : 'environment', facing);
  });
  video.addEventListener('loadeddata', updateCameraPreview);
  video.addEventListener('playing', updateCameraPreview);
  document.addEventListener('visibilitychange', () => {
    if (stream && !document.hidden && video.paused) void playCameraPreview();
  });
  snap.addEventListener('click', () => {
    if (!stream || snap.disabled || !permission.checked) return;
    const still = document.createElement('canvas');
    const scale = Math.min(1, 1500 / Math.max(video.videoWidth, video.videoHeight));
    still.width = Math.round(video.videoWidth * scale);
    still.height = Math.round(video.videoHeight * scale);
    const photo = still.getContext('2d');
    if (video.classList.contains('correct-front-camera')) photo.setTransform(-1, 0, 0, 1, still.width, 0);
    photo.drawImage(video, 0, 0, still.width, still.height);
    stopCamera();
    startCrop(still);
  });

  function gesturePoint() {
    const [first, second] = pointers.values();
    if (!second) return { x: first.x, y: first.y, distance: 0 };
    return {
      x: (first.x + second.x) / 2,
      y: (first.y + second.y) / 2,
      distance: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)),
    };
  }

  function beginGesture() {
    if (!source || !pointers.size) {
      gesture = undefined;
      return;
    }
    const bounds = canvas.getBoundingClientRect();
    const scale = size / bounds.width;
    const point = gesturePoint();
    const { width, height, spaceX, spaceY } = cropGeometry();
    // Keep the part of the image under the finger or pinch midpoint in place.
    gesture = {
      point, bounds, scale, zoom: Number(zoom.value),
      imageX: ((point.x - bounds.left) * scale - spaceX * (Number(x.value) / 100 - 1)) / width,
      imageY: ((point.y - bounds.top) * scale - spaceY * (Number(y.value) / 100 - 1)) / height,
    };
  }

  for (const control of [zoom, x, y]) {
    control.addEventListener('input', () => {
      draw();
      beginGesture();
    });
  }
  canvas.addEventListener('pointerdown', event => {
    if (!source || event.button !== 0 || pointers.size >= 2) return;
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    beginGesture();
  });
  canvas.addEventListener('pointermove', event => {
    if (!gesture || !pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const point = gesturePoint();
    const { point: start, bounds, scale, imageX, imageY } = gesture;
    if (start.distance) {
      const desired = gesture.zoom * point.distance / start.distance;
      zoom.value = Math.max(Number(zoom.min), Math.min(Number(zoom.max), desired));
    }
    const { width, height, spaceX, spaceY } = cropGeometry();
    if (spaceX > 0) x.value = 100 * (1 + ((point.x - bounds.left) * scale - imageX * width) / spaceX);
    if (spaceY > 0) y.value = 100 * (1 + ((point.y - bounds.top) * scale - imageY * height) / spaceY);
    draw();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, event => {
      if (pointers.delete(event.pointerId)) beginGesture();
    });
  }

  confirm.addEventListener('click', async () => {
    if (!source || !permission.checked) return;
    const current = ++operation;
    confirm.disabled = true;
    const upload = document.createElement('canvas');
    upload.width = upload.height = uploadSize;
    upload.getContext('2d').drawImage(canvas, 0, 0, uploadSize, uploadSize);
    const blob = await encodePortrait(upload).catch(() => null);
    if (current !== operation || !session) return;
    if (!blob) {
      confirm.disabled = false;
      error('Impossibile salvare il ritaglio. Riprova.');
      return;
    }
    session.save(blob);
    close();
  });
  remove.addEventListener('click', () => {
    session?.save(null);
    close();
  });
  change.addEventListener('click', () => {
    operation++;
    showPhotoSources();
    error('');
    choose.focus();
  });
  $('portrait-close').addEventListener('click', close);
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  window.addEventListener('popstate', close);
  window.addEventListener('pagehide', close);

  return function open({ name, hasPhoto, permissionGranted, setPermission, save }) {
    if (!context) return;
    const photoTitle = name ? 'Foto di ' + name : 'Foto';
    session = { save, setPermission, photoTitle };
    title.textContent = permissionGranted ? photoTitle : 'Condivisione delle foto';
    sharingNotice.hidden = permissionGranted;
    permission.checked = permissionGranted;
    remove.hidden = !hasPhoto;
    change.hidden = true;
    crop.hidden = true;
    error('');
    syncPermission();
    dialog.showModal();
  };
}
