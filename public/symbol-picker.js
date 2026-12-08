import { $, element, showFieldError } from './dom.js?v=ordine-nomi';
import { paintSymbol, symbolCatalog, symbolPacks } from './symbol-catalog.js?v=nasha-30';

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
    if (expanded) render();
    else {
      showPackMenu(false);
      showRemoval();
    }
  }

  function showPackMenu(open, focus = false) {
    packMenu.hidden = !open;
    packPicker.setAttribute('aria-expanded', String(open));
    if (!open) return;
    const rect = packPicker.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0;
    const bottom = top + (viewport?.height ?? document.documentElement.clientHeight);
    const above = rect.top - top - 12;
    const below = bottom - rect.bottom - 12;
    const opensUp = below < 160 && above > below;
    packMenu.classList.toggle('opens-up', opensUp);
    packMenu.style.setProperty('--player-choices-height', Math.max(50, opensUp ? above : below) + 'px');
    if (focus) {
      const current = options.querySelector('[aria-selected="true"]');
      if (current) {
        options.scrollTop = current.offsetTop - (options.clientHeight - current.offsetHeight) / 2;
        current.focus({ preventScroll: true });
      }
    }
  }

  function art(id) {
    const icon = element('span', 'symbol-picker-art');
    icon.append(paintSymbol(id));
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
    results.replaceChildren(...items.slice(0, limit).map(({ id, theme }) => {
      const { name } = symbolCatalog.get(id);
      const button = element('button', 'symbol-picker-item');
      button.type = 'button';
      button.dataset.symbol = id;
      button.title = name;
      button.setAttribute('aria-label', searching ? name + ' · ' + theme : name);
      button.append(art(id), element('span', 'symbol-picker-name', name));
      if (searching) button.append(element('span', 'symbol-picker-theme', theme));
      button.append(trashIcon());
      return button;
    }));
    render();
  }

  function render() {
    showRemoval();
    const total = chosen.size + '/' + capacity;
    $('group-symbol-summary').textContent = total;
    count.textContent = total;
    if (panel.hidden) return;
    const packInUse = pack.ids.every(id => chosen.has(id));
    usePack.textContent = packInUse ? 'In uso' : 'Usa pacchetto';
    usePack.setAttribute('aria-disabled', String(packInUse));
    usePack.setAttribute('aria-label', packInUse ? pack.name + ' in uso' : 'Usa pacchetto ' + pack.name);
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
      : 'Scegli un pacchetto o aggiungi i simboli uno alla volta.';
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

  toggle.addEventListener('click', () => setExpanded(panel.hidden));
  usePack.addEventListener('click', () => {
    if (usePack.getAttribute('aria-disabled') === 'true') return;
    chosen = new Set(pack.ids);
    showFieldError('group-symbol-error', '');
    render();
  });
  packPicker.addEventListener('click', () => showPackMenu(packMenu.hidden, true));
  packPicker.addEventListener('keydown', event => {
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    showPackMenu(true, true);
  });
  options.addEventListener('click', event => {
    const option = event.target.closest('button');
    if (!option) return;
    pack = symbolPacks.find(item => item.id === option.value);
    search.value = '';
    limit = resultsPerPage;
    renderPack();
    showPackMenu(false);
    packPicker.focus({ preventScroll: true });
  });
  options.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      showPackMenu(false);
      packPicker.focus({ preventScroll: true });
      return;
    }
    const items = [...options.children];
    const current = items.indexOf(document.activeElement);
    const next = {
      ArrowUp: (current - 1 + items.length) % items.length,
      ArrowDown: (current + 1) % items.length,
      Home: 0,
      End: items.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items[next].focus();
  });
  const packWrap = packPicker.parentElement;
  packWrap.addEventListener('focusout', event => {
    if (!packWrap.contains(event.relatedTarget)) showPackMenu(false);
  });
  document.addEventListener('click', event => {
    if (!packMenu.hidden && !packWrap.contains(event.target)) showPackMenu(false);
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
