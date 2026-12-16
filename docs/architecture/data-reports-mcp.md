# Dane, raporty, analizy i dostęp dla AI (MCP): architektura

Status: **szkic do decyzji** (dokument badawczy, nic nie jest zaimplementowane).
Data: 2026-12-16, stan `main` w `d0bf0921` (GatoJS 0.113.1, core 0.70.1).
Powiązane dokumenty:

- [`docs/specs/2026-12-16-data-sync.md`](../specs/2026-12-16-data-sync.md): łączniki i synchronizacja,
- [`docs/specs/2026-12-16-metrics-and-reports.md`](../specs/2026-12-16-metrics-and-reports.md): wskaźniki, raporty, pulpity,
- [`docs/specs/2026-12-16-delivery-channels.md`](../specs/2026-12-16-delivery-channels.md): dostarczanie przez mail, Slack, Teams,
- [`docs/specs/2026-11-28-mcp-module.md`](../specs/2026-11-28-mcp-module.md): istniejący spec MCP (wstrzymany); sekcja 3.6 opisuje, co w nim zmienić,
- [`docs/plans/2026-12-16-data-reports-mcp.md`](../plans/2026-12-16-data-reports-mcp.md): wstępny plan faz,
- [`docs/specs/2026-12-16-business-records.md`](../specs/2026-12-16-business-records.md): wspólne klocki dla aplikacji z dokumentami biznesowymi (poza zakresem tego dokumentu, patrz 9).

Klienci występują wyłącznie jako:

- **Klient A**: sklep internetowy (e-commerce) z własnym systemem dostaw,
- **Klient B**: firma usługowa z działem sprzedaży i call center,
- **Klient C**: firma doradcza (back-office ofert, umów i zleceń), której aplikację planujemy przepisać na GatoJS około maja 2027; potem powstanie na niej większy projekt.

W całym dokumencie oznaczenia znaczą:

- **[jest]**: sprawdzone w kodzie (ścieżka podana),
- **[gałąź]**: istnieje tylko na niezmergowanej gałęzi,
- **[brak]**: nie istnieje,
- **[proponuję]**: propozycja tego dokumentu, do decyzji.

## 1. Stan obecny GatoJS

### 1.1 Co mamy

| Obszar | Stan | Gdzie |
| --- | --- | --- |
| Logowanie | [jest] better-auth 1.7 z wtyczkami `admin` i `organization` | `src/shared/lib/auth/index.ts` |
| Role | [jest] globalne `user`/`admin`/`superadmin`, w organizacji `owner`/`admin`/`member` | `src/shared/lib/auth/roles.ts` |
| Uprawnienia | [jest] moduł deklaruje `permissions` w `defineModule`, sprawdza `can(ctx, key)`; domyślne role nadpisywane w `src/gato.config.ts`; brak tabeli uprawnień w bazie | `src/shared/lib/auth/permissions.ts` |
| Izolacja danych | [jest] `getOrgContext()` i strażnik Prisma (`TenantScopeError` bez filtra `organizationId`); obejście tylko przez `withoutTenantScope(reason, fn)`; w zadaniach organizacji `runInOrganizationScope` blokuje surowy SQL | `src/shared/lib/tenant-scope/`, ADR-51, ADR-75 |
| Izolacja w Postgresie (RLS) | [brak] izolacja jest tylko w aplikacji | |
| Warstwa danych | [jest] Prisma 7, schemat podzielony na pliki modułów; migracje commituje projekt, nie GatoJS | `prisma/schema/`, ADR-13, ADR-14 |
| Identyfikatory | [gałąź] `feat/uuid-ids`: natywne uuid (v4 dla tabel better-auth, v7 dla tabel GatoJS) | `docs/plans/2026-12-15-uuid-ids.md` na gałęzi |
| API | [jest] route handlers, server actions przez `defineCommand`/`runCommand`; jeden przykładowy endpoint z kluczem API (`/api/v1/organization`) | `src/app/api/`, `src/shared/lib/commands/` |
| Klucze API | [jest] klucz na organizację, hash HMAC, `scopes[]`, wygasanie, odwołanie, limit 10 aktywnych | `src/features/api-keys/`, ADR-43 |
| Publiczne REST API, OpenAPI, limity zapytań API | [brak] limit istnieje tylko dla logowania (better-auth, Redis) | ADR-89 |
| Zadania w tle | [jest] moduł `jobs` na BullMQ: `defineJobs` (zakres `organization`/`system`, ponowienia, backoff, timeout), transakcyjny outbox, `jobKey` i `coalesceKey` do idempotencji, osobny worker | `src/features/jobs/`, ADR-73, ADR-74 |
| Harmonogram | [jest] `defineSchedules` z cronem, strefa czasowa organizacji, ustawienia per organizacja, `/admin/jobs` | ADR-76 |
| Mail | [jest] SMTP, Resend, konsola; `defineEmail`, kolejka, `idempotencyKey`, załączniki | `src/shared/lib/mail/` |
| Slack, Teams, webhooki wychodzące, powiadomienia w aplikacji | [brak] | |
| Zdarzenia domenowe | [jest] `defineEvents` i subskrybenci (także kolejkowani) | `src/shared/lib/events/`, ADR-61 |
| Logi i monitoring | [jest] logger z redakcją i `defineLogSink`, OpenTelemetry (ślady, logi) przy `OTEL_EXPORTER_OTLP_ENDPOINT`; metryki OTel nie są podłączone | `src/shared/lib/logger.ts`, ADR-15, ADR-96 |
| Audyt | [jest] `trackAudit`, kanały `WEB`/`API`/`SYSTEM`, `credentialId`, czyszczenie po 365 dniach (domyślnie wyłączone) | `src/shared/lib/audit.ts`, ADR-40, ADR-41 |
| Pliki | [jest] moduły `storage` (dysk lub S3) i `uploads` | ADR-49, ADR-91 |
| Szyfrowanie | [jest] koperta AES-GCM na organizację (biblioteka, dziś nikt jej nie wywołuje) | `src/features/encryption/`, ADR-58 |
| Pulpit | [jest] pusta strona i slot `dashboard.sections` | `src/features/dashboard/` |
| MCP | [jest] tylko spec i plan (wstrzymane od 2026-11-28); [gałąź] `feat/mcp-request-principal` i `feat/gato-auth-plugins-array`, obie mocno nieaktualne | `docs/specs/2026-11-28-mcp-module.md` |
| Hosting | [jest] Dockerfile aplikacji i workera, `docker-compose.selfhost.yml`, Helm, Railway | `docs/self-hosting.md`, ADR-65 do ADR-67 |
| RODO | [jest] moduł `legal` (regulamin, polityka, baner cookies), usuwanie konta przez administratora, kaskadowe usuwanie organizacji; [brak] eksport danych użytkownika, samodzielne usunięcie konta, polityka retencji poza zadaniami czyszczącymi | |

### 1.2 Czego brakuje pod wymagania

| Potrzeba | Klient A | Klient B | Stan w GatoJS | Luka |
| --- | --- | --- | --- | --- |
| Łączniki do źródeł (API, CSV) | sklep, ERP, system dostaw | system call center (nagrania, metadane, status rekordu; dziś folder + CSV, docelowo API lub SFTP), opcjonalnie CRM | [brak] | duża: nowy moduł `data-sync` |
| Synchronizacja przyrostowa co 1 do 3 h | tak | tak (partie po rozmowach) | harmonogram i kolejka [jest], kursory i przebiegi [brak] | średnia |
| Import CSV jako zapas | tak | tak (dziś folder + CSV) | [brak] | mała do średniej |
| Kanoniczny model danych | handel | rozmowy, oceny jakości, obiekcje, powroty, bazy rekordów, plan per handlowiec | [brak] | duża, specyficzna dla domeny |
| Warstwa wskaźników | marża, rotacja, zamrożony kapitał | jakość rozmów, zgodność formalna, realizacja planu, skuteczność baz i obiekcji | [brak] | duża: nowy moduł `metrics` |
| Raporty cykliczne | dzienne, tygodniowe, miesięczne | przegląd przed spotkaniem, digest | harmonogram [jest], raporty [brak] | średnia |
| Pulpity i wykresy | tak | tak (widżety) | slot [jest], biblioteka wykresów [brak] | średnia |
| Slack, Teams | opcjonalnie | wymagane | [brak] | średnia: moduł `delivery` |
| Karty z akceptacją (zatwierdź, popraw) | nie | tak | [brak] | duża w Teams (aplikacja/bot) |
| Serwer MCP tylko do odczytu | tak | tak | spec [jest], kod [brak] | duża, spec gotowy w większości |
| Logi dostępu AI | tak | tak | audyt [jest], kanał `MCP` [gałąź] | mała |
| Uprawnienia na poziomie wierszy (handlowiec, zespół) | nie (organizacja wystarczy) | tak | [brak] | średnia |
| Wywołania LLM (podsumowania, rekomendacje) | etap późniejszy | tak | [brak] | średnia: moduł `ai` |
| Hosting w UE | tak | tak, z decyzją IOD klienta | brak notatek o regionach | do sprawdzenia, nie do kodu |

## 2. Wspólny model dla obu typów projektów

Oba projekty mają ten sam przepływ:

```
źródła (API, CSV, webhook)
  -> data-sync: łącznik, kursor, przebieg, staging
  -> model kanoniczny domeny (tabele Prisma projektu lub modułu domenowego)
  -> metrics: definicje wskaźników, agregaty odświeżane po synchronizacji
  -> reports / dashboards: zestawy wskaźników, progi, listy "wymaga uwagi"
  -> delivery: mail, Slack, Teams, w harmonogramie lub po zdarzeniu
  -> mcp: narzędzia tylko do odczytu na tych samych wskaźnikach i listach
  -> audyt: każdy przebieg synchronizacji, każde wysłanie, każde wywołanie narzędzia AI
```

| Część | Generyczna (GatoJS) | Specyficzna: Klient A (e-commerce) | Specyficzna: Klient B (call center i sprzedaż) |
| --- | --- | --- | --- |
| Łączniki | kontrakt `defineConnector`, kursory, przebiegi, ponowienia, import CSV z mapowaniem kolumn, sekrety szyfrowane per organizacja | API platformy sklepu, ERP (JSON-RPC Odoo), system dostaw (ceny zakupu) | API CRM, system call center (nagrania, metadane, CSV/SFTP) |
| Synchronizacja | harmonogram, idempotentny upsert po kluczu zewnętrznym, okno nakładania, raport przebiegu | częstotliwość 1 do 3 h, migawki stanów | partie po rozmowach, kilka razy dziennie |
| Model danych | konwencje: `externalId` + `sourceId`, `syncedAt`, migawki z datą, waluta jako kod | produkt, marka, kategoria, dostawca, cena zakupu, linia sprzedaży, stan magazynowy (migawka), promocja | konto, szansa, etap (historia), aktywność, rozmowa, cel/plan, zespół |
| Wskaźniki | rejestr `defineMetric`: klucz, jednostka, wymiary, okres, uprawnienie, zapytanie | marża, rotacja, nierotujące, nadmierne stany, ryzyko braków, zamrożony kapitał, skuteczność promocji | szanse bez kolejnego kroku, przesuwany termin, brakujące pola, ryzyko celu, wynik jakości rozmów |
| Raporty | `defineReport`: wskaźniki, progi, harmonogram, odbiorcy, kanały, szablon | dzienny, tygodniowy, miesięczny raport sprzedaży i rentowności | przygotowanie do przeglądu, digest dyrektora, przygotowanie do 1:1 |
| Dostarczanie | kanały mail, Slack, Teams; adresaci per rola | mail, opcjonalnie Slack | Slack lub Teams, karty z akceptacją |
| MCP | serwer, OAuth, narzędzia generowane z rejestru wskaźników i raportów, limity, audyt | narzędzia domenowe: produkt, dostawy, stany | narzędzia domenowe: rozmowa, ocena, obiekcje, powroty, handlowiec |
| AI | moduł `ai`: dostawca LLM, szablony promptów, zapis wyniku jako propozycja do akceptacji | rekomendacje zamówień (etap późniejszy) | podsumowanie rozmowy, następny krok, ocena jakości |
| Audyt | kanały `SYNC`, `DELIVERY`, `MCP`, nazwa narzędzia, identyfikator danych uwierzytelniających | | |

**Rekomendacja [proponuję]:** części generyczne trafiają do GatoJS jako moduły. Modele domenowe zaczynają się jako `projectModules` w projektach Klienta A i Klienta B. Do GatoJS przenosimy je dopiero przy drugim projekcie tej samej domeny (zasada "dwa użycia, potem wspólny moduł").

### 2.1 Wymagania Klienta B z makiet

Źródło: makiety i materiały POC Klienta B [jest w materiałach POC]. Przetwarzanie wsadowe po zakończeniu rozmów (wyniki w ciągu kilku godzin), skala kilku tysięcy połączeń dziennie, pilot na jednej kampanii.

| Rola | Wymaganie z makiet | Odpowiednik w opisie wymagań |
| --- | --- | --- |
| Handlowiec | po rozmowie automatyczna notatka (potrzeba, stan obecny, plany, wynik), proponowany termin powrotu, edytowalny szkic maila do klienta (tylko gdy handlowiec obiecał mail) | szkic podsumowania i następnego kroku do zatwierdzenia |
| Handlowiec | przygotowanie do rozmowy: w makietach brak | przygotowanie do rozmowy (do ustalenia) |
| Kierownik | przygotowanie do 1:1: 2 do 3 rozmów do odsłuchu, "do poprawy" i "mocne strony" od AI z przyciskami akceptuję / nie akceptuję (odrzucenie z powodem, który AI zapamiętuje), proponowany cel śledzony do daty, ostrzeżenie o powtarzanym celu, historia informacji zwrotnych z oznaczeniem AI lub człowiek | lista przed przeglądem |
| Kierownik | pulpit: najczęstsze obiekcje i trend, sposób zakończenia rozmów, kto dobrze lub słabo radzi sobie z obiekcją, lista "wymaga uwagi" (poniżej planu i trend spadkowy albo zgodność formalna poniżej 99%), zgodność formalna dziennie, realizacja planu per handlowiec | lista przed przeglądem |
| Kierownik | korekta i zatwierdzenie każdej oceny AI ("korekty uczą system"), konfiguracja karty oceny | |
| Trener | efekt szkoleń przed i po, per osoba; ten sam moduł informacji zwrotnej co kierownik | |
| Dyrektor | rola wymieniona w planie POC, bez ekranu | ryzyka dla celu i miejsca decyzji (do zaprojektowania) |
| Wszyscy | lista powrotów pogrupowana po powodzie odmowy, eksport do kampanii, przypomnienie przed wygaśnięciem wniosku | |
| Wszyscy | skuteczność baz rekordów (wgrane, wykonane, sprzedane, konwersja, główna obiekcja) | |
| Wszyscy | eksperymenty: pytania sprawdzane we wszystkich rozmowach w zadanym czasie, tygodniowe podsumowanie | |
| Wszyscy | procedury: AI proponuje reguły, człowiek zatwierdza; zatwierdzone zmieniają ocenianie | |
| Wszyscy | flagi zgodności: brak informacji o nagrywaniu zeruje kartę, błędne warunki oferty, niepotwierdzone obietnice | |
| Wszyscy | czat AI świadomy bieżącego ekranu, tryb incognito, notatka po czacie, dodawanie widżetu pulpitu z czatu | dostęp AI (MCP) |
| Wszyscy | eksport do CRM tylko jako CSV | dane z CRM klienta |

Wymagania niefunkcjonalne z materiałów POC: każda ocena AI ma cytat ze znacznikiem czasu, a kod sprawdza, że cytat istnieje w transkrypcji; oznaczenie AI lub człowiek przy każdym wpisie; log dostępu do nagrań; dane w UE albo lokalnie, decyzja IOD i działu zgodności klienta.

Z opisu wymagań, a nie z makiet: dostarczanie w Slack lub Teams, dane z CRM, widok dyrektora. Traktuję je jako drugą wersję (D4).

## 3. Proponowane moduły GatoJS [proponuję]

Wszystkie poniższe moduły są propozycją. Nazwy i sygnatury są robocze, do zatwierdzenia w specach.

### 3.1 `data-sync`: ingestion i łączniki

Granica: pobiera dane z zewnątrz i zapisuje je w modelu kanonicznym. Nie liczy wskaźników.

```ts
export default defineConnectors({
  "shop-orders": {
    labelKey: "shop.connectors.orders",
    credentials: shopCredentialsSchema,
    streams: {
      orders: {
        cursor: "updatedAt",
        fetchPage: async ({ cursor, credentials, signal }) => ({ records, nextCursor }),
        upsert: async ({ records, tx, organizationId }) => ({ inserted, updated }),
      },
    },
    defaultSchedule: "0 */2 * * *",
  },
});
```

- Tabele: `SyncSource` (łącznik + zaszyfrowane dane dostępowe + harmonogram, per organizacja), `SyncCursor` (strumień, ostatni kursor), `SyncRun` (start, koniec, liczniki, błąd, wyzwalacz).
- Każdy strumień uruchamia się jako zadanie `jobs` z `jobKey` = `sourceId:stream:okno`, więc ten sam przebieg nie wykona się dwa razy.
- Łącznik CSV jest łącznikiem jak każdy inny: plik z `uploads`, mapowanie kolumn zapisane per źródło, walidacja Zod wiersz po wierszu, raport odrzuconych wierszy.
- Po udanym przebiegu moduł emituje zdarzenie `data-sync.run-finished`, na które reagują `metrics` (odświeżenie agregatów) i `reports` (raport po danych).
- Szczegóły: [spec data-sync](../specs/2026-12-16-data-sync.md).

### 3.2 Model kanoniczny per domena

Granica: tabele, na których liczą się wskaźniki. Należy do projektu (na start) albo do modułu domenowego.

- Konwencje wspólne [proponuję]: `sourceId` + `externalId` z unikalnym indeksem, `syncedAt`, kwoty jako `Decimal` z kodem waluty, migawki stanów z datą (`StockSnapshot(date, productId, quantity)`), historia zmian etapu (`OpportunityStageChange`).
- Klient A, punkt startowy: istniejący system dostaw ma tabelę cen zakupu na poziomie linii faktury (cena katalogowa, cena faktycznie zapłacona po promocjach i gratisach, korekty oznaczone jako zastąpione). To gotowa tabela faktów zakupu. Brakuje sprzedaży, stanów, promocji i cen detalicznych (patrz 7).
- Klient B: punkt startowy to szkic modelu danych i schemat wyniku analizy AI z materiałów POC (rozmowa, transkrypcja, karta oceny jako JSON, notatka, następny kontakt, szkic maila, obiekcje) [jest w materiałach POC]. Model szansy sprzedażowej (etap, kwota, termin) nie występuje w makietach; dochodzi tylko, jeśli zakres obejmie dane z CRM (D4).

### 3.3 `metrics`: warstwa wskaźników

Granica: jedna definicja każdego wskaźnika; raporty, pulpity i MCP tylko z niej czytają.

```ts
export default defineMetrics({
  "commerce.gross-margin": {
    labelKey: "commerce.metrics.grossMargin",
    unit: "percent",
    dimensions: ["product", "brand", "category", "day"],
    permission: "commerce.metrics.read",
    query: async ({ organizationId, period, filters, groupBy }) => rows,
  },
});
```

- Rejestr generowany przez `gato generate`, jak dziś zadania i zdarzenia.
- Dwa tryby: zapytanie na żywo (małe dane) oraz agregat materializowany po synchronizacji (tabela `MetricSnapshot` albo widok materializowany Postgres). Decyzja w specu. Agregat wskaźnika objętego zakresem wierszy (5.2) zachowuje kolumny zakresu (np. `ownerId`, `teamId`); jeśli nie może, wskaźnik czyta dane na żywo.
- Wskaźniki prognozowane: przychód Klienta C wynika z terminów płatności ważonych prawdopodobieństwem, więc wskaźnik może liczyć przyszłe przepływy, nie tylko agregaty historyczne. Spór w jego aplikacji o to, czy liczyć z umów czy ze zleceń, to dokładnie problem, który rozwiązuje jedna definicja wskaźnika.
- Uwaga techniczna [jest]: strażnik izolacji blokuje surowy SQL w zadaniach organizacji (ADR-75). Agregaty w SQL wymagają świadomej decyzji: albo rozszerzenie strażnika o zatwierdzone zapytania z filtrem `organization_id`, albo agregacja przez Prisma `groupBy`. To pytanie D5 w sekcji 8.
- Szczegóły: [spec metrics-and-reports](../specs/2026-12-16-metrics-and-reports.md).

### 3.4 `reports` i pulpity

- `defineReport({ key, metrics, filters, thresholds, schedule, audience, channels, template })`.
- Lista "wymaga uwagi" jako typ raportu: reguła progowa (np. "poniżej planu i trend spadkowy" z makiet Klienta B, "zapas na więcej niż 120 dni" dla Klienta A) zwraca wiersze z powodem.
- Pulpity: sekcje w istniejącym slocie `dashboard.sections` [jest]; biblioteka wykresów do wyboru (D7).
- Harmonogram: istniejące `defineSchedules` [jest] z ustawieniami per organizacja.
- Raport cykliczny generuje się osobno dla każdego odbiorcy, w jego imieniu: zadanie buduje kontekst odbiorcy (organizacja, rola, zakres wierszy z 5.2) i dopiero z nim liczy wskaźniki. Odbiorcy z identycznym zakresem mogą dzielić jeden wynik. Wysyłka na wspólny kanał (Slack, Teams) jest dozwolona tylko dla raportów bez zakresu wierszy albo gdy wszyscy członkowie kanału mają ten sam zakres.

### 3.5 `delivery`: harmonogram i dostarczanie

Granica: wysyła gotową treść do kanału; nie wie, co liczy raport.

- Kanały: `mail` (istniejący `sendEmail`), `slack`, `teams`. Wzorzec jak w zadaniu "Mail 1" z kolejki (punkt rozszerzeń dla transportów): `defineDeliveryChannel({ id, send })`.
- Slack: na start webhook przychodzący (tylko wysyłka); karty z przyciskami wymagają aplikacji Slack (bot token, endpoint interakcji z weryfikacją podpisu).
- Teams: na start webhook przez Workflows (Power Automate); karty adaptacyjne z akceptacją wymagają aplikacji Teams z botem (Azure Bot Service). Makiety Klienta B pokazują tylko panel w przeglądarce; Slack lub Teams pochodzi z opisu wymagań i jest niewiadomą kosztową (patrz 7).
- Tabela `Delivery` (kanał, odbiorca, treść skrócona, status, ponowienia) i idempotencja po kluczu raportu i okresu.
- Szczegóły: [spec delivery-channels](../specs/2026-12-16-delivery-channels.md).

### 3.6 `mcp`: serwer MCP z uprawnieniami z ról

Istniejący spec GatoJS ([2026-11-28](../specs/2026-11-28-mcp-module.md)) jest w większości aktualny: aplikacja jako serwer autoryzacji OAuth 2.1 (`@better-auth/mcp`, `jwt()`), bezstanowy endpoint `/api/mcp`, token działa jako jeden użytkownik w jednej organizacji, nigdy w trybie serwisowym, narzędzia przez `getOrgContext`, `can` i strażnik izolacji.

Co przenieść z Firmostera [jest w Firmosterze, proponuję do GatoJS]:

| Wzorzec z Firmostera | Gdzie w Firmosterze | Co z nim zrobić w GatoJS |
| --- | --- | --- |
| Jeden rejestr narzędzi dla MCP, czatu w aplikacji i agentów (`defineTool`, `access: "read" \| "write"`, adaptery) | `src/shared/lib/ai/tool-registry/` | przenieść jako konwencję `mcp-tools.ts` w module; adapter do AI SDK później, razem z modułem `ai` |
| Adnotacje z `access` (`readOnlyHint`), serializacja z limitem 50 000 znaków i `truncated: true` | `adapters/mcp.ts` | przenieść bez zmian |
| Wspólny kształt stronicowania (`limit` 1 do 100, `offset`, `hasMore`) | `registry.ts` | przenieść, ale stronicować w bazie (Firmoster tnie w pamięci po pobraniu całości) |
| Principal żądania w AsyncLocalStorage czytany przez pomocników auth | `src/shared/lib/auth/principal.ts` | odpowiada zadaniu T0.1 w specu GatoJS (gałąź `feat/mcp-request-principal`), zrobić od nowa na `main` |
| Wybór organizacji przed zgodą, zapisany w krótkotrwałej tabeli i przekazany jako claim tokena | `src/features/mcp-connect/`, `workspace-selection.ts` | zgodne ze specem GatoJS (`McpConnectSelection`); bez warstwy działów |
| Ponowne sprawdzenie członkostwa i blokady konta przy każdym żądaniu | `resolve-principal.ts` | przenieść |
| Limit zapytań na dane uwierzytelniające w Redis z 429 i `Retry-After` | `src/shared/lib/mcp/rate-limit.ts` | przenieść; spec GatoJS zakładał limit w pamięci, bo pisano go, gdy GatoJS nie miał Redisa (już ma) |
| Audyt: kanał `MCP`, typ i identyfikator poświadczenia, nazwa narzędzia | migracja `audit_log_channel` | przenieść i rozszerzyć o odczyty (Firmoster loguje tylko zapisy) |
| Wpis logu `mcp.tool_call` bez argumentów | route + adapter | przenieść |
| Testy przez prawdziwego klienta SDK na handlerze | `src/app/api/mcp/__tests__/route.test.ts` | przenieść wzorzec |

Czego nie przenosić: warstwy działów (`dept_id`), list ról i modułów Firmostera, osobistych kluczy API jako poświadczeń MCP (spec GatoJS świadomie ich nie oferuje; do ponownej decyzji, D9), polskich komunikatów zaszytych w narzędziach.

Zmiany w specu GatoJS [proponuję]:

1. Na start tylko narzędzia do odczytu (`access: "read"`); zapisy w osobnym etapie.
2. Narzędzia generyczne z rejestru wskaźników i raportów: `list_metrics`, `query_metric(key, period, groupBy, filters)`, `list_reports`, `get_report(key, period)`, `list_attention_items(report)`. Każde sprawdza `permission` wskaźnika przez `can`.
3. Limit zapytań w Redis (wymóg dzisiaj spełniony).
4. Audyt każdego wywołania, także odczytu (wymóg RODO i klientów, patrz 5).
5. Wersja SDK: spec wybrał `@modelcontextprotocol/server` 2.x, Firmoster działa na `@modelcontextprotocol/sdk` 1.32. Zostać przy 2.x, bo spec opiera się na rewizji protokołu 2026-07-28.

### 3.7 `ai`: wywołania modeli [proponuję, poza zakresem pierwszych faz]

Potrzebny Klientowi B od razu (podsumowanie rozmowy, następny krok, ocena jakości z cytatem) i Klientowi A później (rekomendacje zamówień). Zakres: dostawca LLM z wyborem regionu, szablony promptów w module, wynik zapisywany jako propozycja (`status: proposed | accepted | rejected`, powód odrzucenia), nigdy bezpośredni zapis do danych źródłowych. Wzorzec "AI proponuje, człowiek zatwierdza z powodem" pochodzi z makiet Klienta B.

### 3.8 Adaptery zamiast założeń o rynku i dostawcy [proponuję]

GatoJS jest projektem międzynarodowym, więc każdy element zależny od kraju albo dostawcy wchodzi przez adapter. Rdzeń modułu zna tylko interfejs, a projekt instaluje konkretną implementację.

| Punkt rozszerzeń | Interfejs (roboczo) | Przykładowe adaptery | Kto potrzebuje pierwszy |
| --- | --- | --- | --- |
| Źródła danych | `defineConnectors` (3.1) | API sklepu, ERP, CRM, CSV, SFTP | A, B, C |
| Kanały dostarczania | `defineDeliveryChannel` (3.5) | mail, Slack, Teams, Google Chat, webhook | A, B |
| Dostawca LLM | `defineAiProvider({ id, generate, regions })` | Claude przez API Anthropic, przez chmurę z regionem UE lub USA, model lokalny | B |
| Transkrypcja | `defineTranscriptionProvider({ id, transcribe, regions })` | dostawcy z POC Klienta B, model lokalny | B |
| Kursy walut | `defineExchangeRateProvider({ id, rate(from, to, date) })` | bank centralny danego kraju (np. EBC, NBP), dostawca komercyjny | A |
| Kalendarz dni roboczych | `defineBusinessCalendar({ id, isBusinessDay(date) })` | święta per kraj, kalendarz firmy | A (rotacja w dniach roboczych), C (terminy) |
| Rok obrotowy | ustawienie organizacji `fiscalYearStart` | styczeń (PL, DE), kwiecień (UK), dowolny (US) | raporty roczne, numeracja z resetem rocznym |
| Identyfikatory firm i osób | `defineIdentifierTypes`, `defineCompanyLookup` ([spec](../specs/2026-12-16-business-records.md)) | pakiety PL, DE, CZ, UK, ES, US; VIES | C |
| Konwersja do PDF | interfejs konwertera ([spec](../specs/2026-12-16-business-records.md)) | usługa w kontenerze, usługa chmurowa | C |
| Prawo ochrony danych | brak kodu dla jednego reżimu; wspólne narzędzia: retencja, usuwanie po identyfikatorze zewnętrznym, maskowanie, log dostępu | RODO (A, B, C), CCPA i inne w projektach z innych rynków | A, B, C |

Zasady wspólne:

- Kwoty zawsze z kodem waluty; wskaźnik liczony w walucie bazowej organizacji (ustawienie), przeliczenie po kursie z dnia transakcji przez adapter kursów.
- Formatowanie liczb, kwot i dat przez `Intl` w locale użytkownika, nigdy na sztywno.
- Region dostawców (LLM, transkrypcja, hosting) to konfiguracja wdrożenia, nie kod modułu; moduł odmawia wysyłki do dostawcy spoza dozwolonych regionów organizacji, jeśli takie ustawienie jest włączone.

## 4. Integracje

### 4.1 Synchronizacja przyrostowa [proponuję]

- Kursor per strumień: znacznik `updatedAt` źródła albo numer zmiany, jeśli źródło go daje.
- Okno nakładania: każdy przebieg pobiera też ostatnie N godzin przed kursorem (np. 2 h przy cyklu 1 do 3 h), bo źródła rzadko gwarantują kolejność zapisów. Ten sam wzorzec ma już system dostaw Klienta A [jest]: co 15 minut przegląda okno 30 dni wstecz, deduplikuje po numerze dokumentu i przesuwa punkt kontrolny tylko po przetworzeniu całego okna.
- Pełna synchronizacja okresowa (np. w nocy raz w tygodniu) wykrywa usunięcia, których źródła przyrostowe nie zgłaszają.
- Migawki: stany magazynowe zapisujemy jako migawkę z datą przy każdej synchronizacji, bo źródła zwykle podają tylko stan bieżący, a rotacja i ryzyko braków wymagają historii.

### 4.2 Idempotencja

- Upsert po `(organizationId, sourceId, externalId)`; ponowne przetworzenie tej samej strony nic nie zmienia.
- `jobKey` zadania z oknem czasu [jest w `jobs`]: drugi przebieg tego samego okna nie startuje.
- Korekty dokumentów: rekord korygujący oznacza poprzedni jako zastąpiony (wzorzec `supersededByInvoiceId` z systemu dostaw Klienta A [jest]), zamiast go usuwać.
- Dostarczanie: klucz `reportKey:period:recipient:channel`; ponowienie nie wysyła drugi raz.

### 4.3 Błędy

- Ponowienia z wykładniczym backoffem [jest w `jobs`]; błędy trwałe (401, 403, zła konfiguracja) zatrzymują źródło i oznaczają je jako wymagające uwagi zamiast ponawiać w nieskończoność.
- Błąd pojedynczego rekordu nie przerywa przebiegu: do raportu odrzuconych trafia identyfikator zewnętrzny, numer wiersza, nazwy pól i kody błędów, nigdy surowa treść rekordu (zamówienia zawierają dane osobowe kupujących, patrz 5.5).
- Kursor przesuwa się tylko po zapisaniu całej strony w transakcji.
- Alert o nieudanych przebiegach i o "danych starszych niż X godzin" jako raport `delivery` do administratora; raporty biznesowe pokazują datę ostatniej udanej synchronizacji.
- Limity API źródeł: łącznik deklaruje limit zapytań w oknie czasu (np. 60 na minutę), a moduł odczekuje przed każdym zapytaniem, niezależnie od limitu współbieżności per źródło (`concurrency` zadań [jest]). Odpowiedź 429 z `Retry-After` odkłada przebieg o wskazany czas i nie liczy się jako nieudana próba.

### 4.4 Gdy źródło nie ma API

Kolejność zapasowych dróg [proponuję]:

1. Eksport CSV/XLSX wgrywany ręcznie przez `uploads` z zapamiętanym mapowaniem kolumn. Klient C potrzebuje tego jako pierwszego: import kilku powiązanych arkuszy, przebieg próbny, walidacja taka jak w formularzach, deduplikacja po kluczu, który bywa polem zaszyfrowanym (dopasowanie po hashu, współpraca z modułem `encryption`).
2. Eksport automatyczny źródła na SFTP lub do skrzynki S3, odbierany przez łącznik z harmonogramem.
3. Odczyt z bazy źródła tylko do odczytu (replika, widok), jeśli klient na to pozwala.
4. Mail z załącznikiem do skrzynki przyjmującej (najmniej pewne, na końcu listy).

Każda droga kończy się tym samym strumieniem i upsertem, więc model kanoniczny nie wie, skąd przyszły dane.

## 5. Bezpieczeństwo i zgodność

GatoJS jest projektem międzynarodowym: moduły z sekcji 3 nie zakładają kraju ani prawa jednego rynku. RODO i hosting w UE opisane niżej dotyczą Klientów A, B i C; projekt z innego rynku (np. USA) dobiera region i wymagania prawne w swoim wdrożeniu, a moduły dają te same narzędzia (audyt, retencja, maskowanie, region dostawców).

### 5.1 Izolacja danych klientów

- Między klientami [proponuję]: osobne wdrożenie i osobna baza na klienta (tak dziś budujemy projekty na GatoJS). Klient A i Klient B nigdy nie dzielą bazy.
- Wewnątrz klienta [jest]: organizacje GatoJS i strażnik izolacji. Nowe tabele `data-sync`, `metrics` i `delivery` mają `organizationId`, więc strażnik obejmuje je automatycznie.
- Agregaty w surowym SQL są poza strażnikiem [jest: ADR-75 blokuje surowy SQL w zadaniach organizacji]; potrzebny test architektury, że każde zapytanie wskaźnika filtruje po `organization_id` (D5).
- Obrona w głąb [proponuję, opcjonalnie]: Postgres RLS na tabelach analitycznych z `organization_id` ustawianym w sesji. Dziś [brak]; koszt wdrożenia średni, warto rozważyć przy MCP.

### 5.2 Uprawnienia na poziomie wierszy

- Klient A: organizacja i rola wystarczają (dane produktowe, bez podziału na handlowców).
- Klient B: handlowiec widzi swoje rozmowy (czy widzi własne oceny, to otwarte pytanie w materiałach POC), kierownik swój zespół, trener wszystkich handlowców [jest w makietach], dyrektor całość w agregatach. Zasada z POC: "oceniamy rozmowy, nie ludzi".
- Klient C [jest w kodzie jego aplikacji]: rola doradcy widzi tylko rekordy przypisane do siebie (kolumna przypisanego doradcy), pozostałe role widzą wszystko. Filtr jest dziś powtarzany ręcznie w każdym zapytaniu, w archiwum i w eksporcie CSV. Klient jest widoczny przechodnio, przez dokumenty, które do niego należą. To drugi projekt z tą samą potrzebą. GatoJS nie ma dziś zakresów poniżej organizacji [brak].
- [proponuję] `defineDataScope({ model, resolve: (ctx) => where })`: funkcja zwraca dodatkowy filtr Prisma dla roli (np. `ownerId = ctx.userId` albo `teamId in ctx.teamIds`). Wskaźniki, raporty i narzędzia MCP stosują go zawsze; test architektury sprawdza, że zapytania modelu z zakresem go używają. Zespoły jako nowy model albo pole członkostwa (D8). Zakres musi obsłużyć trzy kształty: właściciel rekordu (`ownerId = ctx.userId`, Klient B i C), zespół (Klient B) oraz widoczność przechodnią przez rekordy powiązane (Klient C), i obejmować także eksporty i archiwum. Domyślnie zakres jest włączony: dostęp szerszy niż zakres wymaga jawnego nadania.

### 5.3 Logi dostępu AI

- Każde wywołanie narzędzia MCP: użytkownik, organizacja, klient OAuth, nazwa narzędzia, parametry po redakcji (albo ich skrót), liczba zwróconych wierszy, czas, wynik.
- Widok dla administratora organizacji: "co AI czytało i w czyim imieniu".
- Retencja logów osobno od danych biznesowych, z decyzją klienta (D11).

### 5.4 Hosting w UE

- Aplikacja i baza: region UE dostawcy hostingu (do sprawdzenia dla wybranego dostawcy; GatoJS nie ma dziś notatek o regionach).
- LLM: Claude przez dostawcę z przetwarzaniem w UE (np. przez chmurę z regionem UE) albo bezpośrednio z umową o ochronie danych; dla Klienta B w POC jest też opcja modelu lokalnego [jest w materiałach POC]. Wybór wymaga decyzji klienta i jego IOD (D10).
- Transkrypcja (Klient B): dostawcy z przetwarzaniem w UE; POC zawiera kalkulator kosztów z przełącznikiem "tylko UE" [jest w materiałach POC].

### 5.5 RODO

- Klient A: dane analityczne to głównie produkty i ceny. Zamówienia zawierają dane osobowe kupujących; [proponuję] nie przenosić ich do bazy analitycznej (tylko identyfikator zamówienia, data, linie, kwoty, ewentualnie pseudonim klienta do analiz powracalności).
- Klient B: dane osobowe w dużej skali (nagrania rozmów, transkrypcje, notatki o klientach). Potrzebne: umowa powierzenia, rejestr czynności, minimalizacja (nie wysyłać do LLM więcej niż potrzeba), retencja nagrań i transkrypcji, log dostępu do nagrań (wymóg widoczny w materiałach POC), szyfrowanie nagrań (moduł `encryption` [jest] jako biblioteka).
- MCP: odpowiedzi narzędzi trafiają do asystenta AI poza naszą aplikacją; zakres danych w narzędziach musi być zatwierdzony przez klienta, a w razie potrzeby pola osobowe maskowane.
- Prawo do usunięcia: usunięcie organizacji kaskaduje [jest]; dla danych z łączników potrzebna jest ścieżka usunięcia rekordów osoby po jej identyfikatorze zewnętrznym [brak].

## 6. Plan etapów

Szacunki w osobodniach (os.dni) dla jednej osoby, z testami według zasad GatoJS (testy przed kodem, mutacje w trybie ścisłym). Zakres i ryzyka w każdej fazie zależą od odpowiedzi z sekcji 7. Oznaczenia: **P**: nadaje się dla praktykanta pod opieką, **D**: wymaga doświadczonej osoby.

| Faza | Zakres | Szacunek | Kto |
| --- | --- | --- | --- |
| F0. Rozpoznanie przed ofertą | dostęp testowy do API sklepu, ERP i CRM, przykładowe eksporty, decyzja Slack/Teams, słownik statusów i klucz klienta w systemie call center, region hostingu i LLM | 4 do 6 | D |
| F1. `data-sync` | kontrakt łącznika, tabele, kursory, przebiegi, zdarzenie po przebiegu, widok przebiegów dla administratora | 10 do 13 | D (rdzeń 8 do 10), P (widok przebiegów, testy łącznika przykładowego 2 do 3) |
| F1b. Łącznik CSV | wgrywanie, mapowanie kolumn, walidacja, raport odrzuconych, powiązane arkusze, przebieg próbny, deduplikacja po indeksie ślepym pola zaszyfrowanego; może wejść pierwszy (Klient C) | 6 do 9 | P (UI mapowania, testy 4 do 5), D (powiązane arkusze, deduplikacja, przegląd 2 do 4) |
| F2. `delivery` | kanały mail, Slack (webhook), Teams (Workflows), tabela wysyłek, idempotencja | 5 do 8 | P (adaptery webhooków 2 do 4), D (kontrakt, idempotencja 3 do 4) |
| F3. `metrics` i `reports` | rejestr wskaźników, agregaty, raporty z progami, harmonogram, pulpit z wykresami, zakresy wierszy w rdzeniu (jeśli D8 tak zdecyduje) | 13 do 17 (11 do 14 bez zakresów wierszy) | D (rejestr, agregaty, izolacja, zakresy wierszy, raporty per odbiorca 8 do 10), P (wykresy, sekcje pulpitu, szablony raportów 5 do 7) |
| F4. `mcp` tylko odczyt | wznowienie specu: principal, OAuth, zgoda, `/api/mcp`, narzędzia z rejestru wskaźników, limity, audyt odczytów | 14 do 18 | D (12 do 15), P (strona połączonych aplikacji, dokumentacja narzędzi 2 do 3) |
| F5. Pakiet Klienta A | łączniki: platforma sklepu, ERP, system dostaw; model kanoniczny; wskaźniki: marża, rotacja, nierotujące, nadmierne stany, ryzyko braków, zamrożony kapitał, promocje; raporty dzienne, tygodniowe, miesięczne | 22 do 32 | D (łączniki, marża, model 15 do 20), P (raporty, pulpity, testy wskaźników z danymi przykładowymi 7 do 12) |
| F6. Pakiet Klienta B | łącznik systemu call center i transkrypcji, model rozmów i ocen, karta oceny konfigurowana przez kierownika, moduł `ai` (ocena z cytatem i znacznikiem czasu, notatka, następny kontakt, szkic maila), akceptacja i korekty kierownika, przygotowanie do 1:1, pulpit kierownika, lista powrotów, zakresy wierszy, opcjonalnie karty Slack/Teams | 25 do 40 | D (zakresy wierszy, aplikacja Teams/Slack, `ai` 18 do 28), P (widoki list, szablony kart 7 do 12) |
| F7. Rekomendacje zamówień (Klient A) | prognoza popytu z historii, punkt ponownego zamówienia, propozycja ilości do akceptacji, narzędzie MCP | 15 do 25 | D |

Razem: część wspólna GatoJS (F1 do F4) 48 do 65 os.dni (46 do 62, jeśli zakresy wierszy nie trafią do rdzenia); pakiet Klienta A 22 do 32 (plus F7 15 do 25); pakiet Klienta B 25 do 40. Pakiety klientów zakładają gotową część wspólną. Bez niej pierwszy projekt niesie cały koszt wspólnej części.

Kolejność [proponuję]: F0 dla obu klientów równolegle, potem F1 i F2, F3, F4. Pakiet klienta startuje, gdy F1 i F3 mają pierwszą wersję; F4 może iść równolegle z pakietem.

## 7. Ryzyka i niewiadome

| Ryzyko | Dotyczy | Co sprawdzić przed ofertą |
| --- | --- | --- |
| Obecny system dostaw nie ma danych sprzedaży, stanów, promocji ani cen detalicznych [jest: sprawdzone w kodzie] | A | które systemy je mają i w jakiej formie |
| Brak integracji z API platformy sklepu [jest: tylko nazwa produktu w polu, import XLSX] | A | wersja platformy, dostęp do API (klucz, uprawnienia), limity, czy API daje zamówienia, linie, rabaty i promocje |
| ERP oparty na Odoo jest dziś czytany tylko dla produktów [jest] | A | czy ten sam użytkownik JSON-RPC może czytać stany i sprzedaż; jeśli nie, eksport CSV |
| Historia stanów nie istnieje | A | czy jest eksport historii; bez niej rotacja i ryzyko braków będą wiarygodne dopiero po kilku tygodniach zbierania migawek |
| Brak kursów walut [jest: porównania tylko w PLN] | A | czy są zakupy w innych walutach; jeśli tak, adapter kursów (3.8) |
| Rekomendacje zamówień wymagają długiej historii sprzedaży i czasów dostaw | A | ile miesięcy historii jest dostępne, czy czasy dostaw od dostawców są gdzieś zapisane |
| Zakres Klienta B ustalony na podstawie makiet (analiza rozmów call center); elementy z opisu (Slack/Teams, dane z CRM, widok dyrektora) w makietach nie występują | B | czy Slack/Teams, CRM i widok dyrektora wchodzą do pierwszej wersji |
| Źródło danych call center: dziś folder z nagraniami i CSV, słownik statusów i klucz klienta są otwarte [jest w materiałach POC]; CRM nienazwany | B | format eksportu, API lub SFTP, słownik statusów, klucz klienta; czy i jaki CRM |
| Teams z akceptacją wymaga aplikacji i bota (rejestracja w Azure, zgoda administratora klienta) | B | Slack czy Teams; czy dział IT klienta zgodzi się na aplikację |
| Dane osobowe w dużej skali, nagrania, wymagania regulatora branżowego | B | decyzja IOD: region, dostawca LLM i transkrypcji, model lokalny |
| Koszt transkrypcji i LLM przy dużej liczbie rozmów | B | wolumen rozmów, długość; kalkulator z POC jako punkt wyjścia |
| Spec MCP z 2026-11-28 jest wstrzymany i częściowo nieaktualny | A, B | przegląd specu (sekcja 3.6) przed szacunkiem F4 |
| Surowy SQL agregatów a strażnik izolacji | A, B | decyzja D5 przed F3 |

## 8. Decyzje do podjęcia przez nas

1. **D1.** Czy części generyczne (`data-sync`, `metrics`, `reports`, `delivery`, `mcp`) budujemy jako moduły GatoJS od pierwszego projektu, czy najpierw w projekcie i wydzielamy później? Rekomendacja: moduły GatoJS od razu dla `data-sync`, `delivery`, `mcp`; `metrics` i `reports` po pierwszym projekcie.
2. **D2.** Modele domenowe: `projectModules` na start (rekomendacja) czy od razu moduły `commerce` i `call-quality` w GatoJS?
3. **D3.** Który klient pierwszy? Klient A ma czystsze dane (produkty, mniej danych osobowych), Klient B ma gotowe makiety i POC, ale dane osobowe w dużej skali (nagrania) i decyzje IOD.
4. **D4.** Klient B: czy pierwsza wersja to sam panel z makiet, czy od razu Slack/Teams, dane z CRM i widok dyrektora (z opisu wymagań)? Rekomendacja: panel z makiet w pierwszej wersji, kanały i CRM w drugiej.
5. **D5.** Agregaty: Prisma `groupBy` (bez zmian w strażniku), zatwierdzone zapytania SQL z testem filtra, czy widoki materializowane?
6. **D6.** Hurtownia: tabele analityczne w tej samej bazie Postgres (rekomendacja na start) czy osobna baza lub silnik analityczny?
7. **D7.** Biblioteka wykresów na pulpity.
8. **D8.** Zakresy poniżej organizacji (zespoły, właściciel rekordu): nowy mechanizm `defineDataScope` w rdzeniu czy w module domenowym? Rekomendacja: w rdzeniu, bo potrzebują go już Klient B i Klient C.
9. **D9.** MCP: tylko OAuth (jak w specu) czy także klucze API dla integracji serwer do serwera?
10. **D10.** Dostawca LLM i region per projekt (Claude przez chmurę w UE, bezpośrednio z umową, model lokalny); w GatoJS tylko interfejs `defineAiProvider` (3.8).
11. **D11.** Retencja: dane synchronizowane, migawki, logi dostępu AI, nagrania.
12. **D12.** Slack czy Teams jako pierwszy kanał z kartami akceptacji.
13. **D13.** Czy wznawiamy spec MCP teraz (przed DX 3 i zadaniami Mail z kolejki), czy po nich?

## 9. Poza zakresem: wspólne klocki dla aplikacji z dokumentami biznesowymi

Aplikacja Klienta C [jest w kodzie jego aplikacji] potrzebuje klocków niezwiązanych z danymi i raportami, które w 2027 roku będą miały też inne firmy: statusy dokumentów z dozwolonymi przejściami i historią, numeracja dokumentów z licznikiem resetowanym co miesiąc, identyfikatory firm i osób z weryfikacją w rejestrach (rdzeń niezależny od kraju, pakiety krajowe; pierwszy pakiet: Polska, bo potrzebuje go Klient C; ta sama konstrukcja ma działać dla projektów z Niemiec, Czech, Wielkiej Brytanii, Hiszpanii czy USA), archiwizacja zamiast usuwania (soft delete) ze skutkami pokazanymi przed operacją oraz, najrzadziej, generowanie dokumentów z szablonów Worda do PDF. Opisuje je osobny spec: [`docs/specs/2026-12-16-business-records.md`](../specs/2026-12-16-business-records.md).

## Podsumowanie

1. GatoJS ma mocne fundamenty pod ten moduł (zadania i harmonogram z outboxem, izolacja organizacji, audyt, klucze API, mail), ale brakuje całej warstwy danych: łączników, wskaźników, raportów, Slack/Teams i kodu MCP.
2. Wspólny przepływ dla obu klientów to: łącznik, model kanoniczny, wskaźniki, raporty, dostarczanie, MCP, audyt. Generyczne części (około 48 do 65 os.dni) opłacają się przy dwóch projektach; modele domenowe zaczynamy w projektach.
3. MCP ma gotowy w większości spec GatoJS i działający wzorzec w Firmosterze (rejestr narzędzi, OAuth z wyborem organizacji, limity w Redis, audyt); zmiana kierunku: start tylko z odczytem i narzędzia generowane z rejestru wskaźników.
4. Klient A: system dostaw daje tylko ceny zakupu; sprzedaż, stany i promocje trzeba dopiero pozyskać z platformy sklepu i ERP, a dostęp do ich API to główne ryzyko oferty.
5. Klient B: wymagania wynikają z makiet (AI ocenia rozmowy call center z cytatami, proponuje notatkę, następny kontakt i mail, kierownik akceptuje lub poprawia); największe tematy przed ofertą to format danych z systemu call center, decyzje IOD (nagrania, region LLM i transkrypcji) oraz to, czy Slack/Teams i CRM wchodzą do pierwszej wersji.
