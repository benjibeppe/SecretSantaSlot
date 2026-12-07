import { $, element, sitePath } from './dom.js?v=percorso-sito';

function formField(caption, type, name, value = '') {
  const label = element('label', '', caption);
  const input = element('input');
  input.type = type;
  input.name = name;
  if (type === 'file') input.accept = 'image/jpeg,image/png,image/webp,image/avif';
  else {
    input.value = value;
    input.maxLength = 60;
    input.required = true;
  }
  label.append(input);
  return label;
}

async function participantData(form) {
  const data = new FormData(form);
  const photo = data.get('photo');
  if (!(photo instanceof File) || !photo.size) return data;
  if (photo.size > 20 * 1024 * 1024) throw new Error('Scegli una foto da massimo 20 MB.');
  let source;
  try {
    source = await createImageBitmap(photo);
    const scale = Math.min(1, 480 / Math.max(source.width, source.height));
    const canvas = element('canvas');
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
    const resized = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .86));
    if (resized?.size) data.set('photo', resized, 'ritratto.' + (resized.type.split('/')[1] || 'webp'));
  } catch {
    // The server can accept the original image when the browser can't resize it.
  } finally { source?.close(); }
  return data;
}

export async function startAdmin(api) {
  let adminBusy = false;
  async function adminUpdate(path, data, message) {
    if (adminBusy) return false;
    adminBusy = true;
    $('admin-panel').setAttribute('aria-busy', 'true');
    $('admin-message').textContent = 'Salvataggio…';
    try {
      const body = data instanceof HTMLFormElement ? await participantData(data) : data;
      const updated = await api('organizer/' + path, { data: body, post: true, player: false });
      showAdmin(updated, message);
      return true;
    } catch (error) {
      $('admin-message').textContent = error.message;
      return false;
    } finally {
      adminBusy = false;
      $('admin-panel').removeAttribute('aria-busy');
    }
  }

  function participantRow(person, opened) {
    const row = element('div', 'participant');
    const header = element('div', 'participant-header');
    if (person.photo) {
      const image = element('img');
      image.src = sitePath(person.photo);
      image.alt = '';
      image.loading = 'lazy';
      header.append(image);
    }
    const status = opened
      ? (person.completed ? 'Completato' : 'Da giocare')
      : (person.photo ? 'Foto pronta' : 'Foto mancante');
    header.append(element('strong', '', person.name), element('span', '', status));
    if (opened) {
      const link = new URL(sitePath('/gioca'), location.origin);
      link.hash = person.key;
      const copy = element('button', 'button secondary', 'Copia invito');
      copy.type = 'button';
      copy.setAttribute('aria-label', 'Copia invito di ' + person.name);
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(link.href);
          $('admin-message').textContent = 'Invito copiato.';
        } catch {
          window.prompt('Copia il link personale', link.href);
        }
      });
      header.append(copy);
    }
    row.append(header);
    if (!opened) {
      const edit = element('details');
      edit.append(element('summary', '', 'Modifica'));
      const form = element('form', 'admin-form');
      const saveButton = element('button', 'button secondary', 'Salva');
      const remove = element('button', 'button secondary', 'Rimuovi');
      remove.type = 'button';
      form.append(formField('Nome', 'text', 'name', person.name), formField('Sostituisci foto', 'file', 'photo'), saveButton, remove);
      form.addEventListener('submit', event => {
        event.preventDefault();
        void adminUpdate('participant/' + person.id, form, 'Partecipante aggiornato.');
      });
      remove.addEventListener('click', () => {
        if (confirm('Rimuovere ' + person.name + ' dalla lista?')) {
          void adminUpdate('remove/' + person.id, null, 'Partecipante rimosso.');
        }
      });
      edit.append(form);
      row.append(edit);
    }
    return row;
  }

  function showAdmin(data, message) {
    const { participants, opened, budget, date } = data;
    $('admin-panel').hidden = false;
    $('admin-message').textContent = [message, opened ? 'Estrazione aperta.' : 'Lista in preparazione.'].filter(Boolean).join(' ');
    const list = $('participant-list');
    list.replaceChildren(...participants.map(person => participantRow(person, opened)));
    if (!participants.length) list.append(element('p', '', 'La lista è ancora vuota.'));
    $('settings').elements.budget.value = budget;
    $('settings').elements.date.value = date;
    $('add-participant').hidden = opened;
    $('open-draw').hidden = opened;
    $('open-draw').disabled = participants.length < 2 || participants.some(person => !person.photo);
  }

  $('game-layout').hidden = true;
  $('admin').hidden = false;
  $('add-participant').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (await adminUpdate('participant', form, 'Partecipante aggiunto.')) form.reset();
  });
  $('settings').addEventListener('submit', event => {
    event.preventDefault();
    void adminUpdate('settings', Object.fromEntries(new FormData(event.currentTarget)), 'Scontrino aggiornato.');
  });
  $('remove-group-portrait').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button');
    if (button.disabled) return;
    const { code, name } = Object.fromEntries(new FormData(form));
    if (!confirm('Rimuovere la foto di ' + name + ' dal gruppo?')) return;
    const status = $('remove-group-portrait-status');
    button.disabled = true;
    status.textContent = 'Rimozione in corso…';
    try {
      await api('organizer/privacy/photo/remove', { player: false, data: { code: code.trim().toUpperCase(), name } });
      form.reset();
      status.textContent = 'Il ritratto non è più disponibile nel gruppo.';
    } catch (error) {
      status.textContent = error.message || 'Impossibile rimuovere la foto. Riprova.';
    } finally {
      button.disabled = false;
    }
  });
  $('open-draw').addEventListener('click', () => {
    if (confirm('Aprire l’estrazione? Da questo momento la lista dei partecipanti sarà bloccata.')) {
      void adminUpdate('open', null, 'Sorteggio completato.');
    }
  });
  try {
    showAdmin(await api('organizer', { player: false }));
  } catch (error) {
    $('admin-message').textContent = error.message;
    $('admin-signin').hidden = error.status !== 401;
  }
}
