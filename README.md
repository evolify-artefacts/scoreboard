# Scoreboard

Le carnet de scores de vos soirées jeux : 44 jeux prêts à l'emploi, joueurs, équipes, historique, statistiques et records.

## L'utiliser

- **Par lien** : https://evolify-artefacts.github.io/scoreboard/
- **Dans une page (widget)** :

```html
<iframe src="https://evolify-artefacts.github.io/scoreboard/" title="Scoreboard" style="width:100%;height:760px;border:0;border-radius:24px" allow="clipboard-write; web-share; screen-wake-lock"></iframe>
```

- **Ta propre version** : bouton **Use this template** en haut du dépôt, puis **Settings > Pages > Deploy from a branch > main > Save**. Ton appli est en ligne une minute plus tard. Rien à installer, rien à compiler.

## Où sont les données

Les parties sont enregistrées dans le navigateur de chaque appareil. Personne d'autre ne les voit, mais elles ne se synchronisent pas entre deux téléphones. L'export et l'import de l'appli servent de sauvegarde.

## Fichiers

- `index.html`, `css/`, `js/` : l'appli (`js/store.js` gère l'enregistrement)
- `vendor/` : React et htm
- `fonts/` : polices
