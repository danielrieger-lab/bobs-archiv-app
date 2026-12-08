// Erzeugt die AltStore-Quelle (source.json) für den neuesten Build.
// Wird vom Workflow "Build iOS sideload IPA" aufgerufen, nachdem die .ipa gebaut ist.
//
// Aufruf:
//   node scripts/altstore-source.mjs <Info.plist als JSON> <Pfad zur .ipa> <Download-URL der .ipa> <Ausgabedatei>
//
// Version und Buildnummer kommen direkt aus der gebauten App, damit sie garantiert zur .ipa passen
// (AltStore bricht die Installation ab, wenn die Angaben in der Quelle nicht zur App passen).
// Ebenso die Berechtigungstexte (NS…UsageDescription): AltStore 2 vergleicht sie mit der Quelle.

import { readFileSync, statSync, writeFileSync } from 'node:fs';

const [infoJsonPath, ipaPath, downloadURL, outPath] = process.argv.slice(2);
if (!infoJsonPath || !ipaPath || !downloadURL || !outPath) {
  console.error('Aufruf: node scripts/altstore-source.mjs <Info.json> <App.ipa> <Download-URL> <source.json>');
  process.exit(1);
}

const REPO = 'danielrieger-lab/bobs-archiv-app';
const info = JSON.parse(readFileSync(infoJsonPath, 'utf8'));

const privacy = Object.fromEntries(
  Object.entries(info).filter(([key, value]) => /^NS.*UsageDescription$/.test(key) && typeof value === 'string'),
);

const source = {
  name: 'Bobs Archiv',
  identifier: 'com.danie.bobsarchiv.source',
  subtitle: 'Das ???-Fallometer',
  website: `https://github.com/${REPO}`,
  apps: [
    {
      name: 'Bobs Archiv',
      bundleIdentifier: info.CFBundleIdentifier,
      developerName: 'Dani',
      subtitle: 'Das ???-Fallometer',
      localizedDescription: 'Bewertungen, Kommentare und Statistiken zu den ???-Folgen.',
      iconURL: `https://raw.githubusercontent.com/${REPO}/main/assets/images/icon.png`,
      tintColor: '#00ADEC',
      versions: [
        {
          version: String(info.CFBundleShortVersionString),
          buildVersion: String(info.CFBundleVersion),
          date: new Date().toISOString(),
          localizedDescription: `Build ${info.CFBundleVersion}`,
          downloadURL,
          size: statSync(ipaPath).size,
          ...(info.MinimumOSVersion ? { minOSVersion: String(info.MinimumOSVersion) } : {}),
        },
      ],
      appPermissions: {
        // Unsignierter Build ohne eigene Entitlements; AltStore signiert mit den Standardrechten.
        entitlements: [],
        privacy,
      },
    },
  ],
  news: [],
};

writeFileSync(outPath, `${JSON.stringify(source, null, 2)}\n`);
console.log(`AltStore-Quelle geschrieben: ${outPath}`);
console.log(`  ${source.apps[0].bundleIdentifier} ${source.apps[0].versions[0].version} (${source.apps[0].versions[0].buildVersion})`);
console.log(`  Berechtigungstexte: ${Object.keys(privacy).join(', ') || 'keine'}`);
