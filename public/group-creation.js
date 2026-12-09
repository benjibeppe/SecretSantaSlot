import { bindChoiceMenu } from './choice-menu.js';
import { $, compareNames, element, showFieldError, showToast } from './dom.js?v=percorso-sito';
import { setupPortraitEditor } from './portrait-editor.js?v=mirino-fotocamera';
import { exclusionConflict, MIN_GROUP_SIZE, MAX_GROUP_SIZE, MAX_EXCLUSIONS, normalizeName } from './game.js?v=catalogo-mobile';
import { setupSymbolPicker } from './symbol-picker.js?v=fate';
import { setupGroupCalendar } from './group-calendar.js?v=data-breve';

const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
const digest = async data => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));

export function setupGroupCreation({ api, inviteUrl }) {
  const symbolPicker = setupSymbolPicker();
  const names = $('group-names');
  const startup = $('startup');
  const viewport = window.visualViewport;
  const touchKeyboard = window.matchMedia('(pointer: coarse)');
  const budget = $('group-budget');
  const exchangeDate = $('group-exchange-date');
  const exchangeToggle = $('group-exchange-toggle');
  const exchangePanel = $('group-exchange');
  const calendar = setupGroupCalendar(exchangeDate);
  const count = $('group-participant-count');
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
  const portraits = new Map();
  const editPortrait = setupPortraitEditor();
  let submission;
  let access;
  let photoPermission = false;
  let people = new Map();
  let editing = '';
  let rejected;
  let nextRowId = 0;
  let copyAttempt = 0;
  let nameScrollFrame = 0;

  const participantLabel = size => size === 1 ? '1 partecipante' : size + ' partecipanti';

  function reviewNames() {
    const last = names.lastElementChild?.children[1];
    if ((!last || last.value.trim()) && names.childElementCount < MAX_GROUP_SIZE) addName();
    const groups = new Map();
    const rows = [...names.children].map((row, index) => {
      const [number, field, photo, remove, error] = row.children;
      const position = index + 1;
      number.textContent = position;
      field.setAttribute('aria-label', 'Nome alla riga ' + position);
      remove.setAttribute('aria-label', 'Rimuovi la riga ' + position);
      const value = field.value.trim();
      photo.setAttribute('aria-label', (portraits.has(field.id) ? 'Modifica foto' : 'Aggiungi foto') + (value ? ' di ' + value : ''));
      photo.hidden = !value;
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
    showFieldError('group-roster-error', '');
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
    exclusionsToggle.textContent = exclusions.length ? 'Esclusioni (' + exclusions.length + ')' : 'Esclusioni';
    if (exclusionsPanel.hidden) return;

    const conflict = conflictFor(exclusions);
    const conflictNames = new Set(conflict?.givers);
    const rulesByGiver = new Map();
    for (const pair of exclusions) {
      if (!rulesByGiver.has(pair[0])) rulesByGiver.set(pair[0], []);
      rulesByGiver.get(pair[0]).push(pair);
    }
    showFieldError('group-exclusion-warning', conflict ? conflictMessage(conflict) : '');
    overview.hidden = Boolean(editing);
    editor.hidden = !editing;
    $('group-exclusion-empty').hidden = people.size >= 2;
    exclusionsList.hidden = people.size < 2;
    exclusionsList.replaceChildren(...(people.size < 2 ? [] : [...people].map(([id, name]) => {
      const blocked = (rulesByGiver.get(id) || []).map(([, to]) => people.get(to) || 'Nome da completare');
      const item = element('li', 'exclusion-summary');
      item.classList.toggle('has-conflict', conflictNames.has(id));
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
    const blocked = rulesByGiver.get(editing) || [];
    const blockedIds = new Set(blocked.map(([, id]) => id));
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
    choices.replaceChildren(...[...people].filter(([id]) => id !== editing && !blockedIds.has(id))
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
          if (exclusions.length >= MAX_EXCLUSIONS) {
            showFieldError('group-create-error', 'Puoi aggiungere fino a ' + MAX_EXCLUSIONS + ' esclusioni.');
            return;
          }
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
    if (show) renderExclusionView();
    else showPicker(false);
  }

  async function copyInvitation(button, textId, message) {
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
    showToast(copied ? message : 'Copia il testo selezionato');
  }
  function clearPortrait(id) {
    const portrait = portraits.get(id);
    if (portrait) URL.revokeObjectURL(portrait.preview);
    portraits.delete(id);
  }

  function centerNameField() {
    if (nameScrollFrame || (!touchKeyboard.matches && !startup.style.getPropertyValue('--keyboard-inset'))) return;
    nameScrollFrame = requestAnimationFrame(() => {
      nameScrollFrame = 0;
      const field = document.activeElement;
      if (!touchKeyboard.matches || !viewport || !names.contains(field) || field.name !== 'name' || !field.getClientRects().length) {
        startup.style.removeProperty('--keyboard-inset');
        return;
      }

      const scroller = startup.getBoundingClientRect();
      const visibleTop = Math.max(scroller.top, viewport.offsetTop);
      const visibleBottom = Math.min(scroller.bottom, viewport.offsetTop + viewport.height);
      if (visibleBottom <= visibleTop) return;
      startup.style.setProperty('--keyboard-inset', Math.ceil(scroller.bottom - visibleBottom) + 'px');

      const box = field.getBoundingClientRect();
      const distance = (box.top + box.bottom - visibleTop - visibleBottom) / 2;
      if (Math.abs(distance) > 1) startup.scrollTop += distance;
    });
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
    field.enterKeyHint = 'next';
    field.placeholder = 'Nome';
    const photo = element('button', 'group-remove group-portrait');
    photo.type = 'button';
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    const outline = document.createElementNS(icon.namespaceURI, 'path');
    outline.setAttribute('d', 'M4 7h3l2-3h6l2 3h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm8 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z');
    icon.append(outline);
    photo.append(icon);
    photo.addEventListener('click', () => editPortrait({
      name: field.value.trim(),
      hasPhoto: portraits.has(field.id),
      permissionGranted: photoPermission,
      setPermission(granted) { photoPermission = granted; },
      save(blob) {
        clearPortrait(field.id);
        photo.replaceChildren(icon);
        if (blob) {
          const preview = URL.createObjectURL(blob);
          portraits.set(field.id, { blob, preview });
          const image = element('img');
          image.alt = '';
          image.src = preview;
          photo.replaceChildren(image);
        }
        reviewNames();
      },
    }));
    const remove = element('button', 'group-remove', '×');
    remove.type = 'button';
    const error = element('p', 'group-name-error');
    error.id = field.id + '-error';
    error.hidden = true;
    field.setAttribute('aria-describedby', error.id);
    remove.addEventListener('click', () => {
      const next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      clearPortrait(field.id);
      for (let i = exclusions.length - 1; i >= 0; i--) {
        if (exclusions[i].includes(field.id)) exclusions.splice(i, 1);
      }
      reviewNames();
      showFieldError('group-create-error', '');
      (next || names.lastElementChild).children[1].focus();
    });
    row.append(number, field, photo, remove, error);
    names.append(row);
  }
  function reset() {
    submission = access = null;
    $('private-invites').open = false;
    $('group-progress').open = false;
    $('manager-url').textContent = '';
    $('ticket-url').value = '';
    $('ticket-url').hidden = true;
    showFieldError('group-row-notice', '');
    symbolPicker.reset();
    exclusions.length = 0;
    budget.value = '';
    calendar.clear();
    showExchange(false);
    photoPermission = false;
    for (const id of portraits.keys()) clearPortrait(id);
    editing = '';
    rejected = undefined;
    showExclusions(false);
    names.replaceChildren();
    reviewNames();
    $('create-group').hidden = false;
    $('group-created').hidden = true;
    showFieldError('group-create-error', '');
    copyAttempt++;
    fallback.hidden = true;
  }
  function showExchange(open) {
    exchangePanel.hidden = !open;
    exchangeToggle.setAttribute('aria-expanded', String(open));
    if (!open) calendar.close();
  }
  reset();
  exchangeToggle.addEventListener('click', () => showExchange(exchangePanel.hidden));
  names.addEventListener('focusin', centerNameField);
  names.addEventListener('focusout', centerNameField);
  viewport?.addEventListener('resize', centerNameField);
  viewport?.addEventListener('scroll', centerNameField);
  names.addEventListener('input', event => {
    if (event.isComposing) return;
    const field = event.target;
    if (!field.value.trim()) {
      const associated = portraits.has(field.id) || exclusions.some(pair => pair.includes(field.id));
      if (associated) {
        clearPortrait(field.id);
        for (let i = exclusions.length - 1; i >= 0; i--) {
          if (exclusions[i].includes(field.id)) exclusions.splice(i, 1);
        }
        // Replace the emptied row with a fresh identity, including its camera icon.
        const row = field.closest('.group-name-row');
        addName();
        const replacement = names.lastElementChild;
        row.replaceWith(replacement);
        replacement.querySelector('input').focus({ preventScroll: true });
        showFieldError('group-row-notice', 'Nome svuotato. Foto ed esclusioni della riga sono state rimosse.');
      }
    }
    reviewNames();
    showFieldError('group-create-error', '');
    centerNameField();
  });
  names.addEventListener('keydown', event => {
    const field = event.target;
    if (!touchKeyboard.matches || event.key !== 'Enter' || event.isComposing || field.name !== 'name') return;
    event.preventDefault();
    reviewNames();
    field.closest('.group-name-row').nextElementSibling?.querySelector('input').focus({ preventScroll: true });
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
    const createForm = event.currentTarget;
    const submit = $('group-create-submit');
    const submitLabel = $('group-create-label');
    if (submit.disabled) return;
    const { rows, repeated } = reviewNames();
    if (repeated) return;
    const participants = rows.filter(row => row.key);
    const participantNames = participants.map(row => row.value);
    if (participantNames.length < MIN_GROUP_SIZE) {
      showFieldError('group-roster-error', participantNames.length
        ? 'Inserisci almeno tre partecipanti, ciascuno con un nome diverso.'
        : 'Inserisci il nome del primo partecipante.');
      $('group-roster-error').scrollIntoView({ block: 'nearest' });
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
      showExclusions(true);
      showFieldError('group-create-error', 'Rivedi le esclusioni in conflitto prima di creare la lista.');
      return;
    }
    const symbolIds = symbolPicker.selection();
    if (!symbolIds) return;
    submit.disabled = true;
    submitLabel.textContent = 'Creazione in corso';
    createForm.setAttribute('aria-busy', 'true');
    createForm.inert = true;
    showFieldError('group-create-error', '');
    try {
      const group = {
        names: participantNames,
        symbolIds,
        exclusions: blocked,
        budget: budget.value.trim(),
        date: exchangeDate.value,
      };
      const form = new FormData();
      for (const [index, { field }] of participants.entries()) {
        const portrait = portraits.get(field.id);
        if (portrait) {
          const extension = portrait.blob.type === 'image/webp' ? 'webp' : 'jpg';
          form.append('photo-' + index, portrait.blob, 'ritratto.' + extension);
        }
      }
      const hasPhotos = !form.entries().next().done;
      if (hasPhotos) form.set('group', JSON.stringify({ ...group, photoPermission }));
      // Store just the fingerprint and the random key, never the draft's names or photos.
      const photoHashes = await Promise.all(participants.map(async ({ field }) => {
        const portrait = portraits.get(field.id);
        if (!portrait) return null;
        portrait.digest ??= digest(await portrait.blob.arrayBuffer());
        return portrait.digest;
      }));
      const shape = await digest(new TextEncoder().encode(JSON.stringify([group, photoHashes])));
      if (submission?.shape !== shape) {
        try { submission = JSON.parse(sessionStorage.getItem('pending-group')); } catch { submission = null; }
      }
      if (submission?.shape !== shape || !/^[a-f0-9]{64}$/.test(submission.key)) {
        const key = hex(crypto.getRandomValues(new Uint8Array(32)));
        submission = { shape, key };
      }
      try { sessionStorage.setItem('pending-group', JSON.stringify(submission)); } catch { /* Memory still covers retries. */ }
      const manager = submission.key;
      const { code } = await api('groups', { data: hasPhotos ? form : group, player: false, key: manager });
      for (const id of portraits.keys()) clearPortrait(id);
      showCreated(code, manager, participantNames.length);
      try { sessionStorage.removeItem('pending-group'); } catch { /* Storage is optional. */ }
      $('copy-group-code').focus();
    } catch (error) {
      showFieldError('group-create-error', error.message || 'Impossibile creare la lista. Riprova.');
    } finally {
      submit.disabled = false;
      submitLabel.textContent = 'Crea la lista';
      createForm.inert = false;
      createForm.removeAttribute('aria-busy');
    }
  });
  for (const kind of ['code', 'link']) {
    const button = $('copy-group-' + kind);
    button.addEventListener('click', () => copyInvitation(button, 'group-invite-' + kind,
      kind === 'code' ? 'Codice copiato' : 'Link d’invito copiato'));
  }
  const memberPicker = $('access-member');
  const memberOptions = $('access-options');
  const issueButton = $('issue-ticket');
  const refreshButton = $('refresh-members');
  const progressList = $('group-progress-list');
  const progressLabels = { new: 'Da iniziare', playing: 'In corso', done: 'Completato' };
  const accessLabels = { available: 'Nome libero', reserved: 'Invito personale in attesa', active: 'Accesso attivo' };
  let membersById = new Map();

  function chooseMember(option, preserveTicket = false) {
    for (const item of memberOptions.children) item.setAttribute('aria-selected', String(item === option));
    memberPicker.value = option?.value || '';
    $('access-name').textContent = option?.textContent || 'Scegli un nome';
    if (!preserveTicket) $('ticket-url').hidden = true;
    if (!preserveTicket) $('access-status').textContent = '';
    issueButton.disabled = !option;
  }
  const setMemberMenu = bindChoiceMenu(memberPicker, $('access-panel'), memberOptions, chooseMember);

  function showCreated(code, manager, count) {
    access = { code, manager, countKnown: count != null };
    const manageUrl = new URL(inviteUrl(code, false));
    manageUrl.pathname = manageUrl.pathname.replace(/partecipa$/, 'gestisci');
    manageUrl.hash = manager;
    $('manager-url').textContent = manageUrl.href;
    $('group-created-count').textContent = count == null ? 'Caricamento partecipanti…' : participantLabel(count);
    $('group-invite-code').textContent = code;
    $('group-invite-link').textContent = inviteUrl(code, false);
    $('create-group').hidden = true;
    $('group-created').hidden = false;
    $('ticket-url').hidden = true;
    membersById = new Map();
    memberOptions.replaceChildren();
    progressList.replaceChildren();
    $('group-progress').open = false;
    $('group-progress-status').textContent = '';
    chooseMember(null);
    setMemberMenu(false);
    memberPicker.disabled = true;
    $('access-status').textContent = '';
  }
  async function loadMembers() {
    const current = access;
    if (!current || current.loadingMembers) return;
    current.loadingMembers = true;
    refreshButton.disabled = issueButton.disabled = memberPicker.disabled = true;
    setMemberMenu(false);
    const previous = memberPicker.value;
    const progressStatus = $('group-progress-status');
    if ($('group-progress').open) progressStatus.textContent = 'Aggiornamento…';
    try {
      const { members } = await api('group-access/members', { group: current.code, data: { manager: current.manager } });
      if (current !== access) return;
      members.sort((a, b) => compareNames(a.name, b.name));
      membersById = new Map(members.map(member => [member.id, member]));
      progressList.replaceChildren(...members.map(({ name, progress, access: memberAccess }) => {
        const row = element('li', 'group-progress-row');
        const badge = element('span', 'group-progress-badge', progressLabels[progress]);
        badge.dataset.progress = progress;
        const identity = element('span', 'group-progress-name');
        identity.append(element('strong', '', name), element('small', '', accessLabels[memberAccess]));
        row.append(identity, badge);
        return row;
      }));
      progressStatus.textContent = '';
      memberOptions.replaceChildren(...members.map(({ id, name }) => {
        const option = element('button', 'player-choice', name);
        option.type = 'button';
        option.value = id;
        option.tabIndex = -1;
        option.setAttribute('role', 'option');
        return option;
      }));
      chooseMember([...memberOptions.children].find(option => option.value === previous), true);
      $('group-created-count').textContent = participantLabel(members.length);
      current.countKnown = true;
    } catch (error) {
      if (current === access) {
        progressStatus.textContent = 'Aggiornamento non riuscito. Riprova.';
        if (!membersById.size) {
          $('access-status').textContent = error.message;
          if (!current.countKnown) $('group-created-count').textContent = 'Conteggio non disponibile';
        }
      }
    } finally {
      current.loadingMembers = false;
      if (current === access) {
        refreshButton.disabled = false;
        memberPicker.disabled = !memberOptions.childElementCount;
        issueButton.disabled = !memberPicker.value;
      }
    }
  }

  $('private-invites').addEventListener('toggle', event => {
    if (event.currentTarget.open) void loadMembers();
    else setMemberMenu(false);
  });
  const progressPanel = $('group-progress');
  progressPanel.addEventListener('toggle', () => { if (progressPanel.open) void loadMembers(); });
  refreshButton.addEventListener('click', loadMembers);
  $('ticket-url').addEventListener('focus', event => event.currentTarget.select());

  issueButton.addEventListener('click', () => {
    const member = membersById.get(memberPicker.value);
    if (member) void issueTicket(member);
  });

  async function issueTicket(member) {
    const current = access;
    issueButton.disabled = memberPicker.disabled = refreshButton.disabled = true;
    $('ticket-url').hidden = true;
    try {
      const link = api('group-access/issue', {
        group: current.code, data: { manager: current.manager, id: member.id, replace: true },
      }).then(({ ticket }) => inviteUrl(current.code, false) + '#invito=' + ticket);
      // Start the clipboard write within the tap and supply the link when the request returns.
      const copy = (async () => {
        try {
          if (navigator.clipboard?.write && typeof ClipboardItem === 'function') {
            await navigator.clipboard.write([new ClipboardItem({
              'text/plain': link.then(url => new Blob([url], { type: 'text/plain' })),
            })]);
          } else {
            await navigator.clipboard.writeText(await link);
          }
          return true;
        } catch { return false; }
      })();
      const url = await link;
      const copied = await copy;
      if (current !== access) return;
      const field = $('ticket-url');
      field.value = url;
      field.hidden = copied;
      $('access-status').textContent = copied ? '' : 'Invito pronto per ' + member.name + '. Seleziona il link per copiarlo.';
      if (copied) showToast('Invito personale copiato');
      await loadMembers();
    } catch (error) {
      if (current !== access) return;
      if (error.status === 409) await loadMembers();
      if (current === access) $('access-status').textContent = error.message;
    } finally {
      if (current === access) {
        memberPicker.disabled = refreshButton.disabled = false;
        issueButton.disabled = !memberPicker.value;
      }
    }
  }
  $('copy-manager').addEventListener('click', event => copyInvitation(event.currentTarget, 'manager-url', 'Link di gestione copiato'));
  return { reset, manage(code, manager) {
    reset();
    showCreated(code, manager);
    void loadMembers();
  } };
}
