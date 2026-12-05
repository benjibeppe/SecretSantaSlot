import { $, compareNames, element, showFieldError } from './dom.js?v=ordine-nomi';
import { exclusionConflict, normalizeName } from './game.js?v=esclusioni-editor';

export function setupGroupCreation({ api, inviteUrl }) {
  const names = $('group-names');
  const count = $('group-participant-count');
  const copyStatus = $('group-copy-status');
  const fallback = $('group-copy-fallback');
  const exclusionsToggle = $('group-exclusions-toggle');
  const exclusionsPanel = $('group-exclusions');
  const overview = $('group-exclusion-overview');
  const exclusionsList = $('group-exclusion-list');
  const editor = $('group-exclusion-editor');
  const title = $('group-exclusion-title');
  const picker = $('group-exclusion-picker');
  const pickerWrap = $('group-exclusion-picker-wrap');
  const pickerPanel = $('group-exclusion-picker-panel');
  const choices = $('group-exclusion-choices');
  const selected = $('group-exclusion-selected');
  const exclusions = [];
  let people = new Map();
  let editing = '';
  let rejected;
  let nextRowId = 0;
  let toastTimer;
  let copyAttempt = 0;

  const participantLabel = size => size === 1 ? '1 partecipante' : size + ' partecipanti';

  function reviewNames() {
    const last = names.lastElementChild?.children[1];
    if (!last || last.value.trim()) addName();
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
    let repeated = 0;
    for (const { field, error, position, key } of rows) {
      const matches = groups.get(key);
      const duplicate = matches?.length > 1;
      if (duplicate) {
        repeated++;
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
    const total = String(groups.size);
    if (count.textContent !== total) {
      count.textContent = total;
      count.setAttribute('aria-label', participantLabel(groups.size));
    }
    const duplicateSummary = $('group-duplicate-count');
    const message = repeated ? 'Correggi i nomi ripetuti in ' + repeated + ' righe.' : '';
    if (duplicateSummary.textContent !== message) duplicateSummary.textContent = message;
    duplicateSummary.hidden = !repeated;
    renderExclusions(rows);
    return { rows, repeated };
  }

  function conflictFor(rules) {
    return exclusionConflict([...people.keys()], rules.filter(pair => pair.every(id => people.has(id))));
  }

  function conflictMessage({ givers, recipients }) {
    const list = new Intl.ListFormat('it');
    if (!recipients.length) return people.get(givers[0]) + ' resterebbe senza un nome da pescare.';
    return 'Conflitto tra ' + list.format(givers.map(id => people.get(id))) + '. I soli nomi disponibili per loro sarebbero '
      + list.format(recipients.map(id => people.get(id))) + '.';
  }

  function showPicker(open) {
    pickerPanel.hidden = !open;
    picker.setAttribute('aria-expanded', String(open));
    if (open) {
      const { top, bottom } = picker.getBoundingClientRect();
      const viewport = window.visualViewport;
      const above = top - (viewport?.offsetTop ?? 0) - 16;
      const below = (viewport?.offsetTop ?? 0) + (viewport?.height ?? document.documentElement.clientHeight) - bottom - 16;
      const opensUp = below < 140 && above > below;
      pickerPanel.classList.toggle('opens-up', opensUp);
      pickerPanel.style.setProperty('--player-choices-height', Math.max(42, opensUp ? above : below) + 'px');
    }
  }

  function renderExclusions(rows) {
    people = new Map(rows.filter(row => row.key).map(({ field, value }) => [field.id, value]));
    if (!people.has(editing)) editing = '';
    rejected = undefined;
    renderExclusionView();
  }

  function renderExclusionView() {
    const conflict = conflictFor(exclusions);
    showFieldError('group-exclusion-warning', conflict ? conflictMessage(conflict) : '');
    exclusionsToggle.textContent = exclusions.length ? 'Esclusioni (' + exclusions.length + ')' : 'Esclusioni';
    overview.hidden = Boolean(editing);
    editor.hidden = !editing;
    $('group-exclusion-empty').hidden = people.size >= 2;
    exclusionsList.hidden = people.size < 2;
    exclusionsList.replaceChildren(...(people.size < 2 ? [] : [...people].map(([id, name]) => {
      const blocked = exclusions.filter(pair => pair[0] === id).map(([, to]) => people.get(to) || 'Nome da completare');
      const item = element('li', 'exclusion-summary');
      item.classList.toggle('has-conflict', Boolean(conflict?.givers.includes(id)));
      const info = element('div');
      info.append(element('strong', '', name), element('p', '', blocked.join(', ') || 'Nessun nome escluso'));
      const edit = element('button', 'group-remove exclusion-edit');
      edit.type = 'button';
      edit.setAttribute('aria-label', 'Modifica le esclusioni di ' + name);
      edit.dataset.person = id;
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.setAttribute('viewBox', '0 0 24 24');
      icon.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS(icon.namespaceURI, 'path');
      path.setAttribute('d', 'M4 20l4-.8L20 7l-4-4L4.8 15.8 4 20ZM14 5l4 4');
      icon.append(path);
      edit.append(icon);
      edit.addEventListener('click', () => {
        editing = id;
        rejected = undefined;
        renderExclusionView();
        title.focus();
      });
      item.append(info, edit);
      return item;
    })));
    if (!editing) {
      showPicker(false);
      return;
    }

    const nameHeading = $('group-exclusion-name');
    nameHeading.textContent = people.get(editing);
    nameHeading.title = nameHeading.textContent;
    const blocked = exclusions.filter(pair => pair[0] === editing);
    $('group-exclusion-none').hidden = !!blocked.length;
    selected.hidden = !blocked.length;
    selected.replaceChildren(...blocked.map((pair, index) => {
      const name = people.get(pair[1]) || 'Nome da completare';
      const item = element('li');
      const remove = element('button', 'group-remove', '×');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Rimuovi l’esclusione di ' + name);
      remove.addEventListener('click', () => {
        exclusions.splice(exclusions.indexOf(pair), 1);
        rejected = undefined;
        renderExclusionView();
        showFieldError('group-create-error', '');
        (selected.children[index]?.lastElementChild || selected.lastElementChild?.lastElementChild || (picker.disabled ? title : picker)).focus();
      });
      item.append(element('span', '', name), remove);
      return item;
    }));
    choices.replaceChildren(...[...people].filter(([id]) => id !== editing && !blocked.some(pair => pair[1] === id))
      .sort(([, first], [, second]) => compareNames(first, second))
      .map(([id, name]) => {
        const failed = rejected?.id === id;
        const option = element('button', 'player-choice', failed ? name + ' · Conflitto' : name);
        option.type = 'button';
        option.tabIndex = -1;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        option.setAttribute('aria-disabled', String(failed));
        option.addEventListener('click', () => {
          const rule = [editing, id];
          const issue = conflictFor([...exclusions, rule]);
          if (issue) {
            rejected = { id, message: 'Escludere ' + name + ' per ' + people.get(editing) + ' bloccherebbe il sorteggio. ' + conflictMessage(issue) };
          } else {
            exclusions.push(rule);
            rejected = undefined;
            showFieldError('group-create-error', '');
          }
          showPicker(false);
          renderExclusionView();
          (picker.disabled ? title : picker).focus();
        });
        return option;
      }));
    picker.disabled = !choices.children.length;
    showFieldError('group-exclusion-conflict', rejected?.message || (conflict ? conflictMessage(conflict) : ''));
  }

  function showExclusions(show) {
    exclusionsPanel.hidden = !show;
    exclusionsToggle.setAttribute('aria-expanded', String(show));
    if (!show) showPicker(false);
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
    field.id = 'group-name-' + (++nextRowId);
    field.maxLength = 60;
    field.autocomplete = 'off';
    field.placeholder = 'Nome';
    const remove = element('button', 'group-remove', '×');
    remove.type = 'button';
    const error = element('p', 'group-name-error');
    error.id = field.id + '-error';
    error.hidden = true;
    field.setAttribute('aria-describedby', error.id);
    remove.addEventListener('click', () => {
      const next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      for (let i = exclusions.length - 1; i >= 0; i--) {
        if (exclusions[i].includes(field.id)) exclusions.splice(i, 1);
      }
      reviewNames();
      showFieldError('group-create-error', '');
      (next || names.lastElementChild).children[1].focus();
    });
    row.append(number, field, remove, error);
    names.append(row);
  }
  function reset() {
    exclusions.length = 0;
    editing = '';
    rejected = undefined;
    showExclusions(false);
    names.replaceChildren();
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
  names.addEventListener('input', event => {
    if (event.isComposing) return;
    reviewNames();
    showFieldError('group-create-error', '');
  });
  exclusionsToggle.addEventListener('click', () => showExclusions(exclusionsPanel.hidden));
  $('group-exclusion-done').addEventListener('click', () => {
    const previous = editing;
    editing = '';
    rejected = undefined;
    renderExclusionView();
    (exclusionsList.querySelector('[data-person="' + previous + '"]') || exclusionsToggle).focus();
  });
  picker.addEventListener('click', () => {
    showPicker(pickerPanel.hidden);
    if (!pickerPanel.hidden) choices.firstElementChild?.focus();
  });
  pickerWrap.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !pickerPanel.hidden) {
      event.preventDefault();
      showPicker(false);
      picker.focus();
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) && !picker.disabled) {
      event.preventDefault();
      const wasOpen = !pickerPanel.hidden;
      if (!wasOpen) showPicker(true);
      const option = wasOpen && event.target.closest('.player-choice');
      const first = choices.firstElementChild;
      const last = choices.lastElementChild;
      const target = event.key === 'Home' ? first : event.key === 'End' ? last
        : event.key === 'ArrowDown' ? option?.nextElementSibling || first : option?.previousElementSibling || last;
      target?.focus();
    }
  });
  pickerWrap.addEventListener('focusout', event => {
    if (event.relatedTarget && !pickerWrap.contains(event.relatedTarget)) showPicker(false);
  });
  document.addEventListener('click', event => {
    if (!pickerPanel.hidden && !pickerWrap.contains(event.target)) showPicker(false);
  });
  $('create-group').addEventListener('submit', async event => {
    event.preventDefault();
    const submit = $('group-create-submit');
    if (submit.disabled) return;
    const { rows, repeated } = reviewNames();
    if (repeated) return;
    const participantNames = rows.filter(row => row.key).map(row => row.value);
    if (participantNames.length < 2) {
      showFieldError('group-create-error', 'Aggiungi almeno due partecipanti.');
      return;
    }
    const nameByField = new Map(rows.map(({ field, value }) => [field.id, value]));
    const blocked = exclusions.map(pair => pair.map(id => nameByField.get(id)));
    if (blocked.some(pair => pair.some(name => !name))) {
      showExclusions(true);
      showFieldError('group-create-error', 'Completa il nome usato nell’esclusione o rimuovi l’esclusione.');
      return;
    }
    const conflict = conflictFor(exclusions);
    if (conflict) {
      editing = '';
      renderExclusionView();
      showExclusions(true);
      showFieldError('group-create-error', 'Rivedi le esclusioni in conflitto prima di creare la lista.');
      return;
    }
    submit.disabled = true;
    showFieldError('group-create-error', '');
    try {
      const { code } = await api('groups', { data: { names: participantNames, exclusions: blocked }, player: false });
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
