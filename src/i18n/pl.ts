// All Polish UI strings. No user-facing text lives in other modules.

export const pl = {
  appTitle: "Klawe Melodie",
  // Solfege names, from C to H (PRD 4.2).
  solfege: ["do", "re", "mi", "fa", "sol", "la", "si"],
  // Spoken names of the seven sticker colours, for screen readers.
  colourSquareLabel: "Kolor nuty",
  // MIDI status on the home screen (PRD 4.5).
  keyboardConnected: (name: string) => `Klawiatura podłączona: ${name}`,
  noKeyboard: "Brak klawiatury MIDI",
  unnamedPort: "bez nazwy",
  // Temporary demo button (issue 3).
  demo: "Demo",
  noMidiSupport: "Ta przeglądarka nie obsługuje MIDI. Użyj Chrome lub Edge.",
  // Channel probe screen (ADR 0002 point 5).
  actions: {
    openProbe: "Sprawdź kanał",
    heard: "Słyszę!",
    yes: "Tak",
    no: "Nie",
    back: "Wróć",
    play: "Graj",
    again: "Jeszcze raz",
    otherSong: "Inna piosenka",
  },
  // Home screen (PRD 4.3).
  home: {
    songs: "Piosenka",
    modes: "Tryb",
    modeNames: {
      listen: "Posłuchaj",
      findColour: "Znajdź kolor",
      waitForMe: "Poczekaj na mnie",
    },
    tempo: "Tempo",
    tempoValue: (percent: number) => `${String(percent)} %`,
    hints: "Podpowiedzi",
    // Option of issue 34: the 3D view of the right hand on the keyboard.
    handView: "Pokaż ułożenie rąk",
    // Setting "Brzmienie": the sound of the Roland, by Program Change number.
    sound: "Brzmienie",
    soundNames: {
      0: "Fortepian",
      8: "Czelesta",
      10: "Pozytywka",
      73: "Flet",
    },
  },
  // The 3D view of the hand (issue 34).
  hand: {
    label: "Ułożenie prawej ręki na klawiaturze",
    fingerLabel: (finger: number) => `Palec ${String(finger)}`,
  },
  // No song could be loaded from public/songs (ADR 0004).
  noSongs: {
    message:
      "Nie udało się wczytać piosenek. Poproś rodzica o sprawdzenie plików z piosenkami.",
    retry: "Spróbuj jeszcze raz",
  },
  // Done screen.
  done: "Brawo!",
  // On-screen keyboard (PRD D22).
  showKeyboard: "Pokaż klawiaturę na ekranie",
  keyboardLabel: "Klawiatura na ekranie",
  pianoKey: (name: string) => `Klawisz ${name}`,
  probeListen: "Kliknij, gdy usłyszysz dźwięk z klawiatury.",
  probeChecking: "Sprawdzam kanał…",
  probeQuestion: "Czy słyszysz trzy dźwięki?",
  probeSaved: (channel: number) => `Zapisano kanał ${String(channel)}.`,
  // MIDI monitor (PRD D21).
  monitor: {
    title: "Monitor MIDI",
    ports: (input: string, output: string) =>
      `Wejście: ${input} | Wyjście: ${output}`,
    noPort: "brak",
    channel: (channel: number) => `Kanał wyjściowy: ${String(channel)}`,
    empty: "Brak wiadomości",
    recording: "Nagrywanie…",
    actions: {
      record: "Nagrywaj",
      stop: "Stop",
      download: "Pobierz JSON",
    },
  },
} as const;
