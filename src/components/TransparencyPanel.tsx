import Collapsible from './Collapsible'

export default function TransparencyPanel() {
  return (
    <Collapsible id="transparency-body" title="Come funziona e quali sono i limiti reali" level={2} className="transparency">
      <div className="transparency-body">
        <section>
          <h3>Dove avviene il lavoro</h3>
          <p>
            Tutto avviene in questa pagina, nel tuo browser. Le foto e i testi non vengono caricati su nessun server. La
            pagina scarica solo il proprio codice e i caratteri tipografici. L'unica eccezione è l'aggancio a un modello
            LLM nel modulo testi: è spento e lo attivi tu, indicando un indirizzo.
          </p>
        </section>

        <section>
          <h3>Pixel intatti (impostazione predefinita)</h3>
          <p>
            Il file viene riscritto togliendo i blocchi di metadati: EXIF (posizione GPS, modello e numero di serie della
            fotocamera, date), XMP, IPTC, commenti, testi PNG, Content Credentials C2PA e, se vuoi, il profilo colore. I
            dati dell'immagine vengono copiati byte per byte: nessuna ricompressione, nessuna perdita di qualità. Dopo la
            pulizia il file prodotto viene riletto da capo per verificare che non sia rimasto nulla.
          </p>
          <p>
            Questa modalità non tocca i pixel, quindi non rimuove filigrane invisibili inserite nei pixel stessi, come
            SynthID di Google: quelle sopravvivono a qualunque pulizia dei metadati.
          </p>
        </section>

        <section>
          <h3>Modalità anti-riconoscimento</h3>
          <p>Disattivando "Pixel intatti", l'immagine viene ridisegnata e ricodificata. Le trasformazioni scelte alterano:</p>
          <ul>
            <li>la griglia dei pixel, con un ricampionamento leggero;</li>
            <li>le alte e medie frequenze e i micro-pattern, con micro-rumore e jitter;</li>
            <li>gli hash percettivi (pHash, dHash) usati per trovare copie della stessa foto;</li>
            <li>l'allineamento spaziale, con micro-ritaglio e micro-rotazione;</li>
            <li>i canali colore, con rumore anche sulla crominanza.</li>
          </ul>
          <p>La ricodifica elimina anche eventuali dati nascosti fuori dai blocchi di metadati noti.</p>
        </section>

        <section>
          <h3>Cosa non può garantire</h3>
          <p>
            Nessuna trasformazione fatta nel browser rende una foto immune dalla visione artificiale. Il riconoscimento
            facciale e i rilevatori addestrati su enormi quantità di immagini guardano il contenuto, non i singoli pixel:
            una foto che resta quasi identica a occhio resta riconoscibile anche per loro. Queste modifiche rendono più
            difficile il confronto automatico tra copie e alcuni tracciamenti, ma non promettono l'anonimato.
          </p>
          <p>
            Anche l'indice AI del modulo testi è una stima euristica: non prova chi ha scritto un testo.
          </p>
        </section>
      </div>
    </Collapsible>
  )
}
