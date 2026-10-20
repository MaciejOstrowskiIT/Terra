# Terra Mod API 1

Mody rozszerzają te same rejestry, z których korzysta działająca gra: ekwipunek, crafting, wyposażenie, walka, jedzenie, zwierzęta i pogoda. Nie trzeba kopiować tych systemów ani dopisywać warunków w `Engine.ts` dla każdego przedmiotu.

Są dwa sposoby:

| Rodzaj            | Lokalizacja                  | Zastosowanie                                                               |
| ----------------- | ---------------------------- | -------------------------------------------------------------------------- |
| Paczka JSON       | `public/mods/nazwa/mod.json` | Nowe przedmioty, receptury, broń i jedzenie; zmiana istniejących definicji |
| Plugin TypeScript | `src/mods/plugins/nazwa.ts`  | Te same operacje oraz hooki zachowań i własny zapis JSON                   |

Przykłady są dostarczone, lecz **domyślnie wyłączone**. Gra bez modów działa ze starszymi zapisami. Loader uruchamia się przed utworzeniem silnika i przed odczytem ekwipunku ze świata. Błędna paczka zatrzymuje start z komunikatem, zanim zmieni działające rejestry lub zapis.

## Pierwsza paczka w minutę

```sh
npm run mod:new -- moje-przedmioty
```

Komenda tworzy `public/mods/moje-przedmioty/mod.json` z działającym jedzeniem, maczugą, recepturami i przykładami zmian balansu. Nie nadpisuje istniejących plików i nie włącza paczki automatycznie.

W `public/mods/mods.json` wpisz:

```json
{
  "version": 1,
  "enabled": ["./moje-przedmioty/mod.json"],
  "plugins": []
}
```

Uruchom `npm run dev` i otwórz **nowy seed**, np. `/?seed=moj-mod-01`. W **Settings → Mods & API** zobaczysz aktywne ID, wersje i skróty zawartości. Nowe receptury są od razu w **Tab → Crafting**; nie potrzeba dodatkowej rejestracji UI. Po zmianie JSON odśwież stronę. Nie ma przeładowywania definicji w działającym świecie.

Aby wypróbować dostarczone przykłady bez tworzenia plików:

```json
{
  "version": 1,
  "enabled": ["./explorers-pack/mod.json"],
  "plugins": ["example-rules"]
}
```

## Zmiana istniejącej gry przez JSON

Minimalny mod zmieniający koszt pochodni, obrażenia siekiery i wilków:

```json
{
  "apiVersion": 1,
  "id": "moj-balans",
  "version": "1.0.0",
  "name": "Moj balans",
  "content": {
    "recipes": {
      "patch": {
        "torch": {
          "craftTime": 1,
          "ingredients": [
            { "itemId": "wood", "quantity": 2 },
            { "itemId": "fiber", "quantity": 1 }
          ]
        }
      }
    },
    "items": { "patch": { "stone-axe": { "damage": { "tree": 55 } } } },
    "weapons": { "patch": { "stone-axe": { "damage": 24 } } },
    "animals": { "patch": { "wolf": { "damage": 8, "maxChase": 15 } } }
  }
}
```

`items.damage.tree` określa ścinanie drzew; `weapons.damage` określa obrażenia w walce. To odrębne, już istniejące systemy. Pola obiektów łączą się rekurencyjnie, więc zmiana obrażeń drzewa zachowuje obrażenia skał i krzaków. **Tablice są zastępowane w całości**: nowa lista `ingredients` zastępuje poprzednią.

| Rejestr       | `add` | `patch` | Co rzeczywiście zmienia                                                                              |
| ------------- | ----- | ------- | ---------------------------------------------------------------------------------------------------- |
| `items`       | Tak   | Tak     | Nazwa/opis/ikona, stosy, masa, trwałość, obrażenia zbierania, istniejący model wyposażenia i pancerz |
| `recipes`     | Tak   | Tak     | Składniki, wynik, czas i kategoria zwykłego craftingu                                                |
| `weapons`     | Tak   | Tak     | Obrażenia, typ, zasięg, stamina, fazy ataku, łuk, blok i odrzut                                      |
| `consumables` | Tak   | Tak     | Głód, pragnienie, zdrowie, stamina, temperatura i istniejące efekty statusu                          |
| `animals`     | Nie   | Tak     | Parametry istniejących gatunków, reakcje, pościg, biomy i łup                                        |
| `weather`     | Nie   | Tak     | Parametry istniejących stanów pogody w regionalnej symulacji                                         |

Nowe ID muszą należeć do przestrzeni moda: `moje-przedmioty:maczuga`. ID moda używa małych liter, cyfr i myślników, zaczynając od litery. Istniejące definicje mają dotychczasowe ID, np. `stone-axe`. `patch` może zmieniać także zawartość moda zależnego. Nie można zmieniać ID ani usuwać definicji przez `null`.

Nowe jedzenie wymaga definicji w `items` z kategorią `consumable` **i** efektu w `consumables` o tym samym ID. Nowe narzędzie wymaga definicji `items` z kategorią `tool`, modelem `equipment` **i** wpisu `weapons` o tym samym ID. Zobacz kompletny `public/mods/explorers-pack/mod.json`.

## Plugin TypeScript i API zachowań

```sh
npm run mod:new -- moje-zasady --plugin
```

Powstaje `src/mods/plugins/moje-zasady.ts`. Dodaj `"moje-zasady"` do `plugins` w indeksie. Nazwa w tej tablicy jest nazwą pliku bez `.ts`. Plugin ma własne ID w eksporcie; generator ustawia je zgodnie z nazwą pliku.

```ts
import type { TerraMod } from "../api";

export default {
  apiVersion: 1,
  id: "moje-zasady",
  version: "1.0.0",
  name: "Moje zasady",
  setup(api) {
    api.items.patch("stone-pickaxe", { durability: 140 });
    api.recipes.patch("fiber-rope", { craftTime: 1 });

    api.hooks.damage((amount, event) =>
      event.targetId === "player" ? amount * 0.8 : amount,
    );

    api.hooks.environment((environment) => ({
      ...environment,
      heat: environment.heat + (environment.sheltered ? 2 : 0),
    }));

    api.hooks.worldLoaded(({ seed }) => {
      const previous = api.state.get(); // null przy pierwszym użyciu
      api.state.set({ lastSeed: seed, initialized: previous !== null });
    });
  },
} satisfies TerraMod;
```

Każdy rejestr udostępnia `get(id)`, `all()` i `patch(id, zmiana)`. Rejestry z obsługą nowych definicji mają także `register(definicja)`. Zwracane dane są kopiami, więc zmiana wyniku `get()` nie zmienia potajemnie gry. Rejestracja i podpinanie hooków są dozwolone **wyłącznie podczas synchronicznego `setup`**. Po sprawdzeniu wszystkich paczek rejestry zostają zatwierdzone razem, a definicje zamrożone. `setup` nie powinno wykonywać I/O ani zwracać Promise.

Hooki API 1:

- **`damage((amount, event) => number)`** działa w istniejącym `DamageSystem`, po rozpoznaniu trafienia i deduplikacji, przed mnożnikiem lokalizacji, blokiem i pancerzem. Dotyczy walki gracza, zwierząt i struktur. Nie obejmuje zbierania rud/drzew ani obrażeń od głodu/temperatury. Wynik musi być skończony i mieścić się w 0–100000.
- **`environment(environment => Environment)`** działa w `SurvivalService.step`, po zebraniu warunków z pogody i podziemi. Może zmieniać temperaturę, ciepło, wilgoć, wiatr i osłonę. Zwróć `{...environment, zmienionePole}`. Pozycja i ruch pozostają własnością kontrolera gracza.
- **`worldLoaded(({seed}) => void)`** uruchamia się po wczytaniu/utworzeniu świata oraz przy zmianie seeda. Tutaj dostępne jest własne `api.state`. Reset świata czyści stan; kolejne wczytanie znów wywoła hook.

Hooki wykonują się w kolejności zależności/modów. Błąd lub nieprawidłowy wynik wyłącza tylko konkretny hook do odświeżenia strony; pozostałe działają dalej. Błąd trafia do konsoli raz. Dane wejściowe są kopiowane, więc błędny hook nie uszkadza wejścia następnego. Bez aktywnych hooków nie ma kopiowania środowiska/zdarzeń co klatkę.

`api.state.get()` i `set(JSON)` dotyczą wyłącznie przestrzeni danego moda w aktualnie wczytanym świecie. Dane zapisują się w tej samej transakcji IndexedDB co ekwipunek, budynki i łup. Dozwolony jest zwykły JSON: bez funkcji, klas, `undefined`, `NaN` i nieskończoności. Łączny rekord modów ma limit 64 KiB, a zagnieżdżenie 24 poziomów. Odczyt zwraca kopię; zapis wymaga jawnego `set`.

Pluginy TypeScript są częścią kodu aplikacji, budowaną przez Vite. Mają dostęp do możliwości JavaScript strony i **nie są sandboxem**. Loader nie pobiera ani nie wykonuje plików JS wskazanych w JSON. Plugin może importować lokalne moduły gry, ale stabilnym punktem rozszerzeń jest `src/mods/api.ts`; bezpośrednie importy szczegółów silnika wiążą go z daną wersją kodu.

## Zależności, konflikty i wersje

Manifest może zawierać:

```json
"dependencies": {"explorers-pack": "1.0.0"}
```

Wymagana paczka musi być jawnie włączona w indeksie. Loader sortuje zależności przed zależnymi modami, odrzuca cykle, powtórzone ID i niezgodne wersje. API 1 obsługuje **dokładne wersje**, bez zakresów `^`/`~`. Niezależne paczki zachowują kolejność z indeksu; pluginy następują po paczkach JSON, chyba że zależność wymaga innego porządku.

Jeśli dwa mody zmienią tę samą definicję, późniejsze pola wygrywają. Nakładające się patche są raportowane w **Mods & API → Patch conflicts**. Raport jest zachowawczy na poziomie definicji: dwa patche różnych pól tego samego przedmiotu też są widoczne.

Zapis **v10** przechowuje kolejność, ID, wersje i SHA-256 paczek oraz własny stan modów. JSON jest hashowany kanonicznie, więc białe znaki i kolejność kluczy nie zmieniają sumy. Plugin jest identyfikowany manifestem i źródłem pliku wejściowego. **Zmieniaj wersję pluginu również po edycji importowanych przez niego pomocników**; ich źródła nie są osobno hashowane.

Brak moda, zmiana zawartości/wersji/kolejności lub próba otwarcia starego świata bez modów z aktywnym profilem zatrzymuje wczytanie **przed sanitacją ekwipunku**. Oryginalny zapis pozostaje nienaruszony. Przywróć oryginalne paczki albo wybierz nowy seed. Starsze światy v1–v9 nadal wczytują się i migrują przy pustym profilu. Automatyczna migracja świata między zestawami modów nie jest zaimplementowana; dotyczy to również zmian kosmetycznych w manifestach. Podczas tworzenia moda używaj kolejnych seedów testowych.

## Wdrożenie i ograniczenia API 1

Paczki JSON są zwykłymi plikami w `dist/mods/`. Można je aktualizować na serwerze statycznym bez przebudowy JavaScript, o ile zachowasz oryginalne paczki wymagane przez istniejące światy. W obecnym wdrożeniu Docker/GitHub Actions najprościej commitować `public/mods/` i indeks, a następnie wykonać zwykły push na `master`. Docker kopiuje katalog `public`, a nginx zwraca 404 dla brakującej paczki zamiast HTML aplikacji. Pluginy TypeScript wymagają nowego buildu aplikacji; tylko pluginy obecne w `src/mods/plugins/*.ts` trafią do bundla.

Limity: 64 aktywne paczki/pluginy; 64 KiB na plik indeksu/paczki; dane ładowane tylko z tego samego originu i katalogu `mods`. Konfiguracja jest wspólna dla serwowanej aplikacji, nie jest oddzielnym przełącznikiem dla każdego świata. Odświeżenie strony jest wymagane. Nie ma jeszcze importu ZIP, panelu instalowania/wyłączania paczek ani automatycznego pobierania zależności.

API 1 używa istniejących modeli wyposażenia (`axe`, `pickaxe`, `club`, `spear`, `sword`, `bow`) i ikon. Własne modele/tekstury, nowe gatunki ze szkieletem/rendererem, nowe typy budowli, warunki pogody i mody generatora terenu/jaskiń wymagają kolejnych adapterów. Dodawanie placeables jest jawnie odrzucane; istniejące można opisać lub zmieniać ich receptury, bez zmiany powiązania z budowlą. Receptury wymagają `station: "none"`; gotowanie ma odrębny system, którego to API jeszcze nie rozszerza. `consumables.charges` zachowuje istniejącą semantykę flaszki: po opróżnieniu zwraca `water-container`. Nie dodano nowych modeli, smeltingu ani alternatywnego silnika gry.

## Opcjonalne metryki wydajności pluginu

API 1 udostępnia `api.performance`. Nazwy rejestruj podczas synchronicznego `setup`; pomiary i liczniki wywołuj później w faktycznie działającym kodzie pluginu. Każda nazwa otrzymuje automatyczny prefiks `mod:ID-moda/`, widoczny w F10 i eksporcie raportu.

```ts
// W setup(api):
api.performance.registerZone("environment");
api.performance.registerCounter("environment-calls");
api.performance.registerCategory("decorations");
let calls = 0;

api.hooks.environment((environment) =>
  api.performance.measure("environment", () => {
    api.performance.counter("environment-calls", ++calls);
    return { ...environment, heat: environment.heat + 1 };
  }),
);

// Gdy plugin utworzy własny obiekt Three.js:
// api.performance.tagObject(mesh, 'decorations');
```

`measure` mierzy synchroniczny CPU callback, zachowuje wynik i propaguje wyjątek. Nie mierzy GPU ani całego czasu oczekiwania Promise. `counter` ustawia bieżącą wartość; nie dodaje jej automatycznie. `enabled` pozwala pominąć kosztowne przygotowanie dodatkowej diagnostyki. Przy wyłączonym profilerze callback nadal wykonuje się normalnie, a metryki nie są zbierane. `tagObject` dodaje tylko metadata diagnostyczne obiektu; nie zapisuje go w świecie.

Limit wynosi 16 nazw każdego rodzaju na plugin; dozwolone są nazwy zaczynające się małą literą, do 48 znaków: `a-z`, cyfry, `.`, `_`, `-`. Nie generuj osobnej nazwy na klatkę lub jednostkę. Plugin bez tych wywołań nie dostaje wymyślonego kosztu CPU. Integracja profilera nie zmienia manifestu ani tożsamości zapisów świata. Obsługa i ograniczenia narzędzi: [Performance DevTools](stage-12-5-profiler.md).

## Stage 13.5: budynki i przejścia pionowe

Rejestr `buildings` obsługuje `content.buildings.add` / `.patch` oraz `api.buildings.register()` / `.patch()`. Można definiować otwory podłóg, zawiasy, trasy wspinania i kompatybilne sockety, używając istniejących szablonów proceduralnych. Koszty, konstrukcja, interakcja, kolizje i zapis korzystają z tych samych definicji. Przykład `public/mods/vertical-example/mod.json` jest wyłączony. Pola i ograniczenia: [Stage 13.5](stage-13-5-vertical-building.md#configuration-and-mods).

## Stage 13.7: rzeki i wędkowanie

API 1 dodaje rejestry `fish`, `rods`, `baits`, `rivers`, `waterBiomes`, `waterMaterials`. Te same metody `add`/`patch` i `register`/`patch` obsługują istniejącą grę. Własny gatunek wymaga przedmiotu i efektu konsumpcji w zwykłych rejestrach; własna wędka korzysta z modelu `rod`. Referencje są walidowane przed zatwierdzeniem katalogu. Parametry `terra:rivers` trafiają do zapisu nowego świata i workerów; starsze światy zachowują swój snapshot. Przykład `public/mods/fishing-example/mod.json` jest wyłączony. Szczegóły: [Stage 13.7](stage-13-7-water.md#rendering-configuration-and-mod-api).

## Gdzie rozszerzać API

- `src/mods/ModTypes.ts`, `api.ts` — kontrakt dla autorów pluginów.
- `ModLoader.ts` — indeks, kolejność zależności, transakcyjne `register`/`patch`, SHA-256.
- `ModCatalog.ts` — adaptery działających rejestrów i walidacja odwołań/parametrów.
- `ModHooks.ts` — izolowane hooki. Nowy punkt zachowania dodaje się tutaj i wywołuje w odpowiednim serwisie gry.
- `ModSession.ts` — profil i stan świata; `WorldMutationStore.ts` sprawdza zgodność przed odczytem przedmiotów.
- `ModBootstrap.ts` — start przed silnikiem, wybór bundlowanych pluginów i panel diagnostyczny.
- `DefinitionRegistry.ts` — niezmienne definicje oraz stabilny widok `ITEMS` używany przez stary kod.

Dodając nowy rejestr, dodaj jego typ, przechwytywanie/zatwierdzanie i walidację w katalogu oraz adapter API. Jeśli zmienia generator pracujący w workerze, trzeba dodatkowo przesyłać te same definicje i wersję do workerów — nie wystarczy zmienić globalnego obiektu na głównym wątku.

Walidacja implementacji: `npm test` — **217 testów, wszystkie przeszły**, w tym 15 nowych dla modów. `npm run build` — TypeScript i build produkcyjny przeszły. Nowe testy obejmują crafting, konsumpcję i trwałość modowanych przedmiotów, realne hooki obrażeń/środowiska, stan IndexedDB, zależności, błędne paczki, wycofanie zmian i blokadę niezgodnego profilu przed utratą przedmiotów.

Podgląd WebGPU potwierdził dwa włączone mody, nowe receptury i zmienione czasy craftingu bez błędów konsoli. Po sprawdzeniu przywrócono pustą listę modów.

![Receptura broni dodanej przez paczkę JSON](modding-preview.jpg)

## Stage 13: stacje i rozwój technologii

API 1 udostępnia teraz rejestry `stations`, `fuels`, `technologies`, `upgrades` i `repairs`; receptury przyjmują również `stationTier`, `technology` i `prerequisites`. Te same definicje obsługują działające stacje, ekwipunek i walkę. Przykład jest domyślnie wyłączony: `public/mods/workshop-example/mod.json`. Pełne pola, wymagania walidacji i semantyka paliwa: [Stage 13](stage-13-crafting.md#modding-extension-points). Własne ID muszą należeć do przestrzeni nazw paczki. Nowy piec wymaga przedmiotu `category: placeable`, powiązania `kind: station` oraz receptury jego wytworzenia. Nie trzeba dopisywać UI ani osobnego silnika kolejki.
