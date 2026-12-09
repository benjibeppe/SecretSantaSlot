import { bindChoiceMenu } from './choice-menu.js';
import { $, element, showFieldError } from './dom.js?v=ordine-nomi';
import { paintSymbol, symbolCatalog, symbolPacks, loadSymbolSheet } from './symbol-catalog.js?v=fate';

const classic = symbolPacks[0];
const packOrder = [classic, ...symbolPacks.slice(1).sort((a, b) => a.name.localeCompare(b.name, 'it'))];
const capacity = classic.ids.length;
const resultsPerPage = 20;
const normalize = value => value.toLocaleLowerCase('it-IT').normalize('NFD')
  .replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const themeTerms = {
  calcio: 'football soccer',
  drink: 'cocktail aperitivo',
  fumo: 'tabacco svapo',
  marijuana: 'cannabis erba weed',
  maledizioni: 'jjk jujutsu kaise',
  pirati: 'op onepiece',
  torneo: 'db dbz dragonball dragonvall',
  meme: 'brain rot',
  apres: 'apreski neve',
  natale: 'natalizio christmas xmas caos',
  palestra: 'gym fitness allenamento pesistica bodybuilding',
  fate: 'fatina fatine fiaba fiabe fairy fairies',
};
const symbolTerms = {
  'maledizioni-6': 'hollow purple',
  'pirati-3': 'bandiera ciurma mugiwara cappello di paglia',
  'meme-1': '6 7 sixseven',
  'meme-7': 'sahur',
  'palestra-4': 'cronometro riposo',
  'palestra-5': 'borsa scarpe asciugamano',
  'palestra-6': 'bilanciere panca pettorali',
  'palestra-7': 'whey misurino',
  'palestra-9': 'locker lucchetto',
  'natale-1': 'canditi',
  'natale-3': 'biscotto morsicato morso',
  'natale-4': 'luci cavo',
  'natale-5': 'fiamme dragster',
  'natale-6': 'carbone',
  'natale-8': 'dente denti',
  'natale-9': 'zucchero a velo',
  'natale-10': 'sfera neve blizzard',
};
const searchable = symbolPacks.flatMap(({ id, name, ids }) => ids.map(symbol => {
  const aliases = [symbolCatalog.get(symbol).name, name, themeTerms[id], symbolTerms[symbol]];
  return { id: symbol, theme: name, terms: normalize(aliases.filter(Boolean).join(' ')).split(' ') };
}));

export function setupSymbolPicker() {
  const toggle = $('group-symbol-toggle');
  const panel = $('group-symbol-panel');
  const packPicker = $('group-symbol-pack');
  const usePack = $('group-symbol-use-pack');
  const packLabel = $('group-symbol-pack-label');
  const packMenu = $('group-symbol-pack-menu');
  const options = $('group-symbol-packs');
  const preview = $('group-symbol-preview');
  const search = $('group-symbol-search');
  const matches = $('group-symbol-matches');
  const more = $('group-symbol-more');
  const results = $('group-symbol-results');
  let visibleLoad = 0;
  const count = $('group-symbol-count');
  const hint = $('group-symbol-hint');
  const touchLayout = window.matchMedia('(hover: none)');
  let chosen = new Set();
  let pack = classic;
  let limit = resultsPerPage;
  let pendingRemoval = null;

  function showRemoval(button = null) {
    pendingRemoval?.classList.remove('is-removal-ready');
    pendingRemoval = button;
    pendingRemoval?.classList.add('is-removal-ready');
  }

  function setExpanded(expanded) {
    panel.hidden = !expanded;
    toggle.setAttribute('aria-expanded', String(expanded));
    if (expanded) renderResults();
    else {
      showPackMenu(false);
      showRemoval();
      trackArtwork(new Set());
    }
  }

  const showPackMenu = bindChoiceMenu(packPicker, packMenu, options, option => {
    pack = symbolPacks.find(item => item.id === option.value);
    search.value = '';
    limit = resultsPerPage;
    renderPack();
  });

  function art(id, loads) {
    const icon = element('span', 'symbol-picker-art');
    icon.append(paintSymbol(id));
    const { sheet } = symbolCatalog.get(id);
    const loading = !panel.hidden && loadSymbolSheet(sheet);
    if (loading) {
      icon.classList.add('is-loading');
      const ring = element('span', 'symbol-loading-ring');
      ring.setAttribute('aria-hidden', 'true');
      icon.append(ring);
      loads?.add(loading);
      loading.then(() => {
        icon.classList.remove('is-loading');
        ring.remove();
      });
    }
    return icon;
  }

  function trashIcon() {
    const icon = element('span', 'symbol-picker-trash');
    icon.setAttribute('aria-hidden', 'true');
    return icon;
  }

  function renderPack() {
    packLabel.textContent = pack.name;
    for (const option of options.children) {
      option.setAttribute('aria-selected', String(option.value === pack.id));
    }
    renderResults();
  }

  function trackArtwork(loads) {
    const current = ++visibleLoad;
    results.setAttribute('aria-busy', String(loads.size > 0));
    if (!loads.size) return;
    Promise.all(loads).then(() => {
      if (current === visibleLoad) results.setAttribute('aria-busy', 'false');
    });
  }

  function renderResults() {
    const words = normalize(search.value).split(' ').filter(Boolean);
    const searching = words.length > 0;
    const items = searching
      ? searchable.filter(item => words.every(word => item.terms.some(term => term.startsWith(word))))
      : pack.ids.map(id => ({ id, theme: pack.name }));
    matches.hidden = !searching;
    matches.textContent = items.length === 0 ? 'Nessun simbolo trovato.'
      : items.length === 1 ? '1 simbolo trovato' : items.length + ' simboli trovati';
    more.hidden = limit >= items.length;
    const visible = items.slice(0, limit);
    const loads = new Set();
    results.replaceChildren(...visible.map(({ id, theme }) => {
      const { name } = symbolCatalog.get(id);
      const button = element('button', 'symbol-picker-item');
      button.type = 'button';
      button.dataset.symbol = id;
      button.title = name;
      button.setAttribute('aria-label', searching ? name + ' · ' + theme : name);
      button.append(art(id, loads), element('span', 'symbol-picker-name', name));
      if (searching) button.append(element('span', 'symbol-picker-theme', theme));
      button.append(trashIcon());
      return button;
    }));
    trackArtwork(loads);
    render();
  }

  function render() {
    showRemoval();
    count.textContent = String(chosen.size);
    if (panel.hidden) return;
    const packInUse = pack.ids.every(id => chosen.has(id));
    usePack.textContent = packInUse ? 'In uso' : 'Usa pacchetto';
    usePack.setAttribute('aria-disabled', String(packInUse));
    usePack.setAttribute('aria-label', packInUse ? pack.name + ' in uso' : 'Usa pacchetto ' + pack.name);
    $('group-symbol-complete').hidden = !chosen.size || chosen.size === capacity;
    const ids = [...chosen];
    preview.replaceChildren(...Array.from({ length: capacity }, (_, index) => {
      const id = ids[index];
      if (!id) {
        const blank = element('span', 'symbol-picker-empty');
        blank.setAttribute('aria-hidden', 'true');
        return blank;
      }
      const button = element('button', 'symbol-picker-slot');
      button.type = 'button';
      button.dataset.symbol = id;
      button.setAttribute('aria-label', 'Rimuovi ' + symbolCatalog.get(id).name);
      button.append(art(id), trashIcon());
      return button;
    }));
    hint.textContent = chosen.size === capacity
      ? 'Selezione completa.'
      : chosen.size ? 'Aggiungi altri simboli o completa la selezione.' : 'Con la selezione vuota userai il pacchetto Classico.';
    for (const button of results.children) {
      const selected = chosen.has(button.dataset.symbol);
      button.setAttribute('aria-pressed', String(selected));
      button.setAttribute('aria-disabled', String(!selected && chosen.size === capacity));
    }
  }

  function choose(id) {
    if (chosen.has(id)) chosen.delete(id);
    else if (chosen.size < capacity) chosen.add(id);
    showFieldError('group-symbol-error', '');
    render();
  }

  function chooseFrom(button, event) {
    const id = button.dataset.symbol;
    const touch = event.pointerType === 'touch' || touchLayout.matches || navigator.maxTouchPoints > 0;
    if (touch && chosen.has(id) && pendingRemoval !== button) {
      showRemoval(button);
      return false;
    }
    choose(id);
    return true;
  }

  for (const item of packOrder) {
    const option = element('button', 'player-choice', item.name);
    option.type = 'button';
    option.value = item.id;
    option.tabIndex = -1;
    option.setAttribute('role', 'option');
    options.append(option);
  }

  $('group-symbol-complete').addEventListener('click', () => {
    for (const id of classic.ids) {
      if (chosen.size === capacity) break;
      chosen.add(id);
    }
    showFieldError('group-symbol-error', '');
    render();
  });
  toggle.addEventListener('click', () => setExpanded(panel.hidden));
  usePack.addEventListener('click', () => {
    if (usePack.getAttribute('aria-disabled') === 'true') return;
    chosen = new Set(pack.ids);
    showFieldError('group-symbol-error', '');
    render();
  });
  document.addEventListener('click', event => {
    if (pendingRemoval && !pendingRemoval.contains(event.target)) showRemoval();
  });
  search.addEventListener('input', () => {
    limit = resultsPerPage;
    renderResults();
  });
  search.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) event.preventDefault();
  });
  more.addEventListener('click', () => {
    const firstNew = limit;
    limit += resultsPerPage;
    renderResults();
    results.children[firstNew]?.focus({ preventScroll: true });
  });
  results.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button && button.getAttribute('aria-disabled') !== 'true') chooseFrom(button, event);
  });
  preview.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return showRemoval();
    if (chooseFrom(button, event) && event.detail === 0) {
      (preview.querySelector('button') || packPicker).focus({ preventScroll: true });
    }
  });
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape') showRemoval();
  });

  return {
    reset() {
      chosen.clear();
      pack = classic;
      search.value = '';
      limit = resultsPerPage;
      setExpanded(false);
      showFieldError('group-symbol-error', '');
      renderPack();
    },
    selection() {
      if (!chosen.size) return [...classic.ids];
      if (chosen.size === capacity) return [...chosen];
      setExpanded(true);
      const missing = capacity - chosen.size;
      const message = 'Scegli ancora ' + missing + (missing === 1 ? ' simbolo.' : ' simboli.');
      showFieldError('group-symbol-error', message);
      $('group-symbol-error').scrollIntoView({ block: 'nearest' });
      return null;
    },
  };
}
