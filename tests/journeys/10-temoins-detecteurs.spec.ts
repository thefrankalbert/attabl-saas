/**
 * Temoins des detecteurs du parcours 10 (fixtures/stabilite.ts et visual.ts):
 * une page fabriquee AVEC chaque defaut doit etre vue par chaque detecteur, et
 * la meme page SANS defaut ne doit rien declencher. Un detecteur qui ne peut
 * que dire "rien a signaler" ne verifie rien. Aucune base ni serveur requis.
 */
import { test, expect } from '@playwright/test';
import { mesurerCasse } from './fixtures/visual';
import {
  observerSauts,
  lireSautsChargement,
  doublesDefilements,
  ciblesPetites,
  sautsInteraction,
} from './fixtures/stabilite';

test.describe('10 - Temoins des detecteurs', () => {
  test('temoins: chaque detecteur voit le defaut fabrique, et rien sur une page saine', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      viewport: { width: 375, height: 812 },
      hasTouch: true,
      reducedMotion: 'reduce',
    });
    await ctx.addInitScript(observerSauts);
    try {
      const page = await ctx.newPage();
      const pageTest = (defauts: boolean): string => `<!doctype html><html><body style="margin:0">
        <p>Texte visible: seul un contenu peint compte comme saut.</p>
        <div style="width:${defauts ? 900 : 300}px;height:20px"></div>
        <div style="height:${defauts ? 2000 : 10}px"></div>
        <div style="height:300px;width:300px;overflow-y:auto"><div style="height:${defauts ? 900 : 100}px"></div></div>
        <button style="width:${defauts ? 20 : 44}px;height:${defauts ? 20 : 44}px">ok</button>
        <style>.zone{position:relative;height:36px;width:96px;border:1px solid #888}.zone::before{content:'';position:absolute;inset:${defauts ? -4 : -5}px 0}</style>
        <button class="zone">zone</button>
        <h2 style="font:40px/1.15 Georgia,serif;${defauts ? 'height:22px;overflow:hidden' : ''}">Titre serre</h2>
        <form><label><input type="radio" name="r" onchange="document.getElementById('x').style.height='${defauts ? 200 : 0}px'"> A</label>
        <div id="x"></div></form><footer>fin</footer>
        </body></html>`;
      // Saut au chargement: un bloc insere en haut apres l'affichage.
      const sautCharge = `<script>addEventListener('load',()=>setTimeout(()=>{const d=document.createElement('div');d.style.height='400px';document.body.prepend(d);},700))</script>`;

      await page.goto(`data:text/html,${encodeURIComponent(pageTest(true) + sautCharge)}`);
      await page.waitForTimeout(1800);
      const casse = await mesurerCasse(page);
      expect(casse.debordementX).toBeGreaterThan(0);
      expect(casse.libellesCoupes).toContainEqual(expect.stringMatching(/Titre serre/));
      expect(await doublesDefilements(page)).not.toEqual([]);
      // Bordure de 1px: 34 + 2 x 4 = 42 px, trop petit (le defaut de la pastille de categorie).
      expect(await ciblesPetites(page)).toContainEqual(expect.stringMatching(/^"zone" 96x36$/));
      expect((await lireSautsChargement(page)).cls).toBeGreaterThan(0.1);
      expect(await sautsInteraction(page)).not.toEqual([]);

      await page.goto(`data:text/html,${encodeURIComponent(pageTest(false))}`);
      await page.waitForTimeout(800);
      const saine = await mesurerCasse(page);
      expect(saine.debordementX).toBe(0);
      // Interligne serre (1,15): les jambages depassent la ligne sans couper.
      expect(saine.libellesCoupes).toEqual([]);
      expect(await doublesDefilements(page)).toEqual([]);
      expect(await ciblesPetites(page)).toEqual([]);
      expect(await sautsInteraction(page)).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
});
