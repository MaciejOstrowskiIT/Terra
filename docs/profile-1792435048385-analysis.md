# Nowy świat — analiza nagrania 1792435048385

Źródło: `terra-profile-1792435048385.json`, eksport 19 października 2026, 20:37:28 czasu polskiego. Użytkownik opisuje nagranie jako wykonane prawie bezpośrednio po wejściu do nowego świata. Raport nie zawiera znacznika chwili wejścia, więc czasy poniżej liczone są od pierwszej zachowanej klatki.

## Wynik

**Tym razem uchwycono właściwe, bardzo silne przycięcia: maksymalny odstęp klatek 608,3 ms.** Jest pięć odstępów >=250 ms, czyli chwilowe wartości 4 FPS lub niższe. Występuje ten sam profil co w poprzednim nagraniu, z dużo większą skalą: czas jest zdominowany przez synchroniczne `renderer.render()`.

1557 szczegółowych klatek, 20,19 s, WebGPU, terrain v2, bez modów i aktywnej izolacji. Końcowe ustawienia: render distance 5, detail distance 4, weather Medium, skala 0,5, canvas 1280 × 652, wyłączone cienie. Nie ma historii zmian jakości w trakcie nagrania.

| Metryka                                  | Poprzedni raport 1792434910695 |  Nowy raport |
| ---------------------------------------- | -----------------------------: | -----------: |
| Zachowany czas                           |                        32,50 s |      20,19 s |
| Maksymalny odstęp klatek                 |                       104,0 ms | **608,3 ms** |
| Maksymalny callback                      |                       103,7 ms | **608,8 ms** |
| Maksymalny `render.submit`               |                       102,6 ms | **606,6 ms** |
| Udział renderera w callbackach >33,33 ms |                          95,6% |    **98,0%** |
| Liczba odstępów >=250 ms                 |                              0 |        **5** |

Nie jest to kontrolowane porównanie wydajności: inne światy, widoki i pogoda. Porównanie pokazuje wspólną lokalizację blokad.

## Najmocniejszy dowód

Klatka **8318**, około **2,17 s** po początku zachowanego fragmentu:

- cały callback 608,8 ms;
- `render.submit` 606,6 ms;
- `game.update` 1,6 ms;
- 89 chunków, **0 zadań w kolejce**;
- 303 draw calle, 574 192 trójkąty;
- przeglądarka dodatkowo raportuje long task około 610 ms;
- następna klatka 8319 ma odstęp 608,3 ms.

Inne długie wywołania renderera: **377,3**, **336,8**, **326,4**, **245,8**, **216,6 ms**. Największe występują również przy pustej kolejce workerów. Brak nowych obliczeń w kolejce nie wyklucza inicjalizacji wcześniej wygenerowanych, po raz pierwszy widocznych obiektów.

38 callbacków >33,33 ms zajęło łącznie **5617,1 ms**, z czego renderer **5506,0 ms**. Sumowanie nie obejmuje dodatkowo zagnieżdżonych stref. 41 odstępów przekroczyło 33,33 ms, a 21 przekroczyło 100 ms.

## Pozostałe systemy

| System                    | Maksimum |
| ------------------------- | -------: |
| Aktualizacja gameplayu    |  10,5 ms |
| Aktywacja fizyki terenu   |   9,6 ms |
| Dołączanie chunków        |   3,7 ms |
| Tworzenie mesha chunka    |   2,1 ms |
| Wildlife simulation       |   2,7 ms |
| Weather update            |   0,8 ms |
| Aktualizacja UI profilera |   4,1 ms |

Zapisano 58 wyników workerów terenu, bez generowania jaskiń. Przeniesienie AI do workera nie rozwiąże tych konkretnych 300–600 ms blokad renderera. Wyłączone cienie i końcowa skala 50% również nie uzasadniają obietnicy naprawy przez dalsze zmniejszanie rozdzielczości.

69 unikalnych próbek GPU: średnia **0,280 ms**, maksimum **0,786 ms**. To próbki render passes 4 Hz, a nie wykorzystanie GPU; mogą ominąć skok i nie mierzą CPU kompilacji, przygotowania zasobów ani całej latencji prezentacji. Wartości nie dowodzą błędu GPU.

## Pamięć i rozgrzewanie

Przy klatce 8319 heap maleje o około **202 MB**, a w klatce 8489 o około **237 MB**. Pierwszy spadek występuje podczas 330,3 ms callbacku, drugi przy 12,2 ms. Jest to silny powód do zbadania alokacji/GC, ale pomiar heap nie podaje zdarzeń ani czasu GC i nie przypisuje mu całej blokady. Zużycie dotyczy heap strony, nie wyłącznie zasobów tego świata ani VRAM.

Historia pamięci obejmuje około 193 s i zaczyna się przed tym nagraniem; nie należy traktować jej początku jako stanu nowego świata. W samym oknie klatek estymata buforów zmienia się z około 72,58 do 77,48 MB, nadal przy 89 chunkach. Krótki raport nie rozstrzyga wycieku przy zmianie światów.

W ostatnich 5 s zachowanego fragmentu maksymalny odstęp maleje do 37,5 ms; największe skoki są wcześniej. Jest to zgodne z hipotezą kosztu pierwszego użycia, ale zmiany widoku/obciążenia również mogły poprawić wynik. Brak kontrolowanego powtórzenia tej samej trasy.

## Co pozostaje nieustalone

Potwierdzone jest miejsce blokady: główny wątek wewnątrz renderera. Mierzony czas ścienny nie mówi, czy w tym czasie CPU wykonuje JS, kompiluje, czeka na sterownik, czy jest zatrzymany przez GC/scheduler.

Najważniejszy następny krok: osobne pomiary budowania TSL/node builders, tworzenia pipeline'ów WebGPU, inicjalizacji geometrii/bindings i transferów, z identyfikatorem obiektu/materialu, oraz browser trace dla zdarzeń GC/kompilacji. Nie ma potrzeby kolejnego nagrania samym ogólnym timerem: dwa raporty już jednoznacznie wskazują tę samą szeroką fazę.
