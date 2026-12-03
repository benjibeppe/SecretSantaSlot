import { $, element, showFieldError } from './dom.js?v=riordino';
import { normalizeName } from './game.js?v=conteggio-nomi';

export function setupGroupCreation({ api, inviteUrl }) {
  const names = $('group-names');
  const count = $('group-participant-count');
  const duplicateSummary = $('group-duplicate-summary');
  const jump = $('group-first-duplicate');
  const copyStatus = $('group-copy-status');
  const fallback = $('group-copy-fallback');
  let nextRowId = 0;
  let toastTimer;
  let copyAttempt = 0;

  const participantLabel = size => size === 1 ? '1 partecipante' : size + ' partecipanti';

  function reviewNames() {
    const groups = new Map();
    const rows = [...names.children].map((row, index) => {
      const [number, field, remove, error] = row.children;
      const position = index + 1;
      number.textContent = position;
      field.setAttribute('aria-label', 'Nome alla riga ' + position);
      remove.setAttribute('aria-label', 'Rimuovi la riga ' + position);
      const value = field.value.trim();
      const key = normalizeName(value);
      if (key) {
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(position);
      }
      return { field, error, position, value, key };
    });
    const repeated = [];
    for (const { field, error, position, key } of rows) {
      const matches = groups.get(key);
      const duplicate = matches?.length > 1;
      if (duplicate) {
        repeated.push({ field, position });
        const others = matches.slice(0, 4).filter(other => other !== position).slice(0, 3);
        const extra = matches.length - 1 - others.length;
        const where = others.join(', ') + (extra ? '…' : '');
        error.textContent = others.length === 1 ? 'Nome ripetuto alla riga ' + where : 'Nome ripetuto alle righe ' + where;
        field.setAttribute('aria-invalid', 'true');
      } else {
        error.textContent = '';
        field.removeAttribute('aria-invalid');
      }
      error.hidden = !duplicate;
    }
    const total = participantLabel(groups.size);
    if (count.textContent !== total) count.textContent = total;
    duplicateSummary.hidden = !repeated.length;
    if (repeated.length) {
      $('group-duplicate-count').textContent = 'Correggi i nomi ripetuti in ' + repeated.length + ' righe.';
      jump.textContent = 'Vai alla riga ' + repeated[0].position;
    }
    return { names: rows.filter(row => row.key).map(row => row.value), firstDuplicate: repeated[0]?.field };
  }

  function focusDuplicate(field) {
    field.focus({ preventScroll: true });
    field.scrollIntoView({ block: 'center' });
  }
  async function copyInvitation(button, textId) {
    const attempt = ++copyAttempt;
    const value = $(textId).textContent;
    let copied = false;
    fallback.hidden = true;
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch {
      if (attempt !== copyAttempt || $('startup-create').hidden) return;
      fallback.value = value;
      fallback.hidden = false;
      fallback.classList.add('clipboard-buffer');
      fallback.focus({ preventScroll: true });
      fallback.select();
      try { copied = document.execCommand('copy'); } catch { /* Leave the value selected for manual copy. */ }
      fallback.classList.remove('clipboard-buffer');
      if (copied) {
        fallback.hidden = true;
        button.focus({ preventScroll: true });
      }
    }
    if (attempt !== copyAttempt || $('startup-create').hidden) return;
    clearTimeout(toastTimer);
    copyStatus.textContent = copied ? 'Copiato' : 'Copia il testo selezionato';
    toastTimer = setTimeout(() => { copyStatus.textContent = ''; }, 2300);
  }
  function addName() {
    const row = element('div', 'group-name-row');
    const number = element('span', 'group-row-number');
    number.setAttribute('aria-hidden', 'true');
    const field = element('input');
    field.name = 'name';
    field.maxLength = 60;
    field.autocomplete = 'off';
    field.placeholder = 'Nome';
    const remove = element('button', 'group-remove', '×');
    remove.type = 'button';
    const error = element('p', 'group-name-error');
    error.id = 'group-row-error-' + (++nextRowId);
    error.hidden = true;
    field.setAttribute('aria-describedby', error.id);
    remove.addEventListener('click', () => {
      const next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      reviewNames();
      showFieldError('group-create-error', '');
      (next?.querySelector('input') || $('add-group-name')).focus();
    });
    row.append(number, field, remove, error);
    names.append(row);
    return field;
  }
  function reset() {
    names.replaceChildren();
    addName();
    addName();
    reviewNames();
    $('create-group').hidden = false;
    $('group-created').hidden = true;
    showFieldError('group-create-error', '');
    copyAttempt++;
    clearTimeout(toastTimer);
    copyStatus.textContent = '';
    fallback.hidden = true;
  }
  reset();
  $('add-group-name').addEventListener('click', () => {
    const field = addName();
    reviewNames();
    field.focus();
  });
  $('create-group').addEventListener('input', () => {
    reviewNames();
    showFieldError('group-create-error', '');
  });
  jump.addEventListener('click', () => {
    const { firstDuplicate } = reviewNames();
    if (firstDuplicate) focusDuplicate(firstDuplicate);
  });
  $('create-group').addEventListener('submit', async event => {
    event.preventDefault();
    const submit = $('group-create-submit');
    if (submit.disabled) return;
    const { names: participantNames, firstDuplicate } = reviewNames();
    if (firstDuplicate) {
      focusDuplicate(firstDuplicate);
      return;
    }
    if (participantNames.length < 2) {
      showFieldError('group-create-error', 'Aggiungi almeno due partecipanti.');
      return;
    }
    submit.disabled = true;
    showFieldError('group-create-error', '');
    try {
      const { code } = await api('groups', { data: { names: participantNames }, player: false });
      $('group-created-count').textContent = participantLabel(participantNames.length);
      $('group-invite-code').textContent = code;
      $('group-invite-link').textContent = inviteUrl(code, false);
      $('enter-created-group').href = inviteUrl(code);
      $('create-group').hidden = true;
      $('group-created').hidden = false;
      $('copy-group-code').focus();
    } catch (error) {
      showFieldError('group-create-error', error.message || 'Impossibile creare la lista. Riprova.');
    } finally {
      submit.disabled = false;
    }
  });
  for (const kind of ['code', 'link']) {
    const button = $('copy-group-' + kind);
    button.addEventListener('click', () => copyInvitation(button, 'group-invite-' + kind));
  }
  return reset;
}
