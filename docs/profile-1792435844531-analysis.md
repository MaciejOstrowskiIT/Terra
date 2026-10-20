# Weryfikacja po kolejce przygotowania roślinności

Źródło: `terra-profile-1792435844531.json`, 19 października 2026, eksport 20:50:44 czasu polskiego. 3702 szczegółowe klatki, 30,48 s, seed `dupa2`. Porównanie z raportem `1792435048385`: ten sam seed i końcowe ustawienia WebGPU / render 5 / detail 4 / Medium / skala 0,5 / canvas 1280 × 652 / bez cieni. Trasa, widok i moment początku nie są kontrolowanym powtórzeniem. Nagranie zaczyna się od ID 238, zatem nie obejmuje wszystkich pierwszych klatek po załadowaniu świata.

## Wynik porównania

| Metryka                    | Przed poprawką, 20,19 s | Po poprawce, 30,48 s |
| -------------------------- | ----------------------: | -------------------: |
| Największy odstęp klatek   |                608,3 ms |          **95,9 ms** |
| p99 odstępów               |                145,8 ms |          **25,0 ms** |
| p95 odstępów               |                 20,9 ms |              20,8 ms |
| Odstępy >100 ms            |                      21 |                **0** |
| Odstępy >=250 ms           |                       5 |                **0** |
| Największy callback CPU    |                608,8 ms |          **93,8 ms** |
| Największy `render.submit` |                606,6 ms |          **40,3 ms** |

W zarejestrowanym fragmencie nie wracają poprzednie 250–600 ms blokady. Rozłożenie przygotowania działa, ale nie jest dowodem braku wszystkich problemów na innych trasach lub przed pierwszą zachowaną klatką. p95 pozostaje podobne, ponieważ pojedyncze przygotowanie paczki nadal kosztuje CPU.

## Kolejka i bieżąca płynność

288 wywołań `render.preparation`: średnio **12,0 ms**, max **17,1 ms**. 295 wywołań budowy grafu: średnio 11,39 ms, max **15,7 ms na jedno wywołanie**. W jednej klatce suma kilku grafów może być większa, bo `frames[].zones` przechowuje ich sumy, a `systems[].max` maksimum pojedynczego wywołania.

Na początku oczekuje 106 zadań; na końcu kolejka jest pusta, preparation jest włączone i ma **0 błędów**. Bieżące `rendererDiagnostics.enabled: false` oraz `gpu: null` opisują stan podczas eksportu po zatrzymaniu, a nie brak szczegółowych pomiarów w nagraniu. Wszystkie zachowane klatki są `detailed`; zawierają realne strefy i 120 unikalnych próbek GPU.

| Grupa klatek             | Liczba | Średni odstęp |     p95 | Średni callback CPU |
| ------------------------ | -----: | ------------: | ------: | ------------------: |
| Z przygotowaniem paczki  |    288 |      21,79 ms | 25,1 ms |            19,40 ms |
| Bez przygotowania paczki |   3414 |       7,10 ms | 12,5 ms |             4,84 ms |

To obserwacja dwóch grup, nie A/B tego samego widoku. Wskazuje koszt stopniowego przygotowania, nie izolowany przyrost wywołany wyłącznie kolejką. Do 240 FPS potrzebny jest odstęp około 4,17 ms; obecny koszt CPU całej klatki często przekracza ten budżet. Usunięcie długich przycięć nie oznacza automatycznie stałych 240 FPS.

## Pozostały pojedynczy duży skok: dołączenie jaskini

Klatka **1518**, około **10,01 s** od początku fragmentu, ma callback **93,8 ms**, który rozkłada się na trzy kolejne główne fazy:

1. **`game.update`: 43,6 ms**. Wewnątrz: dołączenie jaskini 42,6 ms, w tym tworzenie colliderów 36,3 ms łącznie (najdłuższe pojedyncze wywołanie 36,1 ms), cięcie powierzchni i odbudowa detali.
2. **`render.preparation`: 9,9 ms** — jedna przygotowywana paczka roślinności.
3. **`render.submit`: 40,3 ms** — inicjalizacja/render nowo dostępnych obiektów. Suma `render.nodes.build` ze wszystkich faz tej klatki wynosi 42,9 ms; obejmuje również graf przygotowywanej paczki, więc nie wolno dodać jej ponownie do powyższych faz. Same zachowane rekordy ostatnich 96 wolnych operacji zaczynają się później, dlatego raport nie zachował tekstowych ID grafów z tej klatki.

Następna klatka 1519 ma odstęp **95,9 ms**. Przeglądarka potwierdza long task około 95 ms. Zbieżność z dołączeniem jednego wyniku cave workera wskazuje konkretny kolejny obszar pracy: aktywację collidera jaskini i przygotowanie jej renderowanych obiektów. Nie ma potrzeby przypisywania tego spadku AI.

Cave worker obliczał region `-1,-1` przez **414 ms poza głównym wątkiem**. Tego czasu nie należy mylić z blokadą 414 ms gry: koszt głównego wątku pojawia się dopiero przy integracji gotowego wyniku.

## Dalsze obserwacje i priorytety

- UI profilera potrafi kosztować do **9,2 ms** przy odświeżeniu. W klatce 3657 zajęło 8,8 ms, z 16,7 ms całego callbacku. Wpływa na diagnostyczny przebieg i 240 FPS, choć nie wyjaśnia poprzednich 600 ms. Warto ograniczyć częstotliwość/zakres odrysowania tabel lub porównać z wyłączonym panelem.
- 120 unikalnych próbek GPU: średnio **0,203 ms**, max **0,393 ms**. To próbki render passes 4 Hz; nie mierzą wykorzystania GPU ani wszystkich synchronizacji.
- Pamięć dołączonych buforów wzrosła z około 77,56 do 81,65 MB. W tym czasie dołączono region jaskini. Sama ta różnica nie dowodzi wycieku. Heap i historia pamięci obejmują inne okno niż zachowane klatki.
- Kolejny priorytet: przygotować materiały/obiekty jaskini przed jej pierwszym renderem i ograniczyć koszt jednorazowej aktywacji collidera. Ewentualne porcjowanie/LOD fizyki musi zachować szczelność wejścia oraz grunt pod graczem; nie należy po prostu wyłączyć collidera.
- Dalszy cel po usunięciu skoku jaskini: zmniejszyć całkowitą liczbę/koszt budowanych grafów i bazowy CPU renderingu. Sama kolejka rozkłada tę pracę, nie usuwa jej.

Analiza raportu; bez zmian kodu gry w tym kroku i bez ponownego uruchamiania testów.
