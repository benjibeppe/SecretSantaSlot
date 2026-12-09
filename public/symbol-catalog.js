import { BONUS_SYMBOL, classicSymbolIds, symbols } from './game.js?v=catalogo-mobile';

// Keep the order within each pack. The position is part of the stored symbol ID.
const themes = [
  ['calcio', 'Calcio', [
    'Pallone da calcio', 'Scarpino da calcio', 'Coppa dei campioni', 'Cartellino rosso', 'Cartellino giallo',
    'Sciarpa del tifo', 'Guanto del portiere', 'Bandierina del corner', 'Monitor VAR', 'Gol in rete',
  ]],
  ['drink', 'Alcol e Drink', [
    'Spritz', 'Negroni', 'Mojito', 'Margarita', 'Espresso Martini',
    'Gin Tonic', 'Moscow Mule', 'Daiquiri', 'Old Fashioned', 'Tequila Sunrise',
  ]],
  ['birra', 'Birra', [
    'IPA alla spina', 'Boccale di lager', 'Stout scura', 'Blanche', 'Kriek alla ciliegia',
    'Birra in bottiglia', 'Lattina artigianale', 'Spillatore', 'Cono di luppolo', 'Botte di birra',
  ]],
  ['vino', 'Vino', [
    'Vino rosso', 'Vino bianco', 'Flûte di Prosecco', 'Bottiglia di rosé', 'Uva nera',
    'Uva bianca', 'Cavatappi', 'Decanter', 'Tappo in volo', 'Botte di vino',
  ]],
  ['fumo', 'Fumo', [
    'Accendino a scatto', 'Scatola di fiammiferi', 'Sigaro', 'Pipa di legno', 'Narghilè',
    'Svapo', 'Tabacco riscaldato', 'Posacenere', 'Anello di fumo blu', 'Astuccio per sigari',
  ]],
  ['marijuana', 'Marijuana', [
    'Foglia di cannabis', 'Cima viola', 'Canna rollata', 'Grinder lilla', 'Cartine',
    'Bong blu', 'Pipa d’ambra', 'Brownie alla cannabis', 'Barattolo di cime', 'Nuvola di fumo',
  ]],
  ['maledizioni', 'Jujutsu Kaisen', [
    'Benda di Gojo', 'Dito di Sukuna', 'Bambola di Nobara', 'Cani Divini', 'Ruota di Mahoraga',
    'Viola di Gojo', 'Martello di Nobara', 'Lancia invertita', 'Santuario malefico', 'Black Flash',
  ]],
  ['pirati', 'One Piece', [
    'Cappello di Luffy', 'Frutto Gom Gom', 'Jolly Roger di Luffy', 'Thousand Sunny', 'Log Pose',
    'Taglia WANTED', 'Den Den Mushi', 'Le tre spade di Zoro', 'Tesoro dei pirati', 'Pugno Gom Gom',
  ]],
  ['torneo', 'Dragon Ball', [
    'Sfera del Drago', 'Radar del Drago', 'Scouter', 'Aura Super Saiyan', 'Kamehameha',
    'Nuvola Speedy', 'Oozaru', 'Capsula Hoi-Poi', 'Torneo Tenkaichi', 'Shenron',
  ]],
  ['casino', 'Casinò', [
    'Ciliegie', '7 rosso', 'Insegna BAR', 'Diamante blu', 'Campana da casinò',
    'Limone', 'Prugna', 'Ferro di cavallo', 'Asso di picche', 'Fiche rossa',
  ]],
  ['meme', 'Brainrot e Meme', [
    '67 · Six Seven', 'Aura +1000', 'Tasto F', 'NPC', 'Stonks',
    'Tralalero Tralala', 'Tung Tung Tung Sahur', 'Caricamento al 99%', 'Tocca l’erba', 'Ballerina Cappuccina',
  ]],
  ['bologna', 'Bologna e Pratello', [
    'Asinelli e Garisenda', 'Portico bolognese', 'Tortellino', 'Mortadella', 'Tigella',
    'Pignoletto', 'Insegna Pratello', 'Pinta da pub', 'Bici da città', 'Sciarpa rossoblù',
  ]],
  ['arcade', 'Arcade anni ’90', [
    'Cabinato arcade', 'Joystick', 'Gettone arcade', 'Cartuccia da console', 'Cuore pixelato',
    'Navicella a pixel', 'Laser a pixel', 'Coppa High Score', 'Floppy disk', 'Continue?',
  ]],
  ['palestra', 'Palestra e spogliatoio', [
    'Shaker', 'Kettlebell', 'Manubrio', 'Timer del recupero', 'Borsone che straborda',
    'Panca piana', 'Proteine in polvere', 'Ciabatte da doccia', 'Armadietto', 'Corda per saltare',
  ]],
  ['natale', 'Natale fuori controllo', [
    'Panettone esplosivo', 'Maglione con renna strabica', 'Omino di zenzero', 'Lucine annodate', 'Slitta dragster',
    'Calza della Befana', 'Regalo col nastro americano', 'Schiaccianoci sdentato', 'Pandoro sotto la neve', 'Palla di vetro in bufera',
  ]],
  ['apres', 'Après-ski', [
    'Maschera da sci', 'Sci incrociati', 'Snowboard', 'Cabinovia', 'Chalet sulla neve',
    'Vin brûlé', 'Bombardino', 'Scarponi da sci', 'Palla di neve', 'Berretto col pompon',
  ]],
  // Pacchetti Full Color di Nasha (https://nanasha.itch.io/nashas-2200-free-game-icons).
  ['spazio', 'Spazio', [
    'Razzo al decollo', 'Pianeta con anelli', 'Casco da astronauta', 'UFO', 'Robot',
    'Alieno verde', 'Satellite', 'Rover lunare', 'Galassia a spirale', 'Shuttle',
  ]],
  ['sette-mari', 'Pirati dei sette mari', [
    'Veliero pirata', 'Bandiera pirata', 'Tricorno', 'Mappa del tesoro', 'Pappagallo',
    'Ancora', 'Sciabola', 'Forziere', 'Timone', 'Kraken',
  ]],
  ['halloween', 'Halloween', [
    'Zucca intagliata', 'Fantasma', 'Cappello da strega', 'Occhio alato', 'Bara',
    'Libro stregato', 'Specchio infestato', 'Stivali da strega', 'Dolcetti di Halloween', 'Cane fantasma',
  ]],
  ['street-food', 'Street Food', [
    'Cheeseburger', 'Pizza al salame', 'Taco croccante', 'Patatine fritte', 'Ramen',
    'Maki', 'Hot dog', 'Spiedino', 'Popcorn', 'Lattina di bibita',
  ]],
  ['alchimia', 'Pozioni e alchimia', [
    'Calderone', 'Mandragora', 'Fungo luminoso', 'Fiala a teschio', 'Pozione lunare',
    'Occhiali da alchimista', 'Alambicco', 'Barattolo di lucciole', 'Provetta multicolore', 'Piuma di fenice',
  ]],
  ['magia', 'Magia e incantesimi', [
    'Portale magico', 'Libro degli incantesimi', 'Bacchetta a fulmine', 'Scopa volante', 'Tappeto volante',
    'Sfera di cristallo', 'Specchio magico', 'Fulmine in bottiglia', 'Cappello da mago', 'Lampada del genio',
  ]],
  ['tesori', 'Oro e gemme', [
    'Lingotti d’oro', 'Anello con diamante', 'Calice reale', 'Collana di perle', 'Tiara d’argento',
    'Rubino', 'Ametista', 'Uovo gioiello', 'Mucchio di monete', 'Spilla a farfalla',
  ]],
  ['pasticceria', 'Pasticceria', [
    'Croissant', 'Cannolo', 'Macaron', 'Cupcake alla ciliegia', 'Mochi',
    'Churro', 'Cheesecake ai frutti rossi', 'Torta di compleanno', 'Cookie con gocce di cioccolato', 'Crêpe alle fragole',
  ]],
  ['caramelle', 'Caramelle e gelati', [
    'Lecca-lecca arcobaleno', 'Zucchero filato', 'Orsetto gommoso', 'Distributore di gomme', 'Ghiacciolo morsicato',
    'Cono gelato', 'Caramelle colorate', 'Liquirizia rossa', 'Mela caramellata', 'Scatola di cioccolatini',
  ]],
  ['colazione', 'Colazione', [
    'Pancake allo sciroppo', 'Waffle', 'Rotolo alla cannella', 'Marmellata di fragole', 'Muffin ai mirtilli',
    'Toast imburrato', 'Miele', 'Bagel al sesamo', 'Scone con crema', 'Baguette',
  ]],
  ['frutta', 'Frutta tropicale', [
    'Ananas', 'Cocco', 'Mango', 'Papaya', 'Frutto della passione',
    'Durian', 'Litchi', 'Rambutan', 'Fico d’India', 'Guava',
  ]],
  ['caffetteria', 'Caffetteria', [
    'Tazzina di caffè', 'Caffè da asporto', 'Chicchi di caffè', 'Frappè al cioccolato', 'Bubble tea',
    'Tè freddo al limone', 'Succo d’arancia', 'Macchina del caffè', 'French press', 'Teiera rossa',
  ]],
  ['sapori-asia', 'Sapori d’Asia', [
    'Ravioli al vapore', 'Onigiri', 'Nigiri al salmone', 'Tempura di gamberi', 'Involtino primavera',
    'Riso fritto', 'Curry con riso', 'Noodles istantanei', 'Dango', 'Biscotto della fortuna',
  ]],
  ['animali-casa', 'Cani, gatti e altri amici', [
    'Cucciolo di golden retriever', 'Corgi', 'Gatto tigrato', 'Gatto persiano', 'Criceto dorato',
    'Axolotl', 'Coniglio bianco', 'Pesciolino rosso', 'Tartaruga', 'Cocorita',
  ]],
  ['fattoria', 'Fattoria', [
    'Mucca', 'Maiale', 'Pecora', 'Gallo', 'Anatra',
    'Cavallo', 'Fienile rosso', 'Trattore', 'Balla di fieno', 'Spaventapasseri',
  ]],
  ['safari', 'Safari', [
    'Leone', 'Elefante', 'Giraffa', 'Zebra', 'Rinoceronte',
    'Ippopotamo', 'Coccodrillo', 'Ghepardo', 'Camaleonte', 'Suricato',
  ]],
  ['bosco', 'Animali del bosco', [
    'Volpe', 'Orso bruno', 'Cervo', 'Scoiattolo', 'Procione',
    'Lupo', 'Castoro', 'Lince', 'Tasso', 'Istrice',
  ]],
  ['oceano', 'Oceano', [
    'Balena blu', 'Polpo viola', 'Tartaruga marina', 'Squalo', 'Pesce pagliaccio',
    'Medusa', 'Granchio', 'Cavalluccio marino', 'Rana pescatrice', 'Sottomarino',
  ]],
  ['spiaggia', 'Giornata in spiaggia', [
    'Ombrellone', 'Castello di sabbia', 'Tavola da surf', 'Maschera da snorkeling', 'Telo da spiaggia',
    'Salvagente', 'Stella marina', 'Conchiglia', 'Pallone da spiaggia', 'Cocco con cannuccia',
  ]],
  ['giardinaggio', 'Giardinaggio', [
    'Annaffiatoio', 'Cesoie', 'Bustina di semi', 'Serra', 'Carriola',
    'Tubo da giardino', 'Guanti da giardino', 'Pianta di pomodoro', 'Rampicante', 'Bonsai',
  ]],
  ['fiori', 'Fiori e piante', [
    'Rosa rossa', 'Girasole', 'Orchidea', 'Tulipano', 'Cactus in vaso',
    'Monstera', 'Fiori di ciliegio', 'Pianta carnivora', 'Ortensia', 'Strelitzia',
  ]],
  ['tempesta', 'Meteo estremo', [
    'Temporale', 'Tornado', 'Onda gigante', 'Arcobaleno', 'Lava',
    'Aurora boreale', 'Fiocco di neve', 'Tempesta di sabbia', 'Eclissi', 'Geyser',
  ]],
  ['castello', 'Castello medievale', [
    'Castello', 'Ponte levatoio', 'Trono reale', 'Carrozza dorata', 'Cappello da giullare',
    'Spada nella roccia', 'Stendardo reale', 'Tenda del torneo', 'Arazzo del drago', 'Tavola del banchetto',
  ]],
  ['segrete', 'Segrete e passaggi', [
    'Mazzo di chiavi', 'Passaggio nella libreria', 'Portale verde', 'Gabbia sospesa', 'Lampadario a candele',
    'Braciere', 'Botola', 'Cristallo sul piedistallo', 'Scala nel buio', 'Leva segreta',
  ]],
  ['cinema', 'Cinema', [
    'Ciak', 'Biglietto del cinema', 'Cinepresa vintage', 'Sipario rosso', 'Riflettore',
    'Proiettore', 'TV con antenna', 'Poltrona rossa', 'Succo con cannuccia', 'Sacchetto di patatine',
  ]],
  ['rock', 'Rock e vinili', [
    'Chitarra elettrica', 'Batteria', 'Amplificatore', 'Microfono vintage', 'Giradischi',
    'Disco in vinile', 'Plettro', 'Pedale per chitarra', 'Cuffie', 'Cassa acustica',
  ]],
  ['orchestra', 'Orchestra', [
    'Pianoforte a coda', 'Violino', 'Tromba', 'Sax', 'Arpa',
    'Metronomo', 'Tuba', 'Flauto traverso', 'Gong', 'Violoncello',
  ]],
  ['arte', 'Atelier creativo', [
    'Tavolozza', 'Cavalletto', 'Bomboletta spray', 'Album da disegno', 'Volpe origami',
    'Tornio da ceramica', 'Pastelli a cera', 'Tubetto di colore', 'Barattolo di pennelli', 'Inchiostro da calligrafia',
  ]],
  ['tecnologia-retro', 'Tecnologia rétro', [
    'Boombox', 'Musicassetta', 'Telefono a disco', 'Fotocamera istantanea', 'Console portatile',
    'Floppy disk', 'Radio vintage', 'Robot a molla', 'Compact disc', 'Walkie-talkie',
  ]],
  ['officina', 'Officina', [
    'Cassetta degli attrezzi', 'Chiave inglese', 'Trapano', 'Sega a mano', 'Casco da cantiere',
    'Incudine', 'Rullo da pittura', 'Pinze', 'Metro a nastro', 'Magnete a ferro di cavallo',
  ]],
  ['viaggio', 'Viaggio on the road', [
    'Camper', 'Valigia con adesivi', 'Passaporto', 'Mongolfiera', 'Locomotiva a vapore',
    'Motorino', 'Cartolina', 'Gondola veneziana', 'Aereo di linea', 'Mappamondo',
  ]],
  ['sport-misti', 'Sport da campioni', [
    'Pallone da basket', 'Guantoni da boxe', 'Racchetta da tennis', 'Bowling', 'Mazza e disco da hockey',
    'Guantone da baseball', 'Skateboard', 'Racchetta da ping pong', 'Pallina da golf', 'Bersaglio da freccette',
  ]],
  // Le tre fatine sono illustrazioni originali; gli altri simboli sono di Nasha.
  ['fate', 'Fate e animaletti', [
    'Fatina del fuoco', 'Fatina del ghiaccio', 'Fatina del bosco', 'Gatto nel cesto', 'Lepre bianca',
    'Panda rosso', 'Farfalla blu', 'Corona di fiori', 'Fragola al cioccolato', 'Bolla arcobaleno',
  ]],
];

export const symbolPacks = [
  { id: 'classico', name: 'Classico', ids: classicSymbolIds },
  ...themes.map(([id, name, entries]) => ({ id, name, ids: entries.map((_, index) => id + '-' + (index + 1)) })),
];

export const symbolCatalog = new Map([
  ...symbols.filter(([id]) => id !== BONUS_SYMBOL).map(([id, name], index) =>
    [id, { name, sheet: 'classico', index }]),
  ...themes.flatMap(([id, , names]) => names.map((name, index) => [
    id + '-' + (index + 1), { name, sheet: id, index },
  ])),
]);

export function validSymbolIds(ids) {
  return Array.isArray(ids) && ids.length === classicSymbolIds.length &&
    new Set(ids).size === ids.length && ids.every(id => symbolCatalog.has(id));
}

export function symbolSheetUrl(sheet) {
  return new URL('./pacchetto-' + sheet + '.webp?v=ricerca-simboli', import.meta.url).href;
}

const decodedImages = new Set();
const pendingImages = new Map();

function loadImage(url) {
  if (decodedImages.has(url)) return null;
  if (!pendingImages.has(url)) {
    const loading = new Promise(resolve => {
      const image = new Image();
      let settled = false;
      const finish = loaded => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        image.onload = image.onerror = null;
        if (loaded) decodedImages.add(url);
        resolve(loaded);
      };
      const timer = setTimeout(() => finish(false), 12000);
      image.onload = () => {
        if (image.decode) void image.decode().then(() => finish(true), () => finish(false));
        else finish(true);
      };
      image.onerror = () => finish(false);
      image.src = url;
    }).finally(() => pendingImages.delete(url));
    pendingImages.set(url, loading);
  }
  return pendingImages.get(url);
}

export function loadSymbolSheet(sheet) {
  return loadImage(symbolSheetUrl(sheet));
}

export async function loadSlotArtwork(ids = []) {
  const sheets = new Set(['classico', ...ids.map(id => symbolCatalog.get(id)?.sheet).filter(Boolean)]);
  const artwork = [
    ...Array.from(sheets, loadSymbolSheet),
    loadImage(new URL('./babbo-natale-bonus.webp', import.meta.url).href),
    loadImage(new URL('./fiocchi-bonus.svg', import.meta.url).href),
  ];
  if ((await Promise.all(artwork)).includes(false)) {
    throw new Error('Alcuni simboli non si sono caricati. Premi Riprova.');
  }
}

export function paintSymbol(id) {
  const item = symbolCatalog.get(id);
  if (!item) return;
  const graphic = document.createElement('span');
  graphic.className = 'illustration pack-art';
  graphic.setAttribute('aria-hidden', 'true');
  graphic.style.setProperty('--sprite-ratio', '1');
  graphic.style.backgroundImage = 'url("' + symbolSheetUrl(item.sheet) + '")';
  graphic.style.backgroundPosition = (item.index % 5) * 25 + '% ' + Math.floor(item.index / 5) * 100 + '%';
  return graphic;
}
