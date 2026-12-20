# Livekamer – browserplayer

## Populaire LIVE-uitzendingen in België

De startpagina linkt naar de openbare Belgische Popular LIVE-ranglijst van de onafhankelijke aanbieder TokTokData. De ranglijst wordt volgens de bron elke 15 minuten bijgewerkt en gebruikt populariteitspunten, geen kijkersaantallen. De bron bepaalt de regionale ranglijst en welke LIVE-namen openbaar zijn. De aanbieder blokkeert insluiten op andere websites; daarom tonen we de openbare bronlink en geen verzonnen, afgeschermde of verouderde LIVE-kaarten. Geen API-sleutel, account of abonnement vereist voor deze publieke bron.

De GitHub Pages-pagina (`index.html`) speelt toegankelijke HTTPS-videolinks af in je browser: MP4/WebM, HLS (`.m3u8`) of MPEG-DASH (`.mpd`). Geen lokale installatie vereist. Bij een volledige TikTok LIVE-link probeert de pagina rechtstreeks bij TikTok een afspeelbare HLS- of DASH-bron op te vragen. De browser verstuurt alleen bestaande TikTok-cookies die volgens het normale cookie- en CORS-beleid zijn toegestaan. Een weigering, browserblokkade of niet-ondersteunde bron wordt als fout weergegeven. De pagina gebruikt geen proxy, geen omzeiling, en slaat geen sessiegegevens op. De niet-gedocumenteerde LIVE-informatieaanvraag is niet gegarandeerd beschikbaar; bij een fout blijven de links naar TikTok en Hondje Woef beschikbaar. Niet alle videobronnen staan externe browserweergave toe; aanmelding en leeftijdscontrole blijven van toepassing. Er worden geen TikTok-wachtwoorden, sessiecookies of tokens in de repository gezet. Een normale TikTok-login kan niet vanuit JavaScript op een ander domein worden overgenomen.

De eerdere lokale speler is optioneel behouden in `local.html`, met een lokale Python-helper zoals hieronder beschreven.

# Live Viewer

Een Nederlandstalige webspeler voor openbare TikTok LIVE-uitzendingen. Voer een LIVE-link of @gebruikersnaam in en bekijk de beschikbare videobron op je eigen computer.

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

## Optioneel op GitHub Pages publiceren

De frontend bestaat uit `index.html`, `styles.css`, `app.js`, `account.js` en `.nojekyll`. GitHub Pages kan alleen statische bestanden hosten. De Python-helper voor de openbare videobron blijft op de eigen computer draaien. Het opnemen van TikTok-inloggegevens in GitHub is niet nodig en zou een beveiligingsrisico zijn.

1. Maak een GitHub-repository bijvoorbeeld `live-viewer`.
2. Upload de vijf frontend-bestanden naar de hoofdmap van de repository. Je hoeft de Python-helper of Windows-starter niet te uploaden.
3. Ga naar **Settings → Pages**, kies **Deploy from a branch**, `main` en `/ (root)`, en sla op.
4. Start de lokale helper vanuit jouw uitgepakte map in PowerShell met het werkelijke GitHub Pages-domein, bijvoorbeeld:

   ```powershell
   py -3 server.py --site-origin https://jouwnaam.github.io
   ```

5. Open jouw GitHub Pages-link, bijvoorbeeld `https://jouwnaam.github.io/live-viewer/`. Als je browser vraagt om toestemming voor toegang tot de lokale netwerkspeler, geef die alleen voor je eigen site.

Gebruik bij voorkeur de lokale pagina als je de website echt voor jezelf wilt houden. Een gewone GitHub Pages-website is publiek toegankelijk, ook wanneer de bronrepository privé is. Andere bezoekers krijgen via de website geen toegang tot jouw lokale videospeler. De helper luistert uitsluitend op `127.0.0.1` en accepteert webverzoeken van de lokale pagina en expliciet toegestane site-origins.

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
