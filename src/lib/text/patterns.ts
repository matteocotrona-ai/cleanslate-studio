export interface HiddenChar {
  code: number
  name: string
  id: string
  removable: boolean
  /** Inclusive end of range, when the entry matches a range */
  rangeEnd?: number
}

export const HIDDEN_CHARS: HiddenChar[] = [
  { code: 0x200b, name: 'Zero-width space', id: 'zwsp', removable: true },
  { code: 0x200c, name: 'Zero-width non-joiner', id: 'zwnj', removable: true },
  { code: 0x200d, name: 'Zero-width joiner', id: 'zwj', removable: true },
  { code: 0x2060, name: 'Word joiner', id: 'wj', removable: true },
  { code: 0xfeff, name: 'BOM / Zero-width no-break space', id: 'bom', removable: true },
  { code: 0x00ad, name: 'Trattino soft (soft hyphen)', id: 'shy', removable: true },
  { code: 0x00a0, name: 'Spazio non separabile (NBSP)', id: 'nbsp', removable: false },
  { code: 0x202f, name: 'Spazio stretto non separabile', id: 'nnbsp', removable: true },
  { code: 0x2007, name: 'Spazio numerico (figure space)', id: 'figsp', removable: true },
  { code: 0x180e, name: 'Separatore vocale mongolo', id: 'mvs', removable: true },
  { code: 0x200e, name: 'Marca sinistra-destra (LRM)', id: 'lrm', removable: true },
  { code: 0x200f, name: 'Marca destra-sinistra (RLM)', id: 'rlm', removable: true },
  { code: 0x202a, name: 'Controllo bidi LRE', id: 'lre', removable: true },
  { code: 0x202b, name: 'Controllo bidi RLE', id: 'rle', removable: true },
  { code: 0x202c, name: 'Controllo bidi PDF', id: 'pdf', removable: true },
  { code: 0x202d, name: 'Controllo bidi LRO', id: 'lro', removable: true },
  { code: 0x202e, name: 'Controllo bidi RLO', id: 'rlo', removable: true },
  { code: 0x2066, name: 'Isolato bidi LRI', id: 'lri', removable: true },
  { code: 0x2067, name: 'Isolato bidi RLI', id: 'rli', removable: true },
  { code: 0x2068, name: 'Isolato bidi FSI', id: 'fsi', removable: true },
  { code: 0x2069, name: 'Isolato bidi PDI', id: 'pdi', removable: true },
  { code: 0xe0000, rangeEnd: 0xe007f, name: 'Tag Unicode', id: 'tag', removable: true },
  { code: 0xfe00, rangeEnd: 0xfe0f, name: 'Selettori di variazione', id: 'vs', removable: false },
  { code: 0x0000, name: 'Caratteri di controllo', id: 'ctrl', removable: true },
]

export interface Cliche {
  lang: 'it' | 'en'
  phrase: string
  weight: number
  alternatives: string[]
}

const it = (phrase: string, weight: number, alternatives: string[]): Cliche => ({ lang: 'it', phrase, weight, alternatives })
const en = (phrase: string, weight: number, alternatives: string[]): Cliche => ({ lang: 'en', phrase, weight, alternatives })

export const CLICHES: Cliche[] = [
  it('È importante notare che', 1.5, ['', 'Vale la pena dire che', 'Da notare:']),
  it('In conclusione', 1, ['Alla fine', 'Insomma']),
  it('Nel mondo odierno', 1.5, ['Oggi', 'Adesso']),
  it('Non si tratta solo di', 1.5, ['Non è solo', 'Non è soltanto']),
  it('In sintesi', 1, ['Insomma', 'In breve']),
  it('Inoltre,', 0.7, ['Poi,', 'E', 'In più,']),
  it('Tuttavia,', 0.5, ['Però,', 'Ma']),
  it('Va sottolineato che', 1.5, ['', 'Da dire:']),
  it("In un'epoca in cui", 1.5, ['Oggi che', 'Ora che']),
  it('Svolge un ruolo cruciale', 1.5, ['È molto importante', 'Conta parecchio']),
  it('Un aspetto fondamentale', 1.2, ['Un punto importante', 'Una cosa che conta']),
  it('Approfondire', 1, ['Guardare meglio', 'Capire meglio']),
  it('Nel panorama attuale', 1.5, ['Oggi', 'Adesso']),
  it('In definitiva', 1, ['Alla fine', 'Insomma']),
  it('È fondamentale', 1, ['Serve', 'Bisogna', 'È importante']),
  it("Al giorno d'oggi", 1.2, ['Oggi', 'Ormai']),
  it('Immergiamoci', 1.5, ['Vediamo', 'Partiamo']),
  it('Esploriamo', 1.2, ['Vediamo', 'Guardiamo']),
  it('Sbloccare il potenziale', 1.5, ['Sfruttare le possibilità', 'Usare al meglio']),
  it('È essenziale', 1, ['Serve', 'È importante']),
  it('Vale la pena sottolineare', 1.3, ['', 'Da dire']),
  it('In questo contesto', 0.8, ['Qui', 'In questo caso']),
  it('Un vero e proprio', 0.7, ['Un', 'Davvero un']),
  it('A tutti gli effetti', 0.7, ['Di fatto', '']),
  it('Rivoluzionare il modo in cui', 1.5, ['Cambiare il modo in cui', 'Cambiare come']),
  it('Un viaggio affascinante', 1.5, ['Un percorso', 'Un cammino']),
  it('Navigare le complessità', 1.5, ['Muoversi tra le difficoltà', 'Gestire i problemi']),
  it('Un ricco arazzo', 1.5, ['Un insieme', 'Un mosaico']),
  it('Ricordate che', 0.8, ['', 'Ricorda:']),
  it('Fare la differenza', 0.8, ['Contare', 'Cambiare le cose']),
  it('Pietra miliare', 0.8, ['Svolta', 'Punto fermo']),
  it('Elemento chiave', 0.8, ['Punto chiave', 'Cosa che conta']),
  it('In ultima analisi', 1.2, ['Alla fine', 'In fondo']),
  it('Come abbiamo visto', 0.8, ['Come detto', '']),
  it('Lascia il segno', 0.8, ['Resta', 'Si fa notare']),

  en("It's important to note that", 1.5, ['', 'Note that', 'Worth knowing:']),
  en('In conclusion', 1, ['In the end', 'So']),
  en("In today's world", 1.5, ['Today', 'Now']),
  en("It's not just about", 1.5, ["It's not only about", "It's more than"]),
  en('In summary', 1, ['In short', 'So']),
  en('Moreover,', 0.7, ['Also,', 'And', 'Plus,']),
  en('Furthermore,', 0.7, ['Also,', 'And', 'Plus,']),
  en('Additionally,', 0.7, ['Also,', 'And', 'Plus,']),
  en('delve into', 1.5, ['look at', 'dig into', 'explore']),
  en('plays a crucial role', 1.5, ['matters a lot', 'is key']),
  en('In the ever-evolving', 1.5, ['In the changing', 'In the']),
  en('landscape', 0.8, ['field', 'scene', 'world']),
  en('tapestry', 1.2, ['mix', 'blend']),
  en('testament to', 1.2, ['proof of', 'shows']),
  en('navigate the complexities', 1.5, ['handle the difficulties', 'deal with the details']),
  en('unlock the potential', 1.5, ['make the most of', 'use well']),
  en("Let's dive in", 1.5, ["Let's start", "Let's look"]),
  en('game-changer', 1.2, ['big change', 'breakthrough']),
  en('seamless', 0.8, ['smooth', 'easy']),
  en('robust', 0.8, ['strong', 'solid']),
  en('leverage', 0.8, ['use', 'take advantage of']),
  en('Ultimately,', 0.8, ['In the end,', 'Finally,']),
  en('It is worth noting', 1.3, ['', 'Note that']),
  en('It is important to remember', 1.3, ['', 'Remember:']),
  en('In the realm of', 1.2, ['In', 'Within']),
  en('a myriad of', 1.2, ['many', 'lots of']),
  en('shed light on', 1, ['explain', 'clarify']),
  en('paves the way', 1, ['opens the door', 'makes room']),
  en('At the end of the day', 0.8, ['In the end', 'Basically']),
  en('Whether you are', 0.7, ['If you are', 'If you']),
  en('rich tapestry', 1.5, ['mix', 'blend']),
  en('stands as a', 1, ['is a', 'is']),
  en('a deep dive', 1, ['a close look', 'a look']),
  en('cutting-edge', 0.8, ['modern', 'new']),
  en('play a pivotal role', 1.5, ['matter a lot', 'be key']),
  en('embark on a journey', 1.5, ['start', 'begin']),
]

export const STOPWORDS_IT = new Set(
  'il lo la i gli le un uno una di a da in con su per tra fra e ed o ma che non è sono ho ha hanno mi ti si ci questo questa quello della delle del dei degli nel nella nei sul alla al come più anche se poi quando perché molto suo sua loro era sono stato fatto fare essere'.split(' '),
)
export const STOPWORDS_EN = new Set(
  'the of and to in is that it for as with was on be by this are at from or an have not but they you he she his her we will can has had were which their been more one all would there what so up out if about who get when your into than them only its also these other'.split(' '),
)
