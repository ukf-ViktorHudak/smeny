# Rozšírenie: Výdavky a Prehľad

Zadanie pre Claude Code (Projects). Toto je plán, nie hotový návrh kódu. Pred každou fázou si najprv preštuduj existujúci kód.

## Cieľ

Rozdeliť existujúcu aplikáciu Plánovač smien (repo `smeny`, GitHub Pages) na dve samostatné časti, medzi ktorými sa prepína cez hlavné menu:

- **Smeny:** súčasný kalendár so smenami, bez funkčných zmien.
- **Financie:** nová časť s dvoma podsekciami:
  - **Výdavky:** import bankového výpisu, automatické triedenie do kategórií, zoznam transakcií.
  - **Prehľad:** grafy a štatistiky: porovnanie príjmov (zo smien) a výdavkov, rozdelenie výdavkov podľa kategórií a obchodov, trendy v čase, rozpočty.

Obe časti majú pôsobiť ako samostatné „aplikácie“ v jednej. Časť Smeny zostáva funkčne bez zmeny. Aplikáciu používa iba jeden človek (ja), na iPhone a PC.

## Tvrdé pravidlá (platia vždy)

1. **Nemeň existujúce dáta smien.** Nemeň názvy ani formát kľúčov úložiska ani dátovú štruktúru smien. Nové dáta ukladaj pod nové kľúče. Ak by niečo vyžadovalo zmenu existujúcich dát, zastav sa a opýtaj sa.
2. **Repo je verejné.** Nikdy doň nedávaj reálne bankové dáta, IBAN, mená, tokeny ani heslá. Na testy používaj iba `tests/vzor-pohyby-ofx.xml` (vymyslené dáta).
3. **Bankové dáta neopúšťajú zariadenie** okrem existujúcej synchronizácie do súkromného sync repozitára. Žiadne externé API, analytika ani CDN, ktoré by mohli vidieť dáta.
4. **UI je po slovensky**, štýl a tmavý režim zostávajú ako v súčasnej aplikácii.
5. **Jeden PR na úlohu, nikdy nemerguj sám.** V popise PR uveď, ako si zmenu otestoval.
6. **Ak ti niečo chýba alebo si nie si istý, napíš presne čo a zastav sa.** Nehádaj.

## Štruktúra aplikácie

- **Hlavné menu** s dvoma veľkými voľbami: **Smeny** (kalendár) a **Financie**. Z oboch častí sa dá jedným ťuknutím vrátiť do menu alebo prepnúť do druhej časti.
- **Smeny** vyzerajú a fungujú presne ako teraz, pribudne len cesta späť do menu.
- **Financie** majú vlastnú navigáciu medzi podsekciami **Výdavky | Prehľad** a vlastné nastavenia (kategórie, pravidlá). Nastavenia smien sa s nimi nemiešajú.
- Aplikácia si pamätá, ktorú časť mal používateľ otvorenú naposledy, a pri spustení sa vráti tam. *(Alternatíva: vždy začať v menu. Navrhni, čo je na iPhone praktickejšie, a opýtaj sa.)*
- Kód každej časti drž oddelený (vlastné súbory alebo moduly), aby zmena v jednej časti nerozbila inú. Spoločné sú len štýly, synchronizácia a čítanie príjmov zo smien pre Prehľad.

## Časť Výdavky

### Import
- Vstup: **Export pohybov** z Tatra banky vo formáte **XML (OFX)**, export sa robí v mobilnej aplikácii aj internet bankingu, ľubovoľné obdobie. Výber súboru v aplikácii, funguje na iPhone aj PC.
- Spracovanie výlučne v prehliadači (napr. `DOMParser`), bez odosielania súboru kamkoľvek.

### Mesačná logika (podobne ako kalendár smien)
- Výdavky sa zobrazujú a počítajú **po mesiacoch**, podobne ako kalendár. Používateľ prepína mesiace šípkami.
- Súbor môže pokrývať celý mesiac, časť mesiaca alebo aj viac mesiacov (napr. 15. 1. – 15. 2.). Transakcie sa automaticky roztriedia do mesiacov podľa dátumu.
- **Pokrytie:** pri každom importe si ulož obdobie súboru (`DTSTART` – `DTEND`). Z toho aplikácia pre každý mesiac vie, ktoré dni už má:
  - **Úplný mesiac:** pokryté všetky dni.
  - **Neúplný mesiac:** napr. „údaje do 15. 1.“. Aplikácia s nimi normálne pracuje (súčty, kategórie, prehľad), ale zreteľne ukazuje, že mesiac ešte nie je kompletný.
  - **Medzera:** napr. chýbajú dni 10.–14. Aplikácia to ukáže, aby si vedel, za ktoré dni treba ešte stiahnuť výpis.
- Keď neskôr nahrám zvyšok mesiaca (aj s prekryvom, napr. 1.–31. 1. po tom, čo som už mal 1.–15. 1.), doplnia sa len chýbajúce transakcie (deduplikácia nižšie) a stav mesiaca sa aktualizuje.
- **Porovnanie neúplného mesiaca** s minulým mesiacom má porovnávať rovnaké obdobie (napr. 1.–15. január vs. 1.–15. december), inak by výsledok bol zavádzajúci.
- **Pozor na posun dátumov:** platba kartou z 31. 1. sa môže zaúčtovať až 2. 2. a objaví sa až v exporte, ktorý pokrýva február. Mesiac preto považuj za úplný, až keď pokrytie siaha aspoň 3 dni do nasledujúceho mesiaca, alebo to v stave mesiaca jasne vysvetli.
- Štruktúra (pozri `tests/vzor-pohyby-ofx.xml`): `OFX > STMTRS > BANKTRANLIST > STMTTRN`. Každá transakcia má:
  - `TRNTYPE`: `DEBIT` = výdavok, `CREDIT` = peniaze prišli na účet
  - `DTPOSTED`: dátum zaúčtovania `YYYYMMDD`
  - `TRNAMT`: suma s desatinnou **bodkou**, vždy kladná
  - `NAME`: popis (pri karte obsahuje obchod, pozri nižšie)
  - `MEMO`: typ operácie (napr. „POS nakup“, „AP nakup POS“) alebo správa pre prijímateľa
  - `BANKACCTTO`: protiúčet (`ACCTID` 0 pri platbe kartou)
  - `CURRENCY`
- **Parsovanie `NAME` pri platbe kartou.** Formát: `<maskovaná karta> <mesto> <meno držiteľa> <YYYYMMDD> <HH:MM:SS> <suma>EUR <obchod>`, napr. `400000******0000 Bernolakovo NOVAK JAN 20261127 17:06:52 15.30EUR McDonald's - Triblavin`.
  - **Obchod** = všetko za `<suma>EUR `. Spoľahlivý oporný bod je regex na `\d{8} \d{2}:\d{2}:\d{2} [\d.]+[A-Z]{3} (.+)$`.
  - **Dátum a čas platby** z `NAME` (môže sa líšiť od `DTPOSTED` o 1–2 dni). V prehľadoch používaj dátum platby, ak existuje.
  - **Mesto** = text medzi kartou a menom držiteľa. Meno držiteľa sa dá zistiť ako opakujúci sa reťazec naprieč transakciami, ale ak to nie je jednoduché, mesto vynechaj, nie je nutné.
  - Maskované číslo karty a meno držiteľa **neukladaj**, nie sú potrebné.
  - Platba v cudzej mene: suma za číslom môže mať iný kód meny ako EUR. `TRNAMT` je vždy v mene účtu. *(Neoverené na reálnych dátach.)*
- **Iné transakcie (prevody):** `NAME` je meno protistrany, `MEMO` správa. Obchod = `NAME`.
- XML entity (`&apos;`, `&amp;`) dekóduj, `DOMParser` to robí automaticky.
- **Duplicity:** výpisy sa môžu prekrývať a OFX tu nemá jedinečné ID transakcie. Kľúč = `TRNTYPE` + `DTPOSTED` + `TRNAMT` + celý `NAME` + `MEMO` (pri karte obsahuje čas na sekundu, takže je prakticky jedinečný). Ak sa v jednom súbore vyskytnú dve úplne rovnaké transakcie, ponechaj obe (pridaj poradové číslo v rámci súboru). Opakovaný import toho istého súboru nesmie nič zdvojiť.
- Po importe zobraz súhrn: koľko nových transakcií, koľko preskočených duplicít, koľko nezaradených.

### Príjmy na účte (CRDT)
- Na tento účet si posielam peniaze z vlastného účtu, výplata chodí inam. **Prevody z mojich vlastných účtov sa nepočítajú ako príjem** a neovplyvňujú prehľad. Príjem sa berie výlučne zo smien.
- **Vrátenie od obchodu** (`CREDIT` s formátom platby kartou v `NAME`, napr. ALZA.SK) sa automaticky odpočíta od výdavkov v kategórii toho obchodu.
- **Vrátenie od človeka:** občas niekomu niečo kúpim a on mi pošle peniaze späť. Taký `CREDIT` prichádza z cudzieho IBAN-u, ktorý nie je v „Moje účty“.
  - Aplikácia ho pri importe neprideľuje automaticky, ale označí ho **„Čaká na rozhodnutie“** a v súhrne importu sa opýta: **Vrátenie za nákup / Iný príjem / Ignorovať**.
  - **Vrátenie za nákup:** vyberiem kategóriu (napr. Reštaurácie) alebo priamo konkrétnu transakciu, ku ktorej patrí. Suma sa odpočíta od výdavkov v tej kategórii a mesiaci, takže výdavky ukazujú len to, čo som naozaj minul ja. Ak vrátenie príde v inom mesiaci ako nákup, odpočíta sa v mesiaci nákupu, ak som vybral konkrétnu transakciu, inak v mesiaci, keď prišlo.
  - **Iný príjem:** napr. darček alebo predaj vecí. Zobrazí sa v Prehľade **zvlášť** ako „Ostatné príjmy“, nemieša sa s príjmom zo smien.
  - **Ignorovať:** nezapočíta sa nikam.
  - Voľba sa dá uložiť ako pravidlo pre daný IBAN (napr. „od tohto človeka vždy vrátenie“), ale predvolene sa pýta zakaždým.
- Prehľad ukáže počet transakcií, ktoré ešte čakajú na rozhodnutie, aby výsledky neboli nepresné.

### Sporenie a investície (nie sú výdavky)
- Každý mesiac posielam peniaze na **sporiaci účet** v Tatra banke (prípadne aj pravidelnú investíciu). Tieto peniaze nie sú minuté, preto sa **nepočítajú do výdavkov** ani do grafov výdavkov.
- Každá transakcia má **typ** (nezávisle od kategórie):
  - **Výdavok:** bežné platby, ide do výdavkov a kategórií.
  - **Sporenie / investícia:** prevod na sporiaci alebo investičný účet.
  - **Výber zo sporenia:** `CREDIT` zo sporiaceho účtu, znižuje čisté sporenie za mesiac.
  - **Vlastný prevod:** peniaze prišli z môjho iného účtu, ignoruje sa.
  - **Vrátenie:** od obchodu alebo od človeka, odpočíta sa od výdavkov.
  - **Iný príjem:** zobrazí sa zvlášť ako „Ostatné príjmy“.
  - **Čaká na rozhodnutie:** neznámy `CREDIT`, kým ho neurčím.
- **Rozpoznanie:** pravidlo podľa **IBAN protiúčtu** (`BANKACCTTO/IBAN`), nie podľa textu, je to spoľahlivejšie. V nastaveniach Financií zoznam „Moje účty“: IBAN + názov + typ (sporiaci, investičný, môj bežný účet). Všetky transakcie s týmto IBAN dostanú typ automaticky. Pri prvom výskyte neznámeho IBAN-u, kde je ako protistrana moje meno, sa aplikácia opýta, či ide o môj účet.
- Typ sa dá pri transakcii ručne zmeniť (a uložiť ako pravidlo).
- IBAN-y mojich účtov sú osobné údaje: patria len do dát v aplikácii a do sync repozitára, nikdy do kódu ani testov.

### Kategórie a pravidlá
- Predvolené kategórie (dajú sa upravovať, pridávať, mazať): Jedlo, Reštaurácie, Doprava, Benzín, Bývanie, Predplatné, Drogéria, Zdravie, Šport, Elektronika, Oblečenie, Zábava, Ostatné, **Nezaradené**.
- **Pravidlá:** „ak popis obsahuje X → kategória Y“ (bez ohľadu na veľké písmená a diakritiku). Predpriprav pár pravidiel (LIDL, BILLA, TESCO, KAUFLAND → Jedlo; SLOVNAFT, OMV → Benzín; BOLT, DPB → Doprava; SPOTIFY, NETFLIX, APPLE.COM → Predplatné…).
- Pri ručnej zmene kategórie sa aplikácia opýta: „Uložiť ako pravidlo pre všetky transakcie s ‚…‘?“ Pravidlo sa aplikuje aj na existujúce nezaradené transakcie.
- Správa pravidiel v nastaveniach (zoznam, úprava, mazanie).

### Zoznam transakcií
- Po mesiacoch, filter podľa kategórie, vyhľadávanie v popise.
- Pri transakcii zmena kategórie, voliteľná poznámka, možnosť označiť „nezapočítavať“.

## Časť Prehľad

Výber mesiaca (predvolene aktuálny), prepínanie šípkami ako v kalendári. Hore stav mesiaca (úplný / neúplný „do X.“ / medzera) a upozornenie, ak mesiac nemá importovaný výpis alebo má veľa nezaradených transakcií (prehľad by bol nepresný).

### Základné čísla (kartičky hore)
- **Príjem:** čistý odhad zo smien za daný mesiac, tak ako ho už aplikácia počíta (žiadny nový výpočet odvodov či dane).
- **Výdavky:** súčet za mesiac.
- **Sporenie:** odoslané na sporenie a investície − výbery zo sporenia (čisté sporenie za mesiac).
- **Zostatok:** príjem − výdavky − sporenie (čo ostalo voľné).
- **Miera úspor:** (sporenie + zostatok) ako % z príjmu. Zobraz aj samotné sporenie ako % z príjmu.
- **Trend sporenia:** v grafe príjem vs. výdavky (pozri nižšie) pridaj sporenie ako tretí stĺpec.
- **Priemerný denný výdavok** a pri neúplnom mesiaci **odhad do konca mesiaca** (aktuálne tempo × zostávajúce dni). Odhad jasne označ ako odhad.
- Pri každom čísle zmena oproti minulému mesiacu (▲/▼ a %). Pri neúplnom mesiaci porovnávaj rovnaké obdobie.

### Grafy
1. **Výdavky podľa kategórií:** prstencový graf + tabuľka so sumou a percentom. Ťuknutím na kategóriu sa zobrazia jej transakcie.
2. **Kumulatívne výdavky v mesiaci:** čiara „koľko som minul k danému dňu“ pre aktuálny a minulý mesiac v jednom grafe. Hneď vidno, či míňam rýchlejšie ako minule.
3. **Príjem vs. výdavky za 6–12 mesiacov:** stĺpcový graf (dva stĺpce na mesiac) + čiara zostatku.
4. **Kalendár výdavkov (heatmapa):** mesačná mriežka ako v kalendári smien, deň zafarbený podľa výšky výdavkov. Ťuknutím na deň sa zobrazia jeho transakcie.
5. **Vývoj kategórie v čase:** po výbere kategórie stĺpce za posledných 12 mesiacov.

### Štatistiky a zoznamy
- **Top 5 obchodov** podľa sumy a podľa počtu nákupov.
- **Najväčšie jednotlivé výdavky** v mesiaci.
- **Výdavky podľa dňa v týždni** (napr. „najviac míňaš v piatok“).
- **Pravidelné platby a predplatné:** automaticky rozpoznané platby u toho istého obchodu s podobnou sumou každý mesiac (Spotify, Netflix, nájom…), s mesačným aj ročným súčtom. Pomáha nájsť zabudnuté predplatné.
- **Prepojenie so smenami:** koľko odpracovaných dní/hodín „stojí“ daná kategória, napr. „Reštaurácie tento mesiac = 1,5 dňa v I2M“. Prepočet podľa sadzieb, ktoré už aplikácia má v nastaveniach smien.

### Rozpočty a ciele (fáza 8, voliteľné)
- **Mesačný limit pre kategóriu** (napr. Reštaurácie 150 €) s ukazovateľom priebehu a upozornením pri 80 % a 100 %.
- **Cieľ sporenia** (napr. na cestu): cieľová suma a dátum, aplikácia ukáže, koľko treba mesačne odložiť a či sa to podľa doterajšieho zostatku darí.
- **Ročný prehľad:** súčty za rok po kategóriách a mesiacoch.

Grafy kresli bez externých knižníc z CDN (napr. vlastné SVG). Ak je knižnica nevyhnutná, opýtaj sa. Grafy musia byť čitateľné na šírke iPhonu a v tmavom režime.

## Synchronizácia

- Transakcie, kategórie a pravidlá sa synchronizujú cez **existujúci** mechanizmus so súkromným sync repozitárom (všetky jednotlivé transakcie).
- Nové dáta ulož do samostatného súboru alebo kľúča, nie do dát smien.
- Pridaj verziu dátovej schémy výdavkov, aby sa v budúcnosti dali robiť migrácie.
- Konflikty: rovnaká logika ako pri smenách. Ak tam žiadna nie je, navrhni ju a opýtaj sa.

## Testovanie

- `tests/vzor-pohyby-ofx.xml`: vymyslený export za november 2026 (47 transakcií: 42× DEBIT spolu 1 679,43 €, 5× CREDIT spolu 1 384,99 €). Obsahuje:
  - 200 € na sporiaci účet `SK0000000000000000000009` a 100 € investícia na `SK0000000000000000000008`,
  - 50 € výber zo sporiaceho účtu `…0009`,
  - 15 € od „KOVAC PETER“ (`SK0000000000000000000007`, poznámka „za obed“): vrátenie od človeka,
  - 2× vlastný prevod z `SK0000000000000000000003` (800 € + 500 €),
  - 19,99 € vrátenie od ALZA.SK.
- Kontroly, ktoré musia prejsť (po nastavení `…0009` = sporiaci, `…0008` = investičný, `…0003` = môj bežný účet):
  - import načíta 47 transakcií, opakovaný import pridá 0,
  - 15 € od KOVAC PETER sa po importe zobrazí ako „Čaká na rozhodnutie“; po voľbe „Vrátenie za nákup“ v kategórii Reštaurácie sa výdavky tejto kategórie znížia o 15 €,
  - výdavky = 1 379,43 € (DEBIT bez sporenia a investície), po odpočítaní vrátenia od ALZA 1 359,44 € (a po rozhodnutí o 15 € od KOVAC PETER 1 344,44 €),
  - čisté sporenie = 250,00 € (200 + 100 − 50),
  - z `NAME` sa správne vytiahne obchod (napr. `McDonald's - Triblavin`, `BILLA 113`),
  - prevody z vlastného účtu (2× CRDT) nie sú v prehľade ako príjem,
  - existujúce dáta smien po aktualizácii zostanú nezmenené (otestuj na kópii dát),
  - funguje na iPhone (Safari, aplikácia z plochy) aj na PC.

## Poradie práce (každá fáza = samostatné vlákno a PR)

1. **Prieskum:** popíš súčasnú štruktúru kódu, úložisko (kľúče) a synchronizáciu. Nič nemeň. Navrhni, kam dať nové časti.
2. **Hlavné menu** (Smeny / Financie) + prázdna časť Financie s podsekciami Výdavky a Prehľad.
3. **Import OFX** + ukladanie transakcií + deduplikácia + mesačné pokrytie.
4. **Kategórie, typy transakcií (sporenie, vlastné prevody…), „Moje účty“ a pravidlá** + zoznam transakcií.
5. **Synchronizácia** výdavkov.
6. **Prehľad, základ:** kartičky s číslami, graf kategórií, kumulatívne výdavky, top obchody.
7. **Prehľad, rozšírenie:** trendy za 6–12 mesiacov, heatmapa, deň v týždni, pravidelné platby, prepojenie so smenami.
8. **Rozpočty a ciele** (voliteľné), ročný prehľad.

Ďalšiu fázu začni až po mojom merge predchádzajúcej.

## Otvorené otázky

- Ako presne vyzerá `NAME` a `MEMO` pri bežnom prevode a pri platbe v cudzej mene (overím a doplním).
