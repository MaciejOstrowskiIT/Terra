# Render spikes — pomiar wnętrza renderera i pierwsza poprawka

19 października 2026. Punkt wyjścia: dwa raporty gracza, w tym klatka 608,8 ms z 606,6 ms wewnątrz `renderer.render()`.

## Ustalona przyczyna w próbie odtworzenia

Dodano adapter diagnostyczny dla zainstalowanego Three r180. Mierzy rzeczywiste wywołania `NodeBuilder.build`, tworzenie programów/pipeline'ów, atrybutów/bindings, upload atrybutów oraz początek/koniec render pass. Wrappery są zakładane tylko podczas szczegółowej diagnostyki i usuwane przy wyłączeniu. Nie zmieniono plików node_modules. Dane zapisują się w standardowym JSON, w `systems`, strefach klatek oraz `rendererDiagnostics`. Ostatnie 96 operacji >=4 ms zachowuje tekstowe ID obiektu/materialu; nie zatrzymuje referencji do chunków.

W osobnym świecie `renderer-diagnosis-02`, Chrome/WebGPU na komputerze użytkownika, przed wprowadzeniem kolejki: **150 budowań grafów TSL**, łącznie **1762,9 ms**, średnio **11,75 ms**, maksymalnie **17,4 ms**. Koszt tworzenia pipeline'ów GPU był w tej próbie znacznie mniejszy: 19 wywołań, łącznie 1,3 ms, maksymalnie 0,3 ms synchronicznie. Przykładowo w klatce 38 budowano wiele grafów dla osobnych paczek drzew, pni, traw, krzewów, skał i roślin jadalnych. Suma tych operacji może blokować jedną klatkę przez setki ms.

Zainstalowany Three `RenderObject.getMaterialCacheKey()` uwzględnia UUID dla `InstancedMesh`; `Nodes.getForRender()` buduje nowy graf przy braku stanu w cache. Dlatego współdzielenie materiałów i geometrii między chunkami nie zapewnia współdzielenia całej inicjalizacji TSL między ich paczkami instancji. Nie zmieniono kluczy cache Three: pominięcie UUID mogłoby błędnie współdzielić zależne od obiektu bufory.

Zachowane wyniki: [tabela przed zmianą](render-internals-before.txt), [kontekst i wolne operacje przed zmianą](render-internals-before.json). To operacje CPU mierzone czasem ściennym. Nie dowodzą, że każdy skok z raportów użytkownika ma identyczną przyczynę.

## Poprawka

`RenderPreparation` otrzymuje paczki roślinności przy dołączaniu/przebudowie chunka. Ukrywa wyłącznie te nowe paczki, a następnie przygotowuje najwyżej **jedną na klatkę**, preferując te blisko kamery i w kadrze. Teren, fizyka, zasoby i ich trwałe identyfikatory pozostają częścią normalnego streamingu.

Przygotowanie odbywa się przez `compileAsync` na **rzeczywistej scenie**, z jej światłami, mgłą i kontekstem renderowania. Tymczasowa warstwa 31 wybiera pojedynczą paczkę; maski kamery/obiektu/świateł, culling oraz render target są przywracane synchronicznie przed normalnym renderem. Jednocześnie może trwać tylko jedna kompilacja. Gotowa paczka staje się widoczna po zakończeniu Promise. Wyniki odłączonych chunków i zakończenia po dispose są odrzucane. Błąd kompilacji jest raportowany i nie zatrzymuje kolejki na stałe.

W próbie kontrolnej tej samej sceny po zmianie: 95 przygotowanych paczek w 99 klatkach; 109 budowań grafów łącznie, z czego 95 przypadało na osobną fazę `render.preparation`, a pozostałe obejmowały początkowe grafy innych materiałów. Największy zmierzony `render.submit` w tym fragmencie: **54,3 ms**. Największa pojedyncza faza przygotowania: **37,6 ms**. Potwierdzono rozłożenie pracy na klatki i ponowne użycie przygotowanych grafów przez właściwy render.

W ponownym uruchomieniu końcowego kodu zapisano 162 przygotowania w 165 klatkach, 176 budowań grafów łącznie; max `render.submit` 69,9 ms, max `render.preparation` 25,4 ms. [Tabela GPU/internals](render-internals-after.txt), [tabela CPU](render-internals-after-cpu.txt), [kontekst i wolne operacje](render-internals-after.json). Pomiary pochodzą z różnych momentów narastającej inicjalizacji, więc ich liczniki nie muszą być równe.

To nie jest porównanie gwarantowanego FPS ani pełna walidacja wszystkich tras. Widoczność karty/odświeżanie okna podczas automatyzacji wpływały na rytm klatek (także odstępy około 1 s przy krótkim CPU callbacku); nie używamy go jako benchmarku FPS. Kamera/stan nie zastępują identycznego kontrolowanego przejazdu z raportów gracza. Przeniesienie kosztu na osobną fazę nie usuwa kosztu CPU — zmniejsza liczbę inicjalizacji wykonywanych naraz.

## Obsługa i ograniczenia

- F10 → GPU → **Renderer internals**: szczegółowe strefy, cache i wolne operacje z ID.
- Standardowe nagrywanie w tle i eksport JSON nadal działają.
- `&profile=render`: automatyczne nagranie od pierwszej klatki pętli gry, po istniejącym ekranie przygotowania silnika.
- `&renderPreparation=off`: opcjonalne wyłączenie kolejki do porównania. Domyślnie kolejka działa; flaga nie jest zapisywana.
- Status świata pokazuje **Preparing vegetation** i liczbę paczek. Roślinność może pojawiać się stopniowo przez kilka sekund lub dłużej przy dużej odległości detali.
- Każda pojedyncza budowa grafu pozostaje synchroniczna i nie może zostać przerwana w połowie przez budżet klatki. Na wolniejszym CPU nadal możliwy jest skok kilkudziesięciu ms.
- Poprawka obejmuje roślinność terenu, nie wszystkie potencjalne inicjalizacje jaskiń, budowli i zmiany materiałów. Dynamiczne zmiany świateł/materiałów mogą wymagać ponownego przygotowania.
- Nie ma podstaw, żeby obiecać brak wszystkich przycięć lub stałe 240 FPS. Dalszym kierunkiem jest redukcja liczby nowych grafów/obiektów instancjonowanych, po osobnym sprawdzeniu raycastingu, transformacji i shaderów; nie należy globalnie fałszować kluczy cache.
- Wcześniejszy wynik narzutu profilera około +0,10 ms dotyczył wersji przed dodaniem pomiarów wnętrza renderera. Narzut rozszerzonej diagnostyki wymaga ponownego A/B; nie należy przenosić starego wyniku na nowe wrappery.

## Pliki i walidacja

Nowe: `src/core/RenderPreparation.ts`, `src/profiling/RendererDiagnostics.ts`, testy obu modułów. Integracja: `Engine.ts`, `ChunkManager.ts`, `EngineProfiler.ts`, `PerformanceDevToolsUI.ts`, README.

**251 testów przeszło**, w tym 7 nowych: atrybucja budowy grafu, przywracanie wrapperów, wyjątki i pauza, ograniczona historia; jedna paczka na klatkę, maski/światła/target, usunięte chunki, przestarzałe wyniki, błędy oraz wyłączony tryb. TypeScript strict i build produkcyjny przeszły. Pozostało znane ostrzeżenie o wielkości bundle Three/Rapier/aplikacji. Pełny pomiar FPS na pierwszym i powtórzonym przejeździe gracza pozostaje do wykonania.

![Szczegółowe pomiary i jedna nowa paczka na kolejną klatkę](render-internals-after.jpg)
