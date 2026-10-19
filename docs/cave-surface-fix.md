# Czarne boksy nad wejściami do jaskiń — poprawka

Przyczyną dużych czarnych ścian była granica obszaru próbkowania SDF wejścia. Pole uwzględnia powietrze nad rampą wewnątrz prostokąta, a poza nim wraca do skały. Mesher wydobywał tę sztuczną granicę również ponad terenem. Dotychczas odrzucał ściany na podstawie środka trójkąta i granic tego samego prostokąta; część trójkątów leżała tuż poza maską i pozostawała widoczna. Materiał jaskiń, celowo pozbawiony światła słonecznego, nadawał im czarny wygląd.

Regresja przed poprawką wykazała geometrię do **16 m powyżej powierzchni** nawet na płaskim terenie. Poprawka w `CaveMeshGenerator.ts` przycina wszystkie trójkąty do rzeczywistej wysokości terenu, z marginesem 2,5 cm. Przecięcia wspólnych krawędzi są współdzielone, kolor jest interpolowany, a przecięcie na krzywej powierzchni doprecyzowuje bisekcja. Odrzucane są zdegenerowane trójkąty; normalne i zwarte bufory powstają po przycięciu. Rapier nadal otrzymuje dokładnie ten sam mesh co renderer, więc nad ziemią nie pozostają niewidzialne ściany.

Mniejsze czarne głazy były dekoracją krawędzi wejścia, renderowaną materiałem podziemnym. `CaveDecoration.exposed` oznacza teraz te istniejące dekoracje, a osobna współdzielona paczka i materiał powierzchniowy w `CaveRegion` zapewniają im zwykłe oświetlenie dzienne. Materiał jest zwalniany razem z menedżerem podziemi. Pozycje dekoracji, sieć jaskiń, ID rud, skrzynie, budynki i format zapisu nie zmieniają się.

Zmiany: `CaveMeshGenerator.ts`, `CaveTypes.ts`, `UndergroundResourceGenerator.ts`, `CaveRegion.ts`, `UndergroundWorldManager.ts`, `tests/underground.test.ts`, README.

Walidacja: **254 testy przeszły**, TypeScript strict i build produkcyjny przeszły. Nowe regresje sprawdzają brak wierzchołków nad powierzchnią, realny seed `dupa2` w generatorze v2 oraz brak collidera na poziomej trasie nad wejściem. Zachowane testy Rapier sprawdzają wejście, wyjście i osiem tras przez tunele. Kod meshera pracuje nadal w workerze. Nie wprowadzono ukrywania całej jaskini, zmiany wysokości świata ani resetu zapisu.

Odświeżenie strony regeneruje geometrię — bufory jaskiń nie są zapisywane w IndexedDB. Wejścia nadal mają istniejącą formę prostokątnych, stopniowo opadających otworów; poprawka usuwa błędną nadziemną geometrię, nie przebudowuje ich w rzeźbione skalne łuki.

Podgląd WebGPU na seedzie `dupa2` potwierdził brak nadziemnych ścian oraz oświetlone kamienie krawędzi wejścia; bez błędów konsoli.

![Wejście po usunięciu nadziemnych ścian i poprawce oświetlenia kamieni](cave-surface-fix.jpg)
