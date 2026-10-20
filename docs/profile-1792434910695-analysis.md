# Analiza nagrania gracza — 19 października 2026

Źródło: `terra-profile-1792434910695.json`, eksport 20:35:10 czasu polskiego. Analiza odczytuje raport; nie zmienia ustawień, kodu gry ani zapisów świata.

## Potwierdzone obserwacje

- WebGPU / Three r180, terrain v2, bez modów i aktywnych izolacji.
- Render distance 5, detail distance 4, weather Low, render scale 0,5; przy eksporcie canvas 1280 × 652 i cienie wyłączone. Są to ustawienia końcowe raportu, nie historia zmian ustawień.
- 4927 szczegółowych klatek, około 32,5 s. Średni odstęp 6,60 ms, mediana 4,30 ms, p95 12,40 ms, p99 16,60 ms, maksimum 104 ms.
- 14 odstępów powyżej 33,33 ms. Brak odstępu co najmniej 250 ms, odpowiadającego chwilowemu 4 FPS.
- 11 callbacków klatki powyżej 33,33 ms; 8 powyżej 50 ms.
- W tych 11 callbackach łącznie zmierzono 707,0 ms, z czego `render.submit` zajmował 675,8 ms (**95,6%**). Zagnieżdżonych stref nie sumowano do callbacku.

| Strefa                       |     Maksimum | Interpretacja                                |
| ---------------------------- | -----------: | -------------------------------------------- |
| Cały callback klatki         |     103,7 ms | Synchroniczny czas na głównym wątku          |
| `render.submit`              | **102,6 ms** | Wnętrze `renderer.render(scene, camera)`     |
| `game.update`                |       9,1 ms | Cała mierzona aktualizacja gameplayu         |
| `terrain.physics.activation` |       8,5 ms | Wtórny kandydat do wygładzenia               |
| `wildlife.simulation`        |       3,4 ms | Nie wyjaśnia największych zmierzonych blokad |
| `ai.pathfinding`             |       2,2 ms | 42 wyszukiwania                              |
| `chunks.attach`              |       2,0 ms | Cała paczka dołączania na klatkę             |
| `chunks.mesh.create`         |       0,8 ms | 29 utworzonych chunków, średnio 0,19 ms      |

## Konkretne epizody

1. Klatka **4579**: CPU callback **103,7 ms**, `render.submit` **102,6 ms**, `game.update` **0,9 ms**, **0** zadań oczekujących. 89 chunków. Przeglądarka dodatkowo zarejestrowała long task 105 ms. Następna klatka 4580 ma odstęp 104 ms. Odstęp klatki mierzy czas od poprzedniego rozpoczęcia callbacku, więc nie należy automatycznie przypisywać go strefom bieżącego callbacku.
2. Klatki **4495–4497**: render 30,1 / 69,9 / 37,8 ms, bez oczekujących zadań generowania. Problem występuje również po ustabilizowaniu kolejki workerów.
3. Klatki **7032–7038**: sześć długich callbacków 61,7–76,3 ms, z renderem 59,2–73,5 ms, rozdzielonych krótką klatką 7035. Kolejka maleje z 28 do 22 zadań. Czas CPU konstrukcji meshy pozostaje krótki. Streaming może wyzwalać koszt późniejszej inicjalizacji renderowania, mimo że samo utworzenie geometrii jest tanie.

Liczba draw calli w nagraniu zmienia się od 163 do 453, a trójkątów od 339 227 do 946 510. To kontekst do badania pierwszego wyświetlenia zasobów, nie dowód, że sama liczba draw calli powoduje 100 ms skok.

## GPU, workery i pamięć

129 unikalnych próbek GPU: średnio 0,233 ms, maksimum 0,328 ms. Są to asynchroniczne próbki sumy render passes, nie procent wykorzystania GPU ani pełny czas od wejścia CPU do prezentacji obrazu. Próbkowanie 4 Hz może ominąć skok; zachowane stare wartości mają osobne `gpuFrame`. Krótkie próbki nie dowodzą braku oczekiwania na sterownik lub synchronizację.

29 zadań terrain workera: średnio 5,04 ms obliczeń, max 13,6 ms. Łączna latencja średnio 378 ms, max 545,4 ms obejmuje kolejkę/transfer/dostarczenie wyniku; nie jest blokadą głównego wątku o tej długości. Brak wyników generowania jaskiń w tej próbce.

Heap wykazuje wzrosty w okresach przycięć i późniejsze spadki. Dwa spadki >100 MB występują przy callbackach 7,5 i 4,6 ms; sam ten raport nie uzasadnia przypisania największych skoków do GC. Osobna historia pamięci obejmuje około 55 s, czyli dłużej niż nagranie klatek. Początkowe/końcowe 89 chunków i estymaty buforów 73,83 → 69,96 MB nie pokazują narastającego zużycia w tym krótkim okresie; nie jest to pełny test wycieków.

## Wniosek i kolejny pomiar

**Największe zapisane przycięcia spędzają prawie cały czas w synchronicznym wywołaniu renderera na głównym wątku.** Nie ma podstaw, żeby jako główną naprawę wybrać przenoszenie AI do workera lub dalsze obniżanie rozdzielczości. Czas ścienny metody nie mówi, czy CPU wykonuje JS, czy czeka; nie dowodzi uszkodzenia/niewykorzystania GPU.

Hipotezy do rozdzielenia: budowanie grafów TSL/shaderów, tworzenie pipeline'ów WebGPU, inicjalizacja geometrii/bindings i upload, GC oraz oczekiwanie w sterowniku. Obecny raport nie zawiera call stacków ani zdarzeń kompilacji/GC, więc żadna z tych przyczyn nie jest potwierdzona.

Następny pomiar powinien objąć ten sam przejazd trace'em Performance przeglądarki i porównaniem zimnego/ciepłego przejazdu. Alternatywnie należy rozszerzyć diagnostykę renderera o osobne timery i liczniki tworzenia node builders, pipeline'ów, buforów i bindings, z identyfikatorem obiektu/materialu. Dopiero przypisany koszt uzasadnia konkretną optymalizację: przygotowanie zasobów wcześniej, cache lub rozłożenie pracy na klatki.
