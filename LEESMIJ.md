# Loonsche Land – ZenChef hulp (Chrome-extensie)

Werkt op `app.zenchef.com` en doet drie dingen:

1. **Alle reserveringen op één pagina.** In de lijstweergave toont ZenChef 12 reserveringen per pagina ("1 van 3 pagina's"). De extensie zet die paginagrootte op 1000, zodat alles onder elkaar staat. Je account hoeft daarvoor niets te mogen aanpassen: het gebeurt alleen in je eigen browser.
2. **Allergenen uit interne notities als tag.** Notities zoals "1x glutenintolerant" of "allergisch voor noten" krijgen een rode tag (⚠ Gluten, ⚠ Noten). Als je met de muis over een tag gaat, zie je de zin waar hij uit komt.
3. **Export naar de daglijst.** Met de knop **Daglijst** rechtsonder kies je een datum en download je de daglijst als `DD-MM.xlsx`, met:
   - de datum (A1) en het tijdstip van de export (K28)
   - **Gasten ontbijt (G1):** het aantal ontbijtgasten van de *volgende ochtend* (lijst van zondag 13-12 → ontbijt maandag 14-12). De extensie haalt dat dagoverzicht zelf op; geannuleerd en no-show tellen niet mee.
   - **Park open tot (B25):** de sluitingstijd van de Efteling die dag, van de openingstijdenkalender op efteling.com. Voor dagen in het verleden geeft de Efteling geen tijden meer; dan blijft het veld leeg.
   - couverts en tafels per kwartier (17.00 – 21.00), alleen uit de dienst **Diner** (en elke dienst waarin "diner" voorkomt, zoals "Diner kerst" of "Diner Oud & Nieuw"); de totalen worden door de formules in het bestand berekend. "Tafels" is het aantal reserveringen (een groep aan 2 tafels telt als 1).
   - één regel per reservering met allergie of dieetwens (B18 – B23), bijvoorbeeld `19:00 1x gluten en lactose allergie`. De extensie gebruikt daarvoor de allergieën die de gast zelf opgaf, de regel "Allergie/dieetwensen:" uit de interne notitie, vrije tekst van het personeel waarin een allergie staat, en de opmerking van de gast. Komen er meer dan 6, dan gaat de rest in het notitievak rechts (I17).

   Geannuleerde reserveringen, no-shows en de wachtlijst tellen niet mee.

De tags verschijnen in de lijstweergave in de kolom "Meer informatie" (naast de tags van ZenChef zelf), en in de kaartweergave boven de notitie. Personeelsbezetting (namen en tijden) en de specials (vis en soep van het seizoen) laat de extensie leeg, zodat je ze per dag invult. Het veld voor de dessertkar wordt leeggemaakt.

## Installeren

1. Zet de map `zenchef-extensie` op een vaste plek, bijvoorbeeld in Documenten.
2. Ga in Chrome naar `chrome://extensions`.
3. Zet rechtsboven **Ontwikkelaarsmodus** aan.
4. Klik op **Uitgepakte extensie laden** en kies de map `zenchef-extensie`.
5. Herlaad ZenChef.

## Sjabloon aanpassen

Het sjabloon is jullie eigen daglijst (17-10.xls), omgezet naar .xlsx. Wil je de vaste gegevens aanpassen, doe dan het volgende:
open de daglijst in Excel, pas hem aan, kies *Opslaan als → Excel-werkmap (.xlsx)* en upload het bestand in de **opties** van de extensie (rechtsklik op het extensie-icoon → Opties). Laat de indeling van het tabblad "Daglijst" hetzelfde.

In de opties kun je ook eigen zoekwoorden voor allergenen toevoegen, en de functies 1 en 2 aan- of uitzetten.

## Privacy

De extensie leest alleen wat ZenChef al naar je browser stuurt. Ze verstuurt niets en wijzigt niets in ZenChef. De export maakt ze lokaal in je browser.
