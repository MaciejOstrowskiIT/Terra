# Czarne zasłony bez kolizji w jaskiniach

## Przyczyna

`TerrainGeometry.ts` dodaje pionowe fartuchy wzdłuż granic chunków, żeby ukrywać szczeliny między poziomami szczegółowości. Przy chunkach 128 m schodzą one 32 m pod teren. To geometria wyłącznie wizualna: Rapier korzysta z powierzchni bez tych dodatkowych trójkątów. Jaskinie przecinały te fartuchy, więc w otwartym tunelu mogła pojawić się ciemna ściana, przez którą gracz przechodził.

To osobny problem od wcześniej usuniętych nadziemnych ścian SDF. Na seedzie `dupa2`, regionie jaskini `0,-1`, odtworzono promieniem trafienie w fartuch przy x=256, wewnątrz przestrzeni uznanej przez SDF za powietrze. Po poprawce w tym samym miejscu trafienia nie ma. Regresje obejmują także odcinek przy z=-256 i tunel kopalni przy x=384.

## Poprawka

`CaveSkirts.ts` wyprowadza konserwatywne granice otworów z istniejących prymitywów i wejść aktywnych sieci jaskiń. Podział istniejących prostokątów fartucha zachowuje fragmenty nad, pod i obok otworu. Otwory mają margines schowany za rzeczywistą skorupą skalną; nie wykonuje się kosztownego skanowania SDF co klatkę. Powierzchniowe indeksy, dane generatora i collidery nie są zmieniane.

Zmiana stosuje się przy tworzeniu chunków bliskich i odległych, przebudowie detali oraz dołączeniu/wyładowaniu regionu jaskini. Oryginalne fartuchy i atrybuty są przechowywane w WeakMap powiązanej z życiem geometrii, żeby dało się je dokładnie przywrócić po wyładowaniu jaskini. Przy zmianie buforów stare zasoby geometrii są zwalniane przed ponowną inicjalizacją GPU. Identyczny zestaw otworów i powierzchnia pomija ponowne przygotowanie.

Zmienione pliki: `src/underground/CaveSkirts.ts`, `UndergroundWorldManager.ts`, `src/world/ChunkManager.ts`, `tests/cave-skirts.test.ts`, adapter świata testowego w `tests/cave-systems.test.ts`, README.

## Walidacja i użycie

**259 testów przeszło**, TypeScript i build produkcyjny przeszły. Pięć regresji obejmuje trzy rzeczywiste przejścia tuneli w świecie `dupa2`, zachowanie powierzchni i pozostałych fartuchów, brak zdegenerowanych trójkątów, zgodną liczbę atrybutów, przywrócenie po wyładowaniu i pomijanie ponownych aktualizacji niepowiązanej geometrii. Istniejące testy wejścia/wyjścia, kopalni, zasobów, kolizji i zapisów nadal przechodzą.

Wystarczy odświeżyć grę. Nie trzeba resetować świata ani zmieniać metadanych jaskiń. Zmiana nie dodaje colliderów do zasłon; usuwa z renderowania ich fragmenty zasłaniające działające przejścia. Pojedynczy skok tworzenia właściwego collidera jaskini jest odrębnym problemem wydajnościowym.

W przeglądarce WebGPU sprawdzono widok kopalni w regionie 0,-1 (około 334 / 70 / -304). Zrzut po poprawce: [cave-curtain-fix.jpg](cave-curtain-fix.jpg). To kontrola wizualna; dokładne przecięcia granic potwierdzają testy promieni opisane powyżej.
