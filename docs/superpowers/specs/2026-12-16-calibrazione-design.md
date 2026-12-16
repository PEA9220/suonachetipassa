# Calibrazione: battuta a vuoto e modalità automatica — design

Data: 2026-12-16. Aggiorna la sezione "Calibrazione" di `2026-10-31-app-violino-design.md`.

## Perché

La calibrazione attuale fa partire 8 click a 60 BPM subito dopo "Inizia" e li misura tutti. Sui primi click il
violinista non può prevedere l'attacco: la misura include il tempo di reazione e la latenza risulta gonfiata.
Il giudizio sul ritmo segna così in ritardo note suonate a tempo.

Due interventi:

1. **Con il violino**: una battuta a vuoto di metronomo prima dei click misurati, per entrare nel tempo.
2. **Automatica**: il telefono emette un segnale dall'altoparlante, lo riascolta dal microfono e misura il ritardo,
   senza bisogno di suonare.

## Obiettivi

- Misura della latenza senza il tempo di reazione iniziale.
- Una seconda modalità oggettiva, ripetibile, che non dipende da come si suona.
- Entrambe salvano lo stesso valore usato dalla valutazione del ritmo; vale l'ultima misura.

## Non obiettivi

- Nessuna modifica all'ascolto degli esercizi, alla segmentazione in note o alla valutazione.
- Nessuna correzione automatica della differenza tra le due modalità (vedi "Differenza attesa").
- Nessun supporto alla modalità automatica con cuffie o altoparlanti Bluetooth.

## Anti-obiettivi

- Una calibrazione automatica che "riesce" con un numero sbagliato (es. ha agganciato un rumore o un'eco):
  meglio fallire con un messaggio chiaro.

## Approcci considerati

Per il segnale della modalità automatica:

| Approccio | Pro | Contro |
|---|---|---|
| La 440 Hz riconosciuto dal riconoscimento delle note | riusa tutto | precisione di un frame (10–20 ms), confondibile con eco e rumore; scartato dall'utente |
| Click secco con soglia di volume | semplice | un rumore lo falsa facilmente |
| **Sweep + correlazione** (scelto) | precisione sotto il millisecondo, robusto al rumore, gradevole | serve il segnale grezzo del microfono e una correlazione |
| Rumore pseudo-casuale (MLS) | preciso quanto lo sweep | sgradevole, nessun vantaggio a questa distanza |

L'utente ha chiesto un suono ottimizzato per la misura al posto del La fisso; lo sweep è la scelta.

## Schermata Calibrazione

Testo introduttivo breve, poi due pulsanti grandi:

- **Con il violino** — "Suoni un La su ogni click, dopo una battuta di attesa."
- **Automatica** — "Il telefono emette alcuni fischi e li riascolta. Serve silenzio; niente cuffie o Bluetooth."

Durante una misura i pulsanti sono disabilitati, come oggi. A fine misura compare il risultato
("Ritardo: 142 ms") e i due pulsanti restano disponibili per ripetere o cambiare modalità.
Il pulsante "Più tardi"/"Indietro" resta com'è.

## Modalità con il violino

- Sequenza unica di 12 click a 60 BPM, senza interruzioni: 4 di battuta a vuoto (il primo accentato, come il
  conteggio degli esercizi) e 8 misurati.
- Durante la battuta a vuoto lo schermo mostra i battiti 1-2-3-4 che si accendono uno alla volta, come in
  `runAttempt` (`src/ui/exercise.ts`); poi compare "Suona".
- La latenza si calcola con `computeLatency` solo sugli istanti degli 8 click misurati. Regole invariate:
  abbinamento entro ±400 ms, almeno 6 abbinamenti, mediana. Contano solo i La riconosciuti, come oggi.
- Un La suonato durante la battuta a vuoto non sposta la misura (il 4° click a vuoto dista 1000 ms dal primo
  misurato, fuori dalla finestra di ±400 ms).
- Fallimento: messaggio `calibrationFailed` attuale.

## Modalità automatica

### Segnale

- Sweep logaritmico (frequenza che sale esponenzialmente) da 1 kHz a 6 kHz, durata 100 ms, rampe di 5 ms in
  ingresso e in uscita per evitare scatti.
- Generato una volta come `AudioBuffer` alla frequenza del contesto audio e riprodotto con
  `AudioBufferSourceNode` programmati sull'orologio del contesto (lo stesso del microfono).
- 8 sweep, uno ogni 500 ms, il primo dopo 400 ms (il microfono appena acceso può perdere l'inizio); coda di ascolto di 700 ms, così la finestra di ricerca dell'ultimo sweep è tutta registrata.
- Volume: ampiezza di picco 0,5 (chiamata del costruttore: deve essere ben udibile da un telefono sul leggio senza
  distorcere; da ritoccare dopo le prove).

### Registrazione grezza

- Il `Listener` riceve già blocchi da 1024 campioni ogni `HOP_MS` (10 ms) dal worklet `frame-capture`.
  La modalità automatica ha bisogno del segnale continuo con l'istante di ogni campione sull'orologio audio.
- Scelta lasciata al costruttore: ricostruirlo dagli ultimi `hop` campioni di ogni blocco, oppure aggiungere al
  worklet un'uscita grezza. Vincolo: l'ascolto degli esercizi non cambia comportamento.
- Se nella registrazione mancano campioni (salto nell'orologio tra blocchi), la misura fallisce.

### Misura

- Per ogni sweep emesso all'istante `e_k`, si cerca l'arrivo nella finestra `[e_k − 20 ms, e_k + 400 ms]` della
  registrazione.
- Correlazione incrociata tra la finestra registrata e lo sweep di riferimento; l'arrivo è il ritardo con il valore
  assoluto massimo. Implementazione (diretta o con FFT) a scelta del costruttore, purché l'analisi delle 8
  finestre resti sotto il mezzo secondo su un telefono medio.
- Uno sweep conta solo se il picco è netto: rapporto tra picco e mediana dei valori assoluti della correlazione
  nella finestra sopra una soglia: 15 (tarata sui test: solo rumore arriva a circa 7, uno sweep 14 dB sotto il rumore a circa 24).
- Latenza = mediana di `arrivo_k − e_k` sugli sweep validi; servono almeno 6 sweep validi su 8.
- La parte di calcolo (correlazione, picco, mediana) sta in `src/core/` senza dipendenze dal browser, come
  `computeLatency`, così è testabile.

### Fallimento

Nuovo messaggio, per esempio `autoCalibrationFailed`: "Non ho sentito abbastanza bene i fischi. Alza il volume,
stacca cuffie o altoparlanti Bluetooth, cerca silenzio e riprova; oppure usa la calibrazione con il violino."

## Salvataggio e schermata iniziale

- `ProgressState` aggiunge `latencyMethod: 'violin' | 'auto' | null`.
- Dati salvati senza il campo (versioni precedenti): si caricano con `latencyMethod: null`, senza azzerare nulla.
  Un valore non valido nel campo si tratta come `null`, non rende illeggibili i dati.
- Schermata iniziale: "Misurato: 142 ms (automatica)" o "(con il violino)"; senza metodo, come oggi.

## Differenza attesa tra le due modalità

La modalità con il violino include il tempo che il riconoscimento impiega a vedere l'attacco di una nota d'arco
e le abitudini di chi suona; quella automatica misura solo il ritardo elettronico altoparlante → microfono.
Ci si aspetta un valore automatico più basso di qualche decina di millisecondi. Va osservato nelle prove reali;
un'eventuale correzione fissa è un lavoro successivo.

## Test

- `computeLatency` con la battuta a vuoto: un La suonato sul 4° click a vuoto non cambia la misura; la misura usa
  solo gli 8 click misurati.
- Sweep: forma del segnale (durata, rampe, frequenze iniziale e finale).
- Misura automatica su segnale simulato: sweep ritardati di un valore noto (es. 87 ms) con rumore aggiunto →
  latenza entro 1 ms; con 3 sweep mancanti → fallimento; solo rumore → fallimento; un'eco più debole e più
  tarda non sposta la misura.
- Ricostruzione del segnale grezzo dai blocchi (se si sceglie quella strada): continuità e istanti corretti;
  salto rilevato.
- `validateState`: dati vecchi senza `latencyMethod` si caricano; valori del campo validi e non validi.

## Lasciato al costruttore

- Ricostruzione del segnale grezzo vs uscita grezza nel worklet.
- Correlazione diretta o via FFT.
- Taratura fine di soglia del picco e volume dello sweep sui test (e poi sulle prove reali).
- Testi esatti dei pulsanti e dei messaggi, nello stile di quelli esistenti.
