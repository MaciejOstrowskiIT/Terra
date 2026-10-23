# Przedmioty i budowanie bez kosztów

## Single-player, także na Dockerze

**Settings → Testing & sandbox → Items & free building…** otwiera wspólny panel testowy. Wybierz przedmiot, wpisz ilość i kliknij **Give items**, albo użyj **+100 Wood**. Lista obejmuje aktualnie zarejestrowane przedmioty, w tym aktywne mody. Grant korzysta ze zwykłego ekwipunku: brak miejsca odrzuca całą operację, bez częściowego dodawania.

**Build without material costs** włącza stawianie konstrukcji bez zużywania surowców i przedmiotów do postawienia. Nadal obowiązują zasięg, kolizje, snapowanie i podpory. **Esc** zamyka panel. Narzędzia są dostępne również w produkcyjnym single-playerze; nie wymagają `npm run dev`.

Przedmioty i postawione konstrukcje zapisują się normalnie. Sam przełącznik bez kosztów jest tymczasowy i resetuje się po wczytaniu świata. Darmowa konstrukcja zachowuje w zapisie znacznik `testBuilt`; nie daje XP ani zwrotu materiałów przy rozbiórce, również po ponownym uruchomieniu. Normalnie opłacone konstrukcje zachowują zwykłe zwroty.

## Multiplayer

Przycisk **Settings / Test tools** znajduje się przy przyciskach **Network** i **Disconnect**. Serwer domyślnie wyłącza narzędzia. Operator włącza je przez:

```dotenv
TEST_TOOLS_ENABLED=true
```

Compose przekazuje tę zmienną do serwera. Następnie w panelu należy wpisać istniejący klucz administratora i kliknąć **Unlock for this session**. W lokalnym zestawie projektu klucz jest przechowywany w `.secrets/stage20-server-admin-token`; w innych instalacjach jest to wartość istniejącego `ADMIN_TOKEN` / `ADMIN_TOKEN_FILE`. Nie publikuj plików `.secrets` na GitHubie.

Klucz trafia tylko do osobnej wiadomości uwierzytelnienia. Kod nie zapisuje go w IndexedDB, localStorage, komendach gry ani historii transakcji. Nie jest również umieszczany w URL. Serwer porównuje go ze swoim sekretem, ogranicza liczbę prób i nadaje dostęp tylko temu połączeniu. Zmiana nazwy na „admin” ani wysłanie własnego pola `admin` niczego nie odblokowuje.

Granty korzystają z dotychczasowej serwerowej kolejki operacji i trwałych potwierdzeń: ponowiona komenda nie dodaje przedmiotów drugi raz. Przełącznik bez kosztów działa tylko dla uprawnionej postaci. Rozłączenie, reconnect i restart odbierają uprawnienia i resetują przełącznik. Ponowne odblokowanie wymaga klucza. Wyłączenie `TEST_TOOLS_ENABLED` blokuje również uprzednio autoryzowane operacje. Nie są omijane zasady placementu ani stan śmierci postaci.

Lokalny `.docker-local/stage20.env` ma narzędzia włączone do testów. Przykładowe konfiguracje produkcyjne pozostają przy `false`. Po zmianie zmiennej odtwórz kontener serwera przez zwykłe `docker compose ... up -d` z właściwym plikiem środowiska.

## Implementacja i sprawdzenie

`src/debug/TestToolsSettings.ts` dostarcza wspólny panel; single-player wywołuje istniejące usługi, a multiplayer wysyła wyłącznie intencje. `GameRoom` zarządza uprawnieniami połączenia; `AuthorityDomain` ponownie sprawdza dostęp przed zmianą ekwipunku lub trybu budowania. `BuildingService` przechowuje pochodzenie konstrukcji i blokuje darmowe zwroty.

Testy `tests/test-tools.test.ts` i `tests/progression-network.test.ts` obejmują atomowość grantów, retry, brak uprawnień, błędny klucz, rozdzielenie graczy, reset uprawnień po reconnect, zapis konstrukcji i brak darmowych XP/zwrotów. Dotychczasowe testy budowania weryfikują również placement, podpory i rozbiórkę.

Walidacja: 97 celowanych testów budowania/ekwipunku/progresji oraz 11 testów w osobnym przebiegu z izolowanym PostgreSQL przeszło. TypeScript klienta i serwera oraz oba buildy produkcyjne przeszły. Granty i darmowe budowanie są włączone w lokalnej konfiguracji serwera; odblokowanie klienta nadal wymaga klucza administratora.

Sprawdzenie produkcyjnego klienta Docker w osobnym świecie testowym potwierdziło folder Settings, przyznanie 100 Wood, zapis ekwipunku i włączenie przełącznika bez kosztów. Konsola przeglądarki nie zgłosiła błędów. [Podgląd panelu](test-tools-settings.png).
