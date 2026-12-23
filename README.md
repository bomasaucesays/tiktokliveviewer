# Livekamer

[Open Livekamer](https://bomasaucesays.github.io/tiktokliveviewer/)

## Een openbare uitzending bekijken

1. Vul een gebruikersnaam, @naam of volledige TikTok-profiel- of LIVE-link in en kies **Bekijk LIVE**. Je kunt ook een kanaal uit **Nu live** kiezen.
2. De ingebouwde speler begint gedempt. Zet het geluid aan in de video. Heeft de bron meerdere kwaliteiten, kies dan de gewenste versie onder de speler.
3. Klik op de ster om een naam te bewaren in **Favorieten**. Met **Stop** annuleer je de aanvraag of sluit je de uitzending.

Een directe HTTPS-videolink start de speler zonder een profiel op te zoeken. FLV, HLS, DASH, MP4 en WebM worden ondersteund als de browser, de codec en de videoserver dit toestaan. De server moet aanvragen van deze website accepteren. Met **Speler testen** speel je een stil FLV-testbeeld van 12 seconden af vanaf GitHub Pages. Dit controleert de FLV-speler los van TikTok.

## Status en privacy

De speler meldt LIVE zodra het beeld speelt. Offline of afgelopen betekent dat de bron dat uitdrukkelijk aangeeft. Een ontbrekend resultaat, een opzoeklimiet of een netwerkfout zegt niets over de beschikbaarheid van een maker. Bij beperkte toegang of een toegangsweigering stopt de speler. Een browser met geschikte Media Source Extensions gebruikt waar beschikbaar FLV. Bij een technische afspeelfout kan de speler één keer wisselen tussen de aangeboden FLV- en HLS-versie van dezelfde kwaliteit.

De openbare kanalenlijst en de profielopzoeking gebruiken [Tik.Tools](https://tik.tools/docs). De dienst ontvangt de openbare profielnaam zonder extra parameters van de geplakte link en kan het aantal aanvragen beperken. De lijst van maximaal tien kanalen wordt hoogstens eens per vijf minuten geladen. Een getoonde teller is een momentopname. Videolinks blijven maximaal twee minuten in het geheugen van dit tabblad. Een afspeelfout of het einde van een video verwijdert de bijbehorende link.

Livekamer bewaart alleen zelf gekozen favorieten en optionele instellingen voor meldingen op dit apparaat. De site koppelt geen TikTok-account aan de speler. Externe diensten kunnen verbindingen registreren. Volledige anonimiteit is niet gegarandeerd. Eerdere bladwijzers met een spelernaam vullen alleen het profiel in. Ook `#@demo` start geen opzoeking tot je op **Bekijk LIVE** klikt.

## Schermmeldingen

Met een adres dat eindigt op `#meldingen/naam1,naam2` kun je twee profielen instellen. Kies **Schermmeldingen aan**. De twee namen blijven op dit apparaat bewaard en zijn geen onderdeel van de openbare broncode. Livekamer gebruikt de openbare status van Tik.Tools. Er wordt geen uitzending gestart. Een sessienummer zonder positieve LIVE-status geeft geen melding.

Houd de pagina open. Livekamer controleert beide namen na elkaar om de vijf minuten. Een nieuwe uitzending geeft een melding op de pagina en, als de browser dat toestaat, op het bureaublad. Via **Meldingsinstellingen** kun je een testmelding tonen of de controle pauzeren. **Meldingen uit** verwijdert de twee namen en stopt de controle in deze browser. De optionele uitbreiding heeft voorrang als die actief is.

De bron kan een uitzending missen of met vertraging melden. Een fout, een opzoeklimiet en een gedempt of slapend tabblad kunnen de controle vertragen. Een ontbrekende bevestiging is geen bewijs dat een maker offline is.

## GitHub Pages

Publiceer de hoofdmap met `index.html`, `browser.css`, `browser.js`, `live-alerts.js`, `live-monitor.js`, `public-live.js`, `playback.js`, `testbeeld.flv` en `.nojekyll`. De browser gebruikt mpegts.js, hls.js en dash.js via jsDelivr. Voer de gesimuleerde tests uit met Node.js 22 of hoger.

```sh
node --test test_browser.js test_playback.js test_monitor.js
```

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
