# Livekamer

[Open Livekamer in je browser](https://verdanskio.github.io/tiktokliveviewer/). De GitHub Pages-versie werkt zonder installatie en zonder TikTok-login.

## Een openbare LIVE bekijken

1. Vul een gebruikersnaam, `@naam`, volledige profiellink of LIVE-link in. Bij een verkorte deellink heb je de naam nodig.
2. Kies **LIVE bekijken**. Bij **Automatisch** opent zonder eigen voorkeur [MultiStream](https://multistream.cc/) in de pagina. Klik zo nodig op **Enter** of op afspelen. Met **Stop** sluit je de hele speler.
3. Krijg je geen beeld in MultiStream? Bij **Automatisch** kun je onder de speler op **Geen beeld? Probeer Tik.Tools** klikken. Je kunt ook **Tik.Tools** kiezen en op **LIVE bekijken** klikken. In deze modus kun je de beeldkwaliteit aanpassen als er meerdere kwaliteiten beschikbaar zijn. Deze optie heeft een eigen zoeklimiet.
4. Als de video via Tik.Tools speelt, klik je desgewenst op **Onthoud Tik.Tools voor dit profiel**. Bij **Automatisch** kiest Livekamer daarna op deze browser Tik.Tools voor die naam. Andere profielen blijven bij MultiStream. Een handmatig gekozen speler heeft voorrang. Vul de naam in en kies **Voorkeur wissen** om de instelling te verwijderen.
5. Met een directe HTTPS-videolink gebruikt Livekamer de eigen speler voor HLS, FLV, MPEG-DASH, MP4 of WebM.

Een link zoals `#tools/@demo` aan het einde van het pagina-adres vult dat openbare profiel in en selecteert Tik.Tools voor die naam. De pagina doet pas een profielopzoeking na een klik op **LIVE bekijken**. Een link slaat zelf geen voorkeur op.

Kies **Hondje Woef** om een uitzending met chat te openen. De link `#woef/@demo` kiest die speler vooraf en schakelt de lijst van Tik.Tools uit. De externe dienst krijgt de openbare profielnaam zodra je op **LIVE bekijken** klikt en kan sessies en kijkersactiviteit bijhouden. **Open apart** opent dezelfde kanaalpagina in dit tabblad.

Met `#multi/@demo` kiest de pagina **MultiStream** voor het ingevulde profiel. Deze link negeert de opgeslagen Tik.Tools-voorkeur, laat de internationale lijst weg en opent geen kanaal voordat je zelf op **LIVE bekijken** klikt. Handmatig wisselen blijft mogelijk. De knop **Opnieuw laden** vraagt alleen het getoonde kanaal opnieuw op via MultiStream, ook als je intussen een andere naam hebt getypt.

De melding “This TikTok creator couldn't be found” kan ook volgen op een tijdelijke fout bij het opzoeken van de naam. [MultiStream kan deze uitkomst tot een uur bewaren](https://github.com/designdelulu/multistream/blob/master/docs/TIKTOK.md#resolver-safety-production-endpoint). Livekamer kan die servercache niet verversen. De melding “playback could not be resolved” betekent dat MultiStream geen bruikbare videobron heeft gevonden.

## Voorgestelde wijziging voor MultiStream

De [serverpatch](contrib/multistream-resolver.patch) is bedoeld voor de beheerder van [MultiStream](https://github.com/designdelulu/multistream) en draait niet op GitHub Pages. De wijziging onderscheidt een expliciet onbekend profiel van een onverwacht antwoord. Bij dat laatste blijft de fout buiten de negatieve cache. Verder ondersteunt de patch numerieke statusvelden als tekst en al gedecodeerde streamgegevens. Een geweigerde aanvraag of onbevestigde LIVE levert geen video op.

De patch is getest op de bronbestanden met Git-objecten `a81b2afe9f8f5189ea757c21470a982171e8a249` en `d479b0b5bddbb19e732c7aa21eca3ff01a144bc2`. De 95 controles in `php tests/tiktok-resolve-unit.test.php` gebruiken nagebootste antwoorden. [MIT-licentie van MultiStream](contrib/MultiStream-LICENSE.txt).

## Beschikbaarheid en privacy

De standaardspeler opent het openbare kanaal via de deelpagina van MultiStream. De speler ontvangt de naam van de maker. De [TikTok-ondersteuning is experimenteel](https://github.com/designdelulu/multistream/blob/master/docs/TIKTOK.md). De aanbieder documenteert een limiet van 20 aanvragen per minuut per IP-adres. Livekamer legt geen kijktimer op. Beschikbaarheid is afhankelijk van de uitzending en de aanbieders. MultiStream heeft een eigen interface en kan kanaalvoorkeuren opslaan in de browser. Livekamer leest de inhoud van de externe speler niet uit.

De [openbare lijst van Tik.Tools](https://tik.tools/docs) bevat maximaal tien internationale kanalen. Livekamer haalt die selectie ten hoogste eens per vijf minuten per geopende pagina op. De lijst kan alleen namen en kijkersaantallen bevatten. De speler haalt de videobron op zodra je een kanaal kiest. De [Belgische ranglijst van TokTokData](https://toktokdata.live/rankings/be/popular-live) opent apart.

Bij gebruik van de Tik.Tools-speler, ook via een opgeslagen voorkeur of een vooringevulde link, stuurt Livekamer de openbare gebruikersnaam van de maker naar [Tik.Tools](https://tik.tools/docs) via `/webcast/room_video`. De [SDK](https://github.com/tiktool/tiktok-live-recorder) ondersteunt aanvragen zonder sleutel met een limiet per IP-adres. Er gaan geen TikTok-inloggegevens of extra linkparameters mee. Als de lijst al een geldige bron voor dezelfde naam bevat, is deze aanvraag overbodig.

De ingebouwde speler gebruikt de beschikbare openbare videobronnen. Browsers met ondersteuning voor live FLV via Media Source Extensions beginnen met FLV wanneer die variant beschikbaar is. Andere browsers beginnen met HLS. Bij een technische fout kan de speler één keer wisselen tussen de twee formaten van dezelfde kwaliteit. De speler stopt bij een expliciete toegangsweigering. Streams met een gemelde leeftijdsgrens of aanmeldplicht worden niet geopend.

De website is openbaar. De Tik.Tools-speler bewaart recente openbare videolinks maximaal twee minuten in het geheugen van het tabblad om herhaalde aanvragen te beperken. Na een afspeelfout of het einde van een video vervalt de opgeslagen bron direct. Bij het verlaten van de pagina wordt het geheugen leeggemaakt. Livekamer bewaart alleen uitdrukkelijk gekozen spelervoorkeuren per gebruikersnaam in de lokale browseropslag. Livekamer houdt geen zoekgeschiedenis bij. TikTok, de videobron en externe diensten kunnen verbindingen registreren. Volledige anonimiteit is niet gegarandeerd. Links naar andere websites kunnen een bestaande aanmelding op die sites gebruiken.

## GitHub Pages

Publiceer `index.html`, `styles.css`, `browser.css`, `browser.js`, `public-live.js`, `playback.js` en `.nojekyll` vanuit de hoofdmap. Voor de browsertests met gesimuleerde bronnen gebruik je `node --test test_browser.js test_playback.js` met Node.js 20 of hoger.

# Optionele lokale versie

De onderstaande instructies horen bij `local.html` met een eigen Python-helper. Ze zijn alleen van toepassing op de afzonderlijke lokale speler.

## Direct gebruiken op Windows

1. Pak de ZIP uit of download de bronbestanden uit de repository naar een eigen map.
2. Controleer of `Python` en `FFmpeg` beschikbaar zijn. Installeer de Python-afhankelijkheden met `py -3 -m pip install -r requirements.txt`.
3. Dubbelklik op `Start-Live-Viewer.cmd`. De website opent op `http://127.0.0.1:8765/`.
4. Plak een openbare LIVE-link of voer de gebruikersnaam in en klik op de afspeelknop.
5. Laat het zwarte venster open zolang je kijkt. Sluit het venster om de lokale speler af te sluiten.

De directe openbare speler is de standaard. TikTok geeft niet bij iedere LIVE een openbare videobron aan de lokale helper vrij. Na het invoeren van een volledige profiel- of LIVE-link verschijnt ook **Open bij Hondje Woef**. Dit opent de externe website van die onafhankelijke dienst in een nieuw tabblad, zonder daar TikTok-inloggegevens aan te leveren. Livekamer gebruikt geen API of videobestanden van die website. De externe dienst kan zelf kijkers tellen en is verantwoordelijk voor zijn eigen gegevensverwerking en beschikbaarheid.

## Direct kijken met je TikTok-account

1. Zorg dat het Python-pakket Playwright beschikbaar is (`py -3 -m pip install playwright`). Gebruik een ondersteunde geïnstalleerde desktopbrowser, of installeer de bijbehorende Playwright-browser met `py -3 -m playwright install chromium`.
2. Selecteer de kijkmodus **Met TikTok-account / 18+** in Livekamer. Een optioneel e-mailadres wordt uitsluitend lokaal doorgegeven aan het officiële TikTok-aanmeldvenster.
3. Klik op de knop om je TikTok-account te verbinden. Er wordt een aparte browsersessie geopend. Meld je handmatig aan bij TikTok en voltooi eventuele leeftijds-, identiteits- of beveiligingscontroles op de officiële TikTok-website.
4. Zodra de sessie verbonden is, voer een LIVE-link in en klik op LIVE bekijken. De helper vraagt videometadata op met deze geautoriseerde browsersessie, zonder een LIVE-chat te openen.
5. Gebruik de ontkoppelknop om de browsersessie te sluiten. Je gewone browserprofielen en GitHub bevatten geen gegevens uit de tijdelijke accountbrowser.

Start de helper rechtstreeks op je eigen computer met `Start-Live-Viewer.cmd`. In een afgeschermde testomgeving zonder internettoegang kan de afzonderlijke aanmeldbrowser niet worden gestart of TikTok bereiken.

LIVE-uitzendingen waarvoor je moet inloggen of waarvoor een leeftijdsvereiste geldt, worden alleen afgespeeld als TikTok deze videobron daadwerkelijk aan jouw account beschikbaar stelt. De speler probeert geen toegangs- of leeftijdscontrole te omzeilen. De inlogsessie blijft in het afzonderlijke tijdelijke browserprofiel en wordt niet naar GitHub of andere diensten geëxporteerd. De werking van een bepaalde uitzending en onzichtbaarheid in de kijkerslijst zijn niet gegarandeerd.

## Accountmodus via TikTok-profiel

De accountmodus gebruikt de LIVE-voorvertoning die TikTok zelf op het openbare profiel toont wanneer je ingelogd bent. Open het profiel vanuit Livekamer, zonder naar de LIVE-ruimte te gaan. Kies daarna alleen de TikTok-profieltab in het schermdeelvenster van je browser en selecteer de videovoorvertoning. De weergave blijft in de browser en wordt niet naar de lokale helper of een andere server gestuurd.

Je account blijft in het normale TikTok-tabblad. Livekamer leest geen wachtwoord, sessiecookie of e-mailadres. De tab moet open blijven. TikTok bepaalt of een account een LIVE-voorvertoning krijgt, hoe lang die speelt en of die geluid bevat. Tijdens de test was de voorvertoning zichtbaar en gedempt. TikTok kan het bekijken van de voorvertoning registreren. Volledige onzichtbaarheid in een kijkerslijst is niet bewezen.

Deze modus vereist een browser met ondersteuning voor het delen van een browsertabblad. Gebruik zo nodig Chrome of Brave en meld je daar bij TikTok aan.

De download-ZIP bevat een projectlokale versie van yt-dlp die voorrang krijgt op de systeemversie. Je kunt die versie bijwerken via `py -3 -m pip install --upgrade --target .deps yt-dlp`. Dit verandert je bestaande programma's niet. Optioneel ondersteunt de helper Streamlink als aanvullende bronzoeker, via `py -3 -m pip install --target .streamlink-deps streamlink`. FFmpeg moet H.264 (libx264) en AAC ondersteunen.

## Privacy en beperkingen

- De speler gebruikt yt-dlp en FFmpeg om publiek toegankelijke videobronnen te openen. Hij opent geen LIVE-chat, verzendt geen chatberichten of gifts, en leest geen TikTok-cookies of accountgegevens.
- TikTok kan het bekijken van de openbare videobron alsnog registreren. Het is niet bevestigd dat de kijkerslijst of kijkersaantallen in alle gevallen ongewijzigd blijven.
- De openbare videospeler gebruikt geen TikTok-account. De directe accountmodus opent een afzonderlijke aanmeldbrowser. Een optioneel e-mailadres wordt alleen gebruikt om het officiële aanmeldformulier in te vullen; geef je wachtwoord en eventuele verificatiecode uitsluitend op TikTok zelf in. De modus Voorvertoning delen gebruikt je bestaande TikTok-tabblad.
- De openbare modus opent uitsluitend publiek toegankelijke bronnen. De accountmodus kan een toegelaten bron gebruiken nadat de gebruiker zich bij TikTok heeft aangemeld; ook dan kan TikTok een bron weigeren. Verificatie, leeftijds- en andere toegangscontroles blijven van toepassing.
- Tijdens het kijken gebruikt de helper FFmpeg om HLS-segmenten tijdelijk in de Windows-tempmap te bewaren. Bij stoppen wordt die buffer opgeruimd. De bedoeling is live kijken; de speler maakt geen permanente opnames.
- De frontend gebruikt HLS.js via een CDN in browsers zonder ingebouwde HLS-ondersteuning.

## Techniek

De frontend praat via JSON met een HTTP-server op de eigen computer. Deze haalt een publiek toegankelijke LIVE-videobron op en levert een korte HLS-buffer aan de browser.

Voer de lokale tests uit met:

```powershell
py -3 -m unittest -v test_server.py test_account.py
```

Naslag:
- [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
- [yt-dlp](https://github.com/yt-dlp/yt-dlp)
- [FFmpeg](https://ffmpeg.org/)
