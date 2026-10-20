# Stage 12.5 — Performance DevTools

Profiler jest diagnostyką istniejącej gry. Ten etap nie zmienia generatora, rendererów, parametrów fizyki, jakości ani zapisów. Najpierw zebrano pomiary; poniższe priorytety optymalizacji wynikają z tych pomiarów, a nie z założenia, że każdy spadek FPS powodują chunki.

## Obsługa

| Sterowanie                                           | Działanie                                                                                                                 |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **F9**                                               | Kompaktowy HUD: bieżący/średni FPS, 1% low, odstępy klatek, CPU, próbka GPU, draw calle, trójkąty, obiekty, chunki i heap |
| **F10**                                              | Pełne Performance DevTools; zwalnia Pointer Lock i blokuje skróty gry podczas obsługi panelu                              |
| **Escape / Close**                                   | Zamyka panel i przywraca właściwy stan wejścia; otwarty wcześniej ekwipunek pozostaje otwarty                             |
| **Settings → Performance profiler**                  | Te same przełączniki, gdy klawisze funkcyjne przechwytuje system                                                          |
| **Recording → Start new recording (background CPU)** | Czyści historię i włącza szczegółowy zapis w tle. Zamknij F10, wejdź do świata i przejdź trasę                            |
| **Stop background recording / Pause capture**        | Zatrzymuje klatki i strefy CPU; historia pozostaje dostępna, a okno czasu kotwiczy się na ostatniej klatce                |
| **JSON / CSV**                                       | Pobiera lokalny raport; nic nie jest automatycznie wysyłane                                                               |

Zacznij od nagrania 20–60 sekund normalnego ruchu z przekroczeniem granicy chunków i powrotem. Otwórz F10, zatrzymaj zapis i przejrzyj **Timeline → wybrana klatka**, **CPU**, **Chunks** oraz **Scene**. Nie wystarczy średni FPS: pojedyncze 70–90 ms odstępy są odczuwalne także przy średniej bliskiej 240 FPS.

F9 samodzielnie wybiera lekki tryb, bez zagnieżdżonych timerów i zapytań GPU. F10 lub jawnie uruchomione nagrywanie w tle wybiera tryb szczegółowy. Ukrycie HUD-u nie zatrzymuje świadomie rozpoczętego nagrywania w tle; użyj przycisku Stop. Przy zamkniętym panelu i wyłączonym HUD/nagrywaniu wrappery metod są usuwane. Pamięć ostatniego nagrania pozostaje ograniczona do pojemności buforów.

Panel jest ciemny, skalowalny przez róg i przełączany pomiędzy dokowaniem a oknem przez **Dock / float**. Domyślnie pozostaje ukryty także w buildzie produkcyjnym. Oryginalny panel ustawień nadal działa.

## Co mierzą liczby

| Metryka              | Źródło i granice                                                                                                                                                                         |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Odstęp klatek / FPS  | Surowa różnica timestampów pętli renderowania; nie jest przyciętym `dt` symulacji                                                                                                        |
| Średni FPS           | `1000 / średni odstęp klatek`                                                                                                                                                            |
| 1% low               | `1000 / średni odstęp najwolniejszego 1% klatek`                                                                                                                                         |
| CPU callback         | Bezpośredni pomiar całego callbacku klatki; obejmuje działającą diagnostykę, nie obejmuje wszystkich zadań procesu przeglądarki pomiędzy callbackami                                     |
| Strefy CPU           | `performance.now()` wokół rzeczywistych funkcji; timery zagnieżdżone mają czas inclusive i exclusive                                                                                     |
| GPU                  | Asynchroniczna suma timestampów przebiegów renderowania dla próbkowanej klatki; oddzielne ID klatki próbki, maks. 4 odczyty/s i jeden odczyt oczekujący                                  |
| Rendering submission | Czas JavaScript wewnątrz `renderer.render()`, obejmujący jego synchroniczną pracę; to nie jest czas GPU                                                                                  |
| Worker compute       | Czas wykonania okna generowania mierzony w workerze, niezależny od FPS. Nie jest pomiarem planisty CPU systemu operacyjnego                                                              |
| Task latency         | Czas od zakolejkowania żądania do dostarczenia odpowiedzi na główny wątek; obejmuje kolejkę, transfer i opóźnienia dostarczenia                                                          |
| Mesh create / attach | CPU konstrukcji i dołączenia geometrii. Nie jest izolowanym pomiarem transferu GPU                                                                                                       |
| IndexedDB            | Osobno inicjująca praca synchroniczna i asynchroniczna latencja Promise; latencja nie jest podpisana jako CPU                                                                            |
| Heap                 | `performance.memory.usedJSHeapSize`, gdy przeglądarka to udostępnia; obejmuje więcej niż same bufory gry i podlega GC                                                                    |
| Bufory geometrii     | Estymata bajtów dołączonych ArrayBufferów, z deduplikacją i buforami instancji; nie jest całkowitym VRAM                                                                                 |
| Tekstury             | Liczniki zasobów Three oraz estymaty bezpośrednich referencji materiałów. Tekstury ukryte w grafach TSL nie są rekurencyjnie liczone; 0 bajtów tej estymaty nie oznacza 0 używanego VRAM |

**Nie sumuj parent i child zones jako całkowitego CPU.** `game.update` zawiera m.in. fizykę, pogodę i część UI; inne UI jest aktualizowane po wysłaniu renderu. Czas całego callbacku jest mierzony niezależnie. Zdarzenia workerów/IndexedDB mogą też inicjować się poza callbackiem klatki.

Odstęp klatki `n` obejmuje pracę poprzedniego callbacku i oczekiwanie przeglądarki. Dlatego przy skoku sprawdź również poprzednie klatki. Detektor zapisuje osiem ostatnich próbek, kolejki, liczbę chunków/obiektów, draw calle i dostępny heap. Duże rzeczywiste czasy `render.submit`, mesh creation lub collider creation dostają osobne wpisy. Zdarzenia stutter są ograniczone czasowo, a wszystkie zachowane odstępy nadal są w ring bufferze. Nie przypisuje się automatycznie przyczyny GC lub kompilacji shaderów bez dowodu.

## Zakładki

- **Overview:** budżety 16,67/33,33 ms, wskaźniki, ostrzeżenia, izolacja oraz A/B. Progi draw calli i trójkątów są wskazówką do sprawdzenia, a nie uniwersalnym limitem GPU.
- **Timeline:** 10/30/60 s, wybór klatki, jej zapisane strefy i kontekst, p95/p99 oraz dziennik zdarzeń.
- **CPU:** last, średnia, p95, maksimum, liczba wywołań, sumy inclusive/exclusive. Percentyle i średnia obejmują ostatnie 256 wywołań danej strefy; sumy i maksimum są od Clear.
- **GPU:** rzeczywisty backend, rozdzielczość fizycznego canvasu, pixel ratio, draw calle, trójkąty, render calls, compute calls, stan shadow map i próbki GPU.
- **Scene:** grupy i hierarchia, wyszukiwanie po nazwie/typie/ID, ranking statycznej złożoności, wybór obiektu i podświetlenie bounding box. Metadane obejmują pozycję, geometrię, materiały, przezroczystość, shadow flags i culling. InstancedMesh jest wybierany jako cały batch.
- **Chunks:** osobne kolejki/aktywne zadania terenu i jaskiń, compute mean/p95/max, latencje oraz odrzucone/anulowane zadania. Overlay koloruje siatkę według kosztu generowania, trójkątów, LOD, pamięci lub loaded/pending status. Wysokość obrysu jest orientacyjna; nie jest geometrią kolizji.
- **Physics:** ciała, aktywne ciała Rapier, collidery, trimeshe, zapytania i character controller. Toggle włącza istniejący debug Rapier. Wewnętrzne broadphase/narrowphase timings nie są wymyślane.
- **AI:** aktywne gatunki, uśpione rekordy, rzeczywiste czasy decision ticks, ich ostatnia częstotliwość wywołań, nawigacja, zapytania widoczności, próby odzyskania drogi i stany encji. Częstotliwość liczona jest z ostatnich do 256 wywołań; nie oznacza aktywności podczas późniejszej pauzy. Per-entity CPU jest N/A, jeśli mierzono tylko gatunek.
- **Effects:** aktywne cząstki/splashe, światła, rozdzielczość i osobne strefy chmur, powierzchni, opadów, błyskawic i jaskiniowych efektów.
- **Memory:** trend 1 Hz, do godziny, heap i oszacowania buforów, checkpointy trasy oraz wskazówki możliwego wzrostu wymagającego sprawdzenia. Wzrost sam w sobie nie dowodzi wycieku.
- **Recording:** start/stop/clear oraz JSON/CSV. Live liczniki kolejek i trend pamięci mogą nadal się odświeżać przy zatrzymanych klatkach.

## Izolacja i A/B

Izolacja wizualna obejmuje drzewa, trawę, skały/dekoracje, render zwierząt, opady, chmury, wodę, światła dynamiczne, dekoracje jaskiń, płomienie budynków, fog, wiatr, mokre/śnieżne powierzchnie i lightning visuals. **Collidery pozostają aktywne.** AI/navigation ma odrębny, wyraźnie opisany przełącznik symulacji. Deszcz i śnieg korzystają ze wspólnego batcha; ich osobne przełączniki wybierają dominujący rodzaj opadu. Ustawienia izolacji nie trafiają do zapisów.

Zmiany renderowania nakładają się dopiero przed renderem i są odwracane przed następnym update gry. Zamknięcie panelu, anulowanie testu i dispose przywracają stan. Fizyczne debugowanie również odzyskuje poprzedni stan po zamknięciu panelu.

**Run A/B:** wybierz jedną cechę i 3–30 sekund na fazę. Kamera i rozdzielczość są ustalone, auto render scaling tymczasowo wyłączony, zegary survivalu/pogody i AI zatrzymane. Streaming i podtrzymanie fizycznego gruntu nadal działają. Każda faza ma co najmniej 2 s rozgrzewki; próbki czekają na pustą kolejkę. Test kończy się błędem po 30 s bez ustabilizowania streamingu. Opcjonalny yaw sweep powtarza tę samą funkcję czasu kamery bez przemieszczania gracza. Zamknięcie/ukrycie strony lub zmiana świata anuluje test i przywraca stan.

**Profiler overhead: off vs detailed** porównuje wyłączoną diagnostykę z pełnym trybem. W obu fazach pozostaje niewielki sampler samego eksperymentu. W fazie off pełne UI/timery/GPU queries są wyłączone, a status eksperymentu odświeża się tylko raz/s. Wynik jest obserwowaną różnicą całego callbacku, nie dokładnym kosztem pojedynczego timera. Porównanie cech graficznych również pokazuje korelację, nie izolowane GPU ms obiektu.

## Ograniczenia i narzut

Bufory są ograniczone: 16 384 klatki, 120 zdarzeń, 512 wyników workerów, 160 nazw stref, 256 liczników, 48 poziomów timera i 3600 punktów pamięci. Przy bardzo wysokim FPS pełne 60 s może przekroczyć pojemność klatek; UI pokazuje faktyczną liczbę próbek. A/B przechowuje maks. 7200 próbek na fazę. Czas GPU jest N/A bez `timestamp-query` / `EXT_disjoint_timer_query_webgl2`; heap jest N/A bez API przeglądarki.

Skan sceny jest cache'owany i wykonywany najwyżej co 1,5 s, poza jawnym Refresh. Ograniczenie skanu to 6000 obiektów, a tabela naraz pokazuje do 200 wyników. Podświetlenie/overlay dodaje własne debug draw calle. Nie ma pomiaru dokładnego GPU czasu pojedynczego obiektu, całkowitego VRAM, wszystkich alokacji drivera, wewnętrznego podziału Rapier ani liczby hardware render passes/workgroups. Common Three Info podaje render/compute calls, co jest inaczej podpisane.

W repozytorium nie ma osobnego menedżera POI ani pipeline'u postprocessingu. Te pozycje są N/A; opuszczone kopalnie należą do Caves/Buildings. Wzorce timingów pierwszej inicjalizacji renderera przed stworzeniem narzędzi wymagają zewnętrznego trace przeglądarki. Backend WebGL 2 ma obsługę właściwych liczników i opcjonalnych timerów, ale nie był sprawdzony na urządzeniu w tej sesji.

Podczas nagrywania ponownie wykorzystuje się sloty klatek, stos timerów i rekordy przywracania izolacji. Główna pętla nie wykonuje per-frame rekurencyjnego skanu sceny ani synchronicznych odczytów GPU. UI aktualizuje się co 250 ms. Kontrolki, wartości edycji, otwarte sekcje i przewijanie pozostają stabilne przy odświeżaniu tabel.

## Rzeczywiste pomiary i dalsze priorytety

Test: WebGPU, Three r180, 1280×720, DPR 1, seed `profiler-stage12`, terrain v2, render distance 8, detail 3, weather Medium/Clear, wyłączone cienie, 213 chunków. Trasa: D 6 s, W 18 s, S 18 s, A 6 s — przekroczenie granicy komórek i powrót w pobliże startu. Nagranie obejmowało też krótkie odcinki postoju i obsługę narzędzi. Pierwsza próbka miała 7200 zachowanych klatek z ~30,7 s; końcowa pojemność profilera została zwiększona do 16 384.

| Pomiar z nagrania ruchu                             |                                    Wynik |
| --------------------------------------------------- | ---------------------------------------: |
| Średni odstęp klatek                                |                                  4,26 ms |
| p95 / p99                                           |                           4,30 / 8,30 ms |
| Maksymalny odstęp                                   |                                  91,7 ms |
| Średni CPU callback zachowanych klatek              |                                  2,12 ms |
| GPU, 122 różne próbki                               |           średnio 0,165 ms; max 0,393 ms |
| Największy zmierzony `render.submit` CPU            |                              **88,1 ms** |
| Mesh creation CPU, 124 dołączenia                   |                               max 1,4 ms |
| Aktywacja fizyki terenu przy zmianie komórki        |                               max 9,7 ms |
| Tworzenie colliderów pojedynczej aktywowanej paczki |                               max 3,7 ms |
| Terrain worker, 124 zadania                         | średnio 5,56 ms; max 20,8 ms computation |
| Największa łączna latencja zadania                  |                 303 ms, obejmuje kolejkę |
| A* nawigacji, 17 wyszukiwań                         |                               max 4,6 ms |

Główne zmierzone długie odcinki są w **CPU wywołania renderera**, z następującymi po nich skokami odstępów klatek. Na tej trasie generowanie w workerach i CPU konstrukcji meshy nie wyjaśniają największych 70–90 ms przycięć. Podejrzenia do rozdzielenia przez browser trace i kolejne izolacje: lazy pipeline/shader compilation, inicjalizacja/upload zasobów, driver submission i GC. Sam pomiar `render.submit` nie rozstrzyga między nimi, a próbkowanie GPU 4 Hz może ominąć pojedynczy skok.

Kontrolowany test narzutu, po 6 s na fazę i 2 s warmup: CPU callback **1,425 → 1,525 ms**, obserwowane **+0,100 ms/klatkę**. Średni odstęp **4,167 → 4,208 ms**, FPS **240,0 → 237,7**. Draw calle i trójkąty pozostały takie same. To krótka próba ustalonego widoku, nie gwarancja narzutu w gęstym lesie lub przy wielu modach.

A/B dekoracji: **133 → 84 draw calle**, **203 256 → 163 022 trójkąty**, CPU callback **1,526 → 1,168 ms**. FPS pozostał około 236, blisko limitu odświeżania; to nie dowód zysku FPS w innej konfiguracji. Pamięć heap w krótkim A/B zależy od GC i nie służy do wyliczania pamięci GPU dekoracji.

Na powrocie liczba chunków nadal wynosiła 213. Estymata dołączonych buforów zmieniła się z 36 586 116 do 36 659 844 B; różnica 73 728 B występuje w grupie Wildlife, po aktywowaniu jej buforów instancji. Heap w obserwowanym okresie spadł z ok. 228 do 163 MB. Krótka trasa nie wykazała niekontrolowanego wzrostu, ale nie zastępuje długiego testu wycieków.

Zalecana kolejność dalszej pracy:

1. Zarejestrować tę samą problematyczną trasę na właściwym seedzie gracza i użyć browser CPU trace przy skokach `render.submit`; oddzielić kompilację, upload, GC i sterownik.
2. Porównać zimny/ciepły przejazd oraz osobno roślinność, przezroczyste opady/chmury i wodę. Nie obniżać bez pomiaru jakości całego świata.
3. Sprawdzić koszt aktywacji Rapier na gęstszych granicach chunków. Pojedyncze 9,7 ms już zużywa znaczną część budżetu 16,67 ms, choć nie było tu głównym 88 ms skokiem.
4. Rozdzielić długą kolejkę od realnego kosztu workera. 303 ms opóźnienia nie oznacza 303 ms blokady głównego wątku.
5. Dopiero na trasach z dużą populacją i jaskiniami analizować AI, cave extraction i instancjonowanie kopalni. W tej próbce nie było aktywnego generowania jaskiń ani burzy, więc nie ma podstaw do ich rankingu z tego nagrania.

Pomiary i wyniki do odtworzenia są lokalnie w:

- [Podsumowanie ruchu i najdroższych stref](stage-12-5-measurements.json)
- [A/B narzutu profilera](stage-12-5-overhead.json)
- [A/B dekoracji](stage-12-5-decoration-ab.json)

To obserwacje z jednej przeglądarki i konfiguracji, a nie benchmark każdego urządzenia ani potwierdzenie naprawy problemu użytkownika. W tym etapie nie wprowadzono szerokich optymalizacji gameplayu.

## Architektura i zmienione pliki

| Pliki                                                                                                                                                           | Odpowiedzialność                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `src/profiling/PerformanceProfiler.ts`, `RingBuffer.ts`                                                                                                         | Bufory, zagnieżdżone timery, statystyki, zdarzenia, zadania workerów                                                              |
| `Instrumentation.ts`, `EngineProfiler.ts`                                                                                                                       | Wrappery zakładane tylko w trybie szczegółowym, integracja gry, bezpieczeństwo wejścia i pomiary callbacku                        |
| `RendererMetrics.ts`                                                                                                                                            | Common Info r180, backend/canvas i asynchroniczne GPU timestamps; czyszczenie cache'owanego canvas timestamp descriptor po próbce |
| `SceneInspector.ts`, `ProfileTags.ts`, `ChunkDebugView.ts`                                                                                                      | Cache sceny, koszt zasobów, metadata/bounds i overlay chunków                                                                     |
| `IsolationController.ts`, `PerformanceComparison.ts`                                                                                                            | Odwracalne zmiany renderowania, osobna izolacja AI i eksperymenty A/B                                                             |
| `PerformanceRecorder.ts`, `PerformanceDevToolsUI.ts`, `profiler.css`                                                                                            | Raporty lokalne, HUD i panel bez frameworka UI                                                                                    |
| `ModPerformanceAPI.ts`, `src/mods/ModTypes.ts`, `ModLoader.ts`, `api.ts`                                                                                        | Opcjonalne metryki modów z namespacem                                                                                             |
| `src/core/Engine.ts`, `InputManager.ts`                                                                                                                         | Granice klatki, F9/F10, pauza narzędzi i poprawny powrót z Escape                                                                 |
| `src/world/ChunkManager.ts`, `TerrainChunk.ts`, `src/underground/UndergroundChunkManager.ts`, `CaveTypes.ts`, `src/workers/terrain.worker.ts`, `cave.worker.ts` | Telemetria życia zadań, obliczeń, kolejek i anulowania bez zmiany danych generowanego świata                                      |
| `src/wildlife/AnimalNavigation.ts`                                                                                                                              | Licznik faktycznych prób odzyskania drogi                                                                                         |
| `tests/profiler.test.ts`, `README.md`, `docs/modding.md`                                                                                                        | Walidacja i instrukcje                                                                                                            |

## Walidacja

`npm test`: **244 testy przeszły**, w tym 27 nowych dla profilera. Pokrywają poprawność rozkładów/percentyli, pojemność i reuse ringów, timery nested/exclusive, wyjątki i przywracanie metod, disabled mode, pauzę historii, częstotliwość wywołań, kontekst stutter, rozdzielenie workerów/async latency, Three Info, brak GPU timerów, throttling/cleanup timestampów, grupowanie i współdzielenie buforów, highlight/dispose, odwracalną izolację, brak zmian rzeczywistego zapisu, A/B/cancel/timeout, JSON/CSV, namespacowane metryki modów i lifecycle workera jaskiń.

`npm run build`: TypeScript strict i build produkcyjny przeszły. Vite nadal ostrzega o dużych bundle'ach Three/Rapier; bundle aplikacji z narzędziami również przekracza próg ostrzeżenia 500 kB. Nie dodano frameworka ani nowych zależności. Początkowa izolacja wykonania blokowała Vitest błędem EPERM dla realpath i lokalny socket Vite; walidacja/testowy serwer zostały uruchomione z prawidłowym dostępem do lokalnego procesu.

Browser QA potwierdza F9/F10, szczegółowe nagranie podczas ruchu i powrotu, realne próbki GPU, lokalny eksport JSON oraz kompletne A/B z przywróceniem draw calli. CSV i pozostałe ścieżki mają testy automatyczne; WebGL 2 oraz dłuższe przebiegi z burzą/głębokimi jaskiniami wymagają dodatkowych pomiarów.

![Performance DevTools w działającej grze](stage-12-5-profiler.jpg)
