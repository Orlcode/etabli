# v0.8 point 6 : tolérance d'impression globale (jeu par défaut + boutons usuels)
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width":412,"height":915}, is_mobile=True, has_touch=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=60000); await pg.wait_for_timeout(200)
        jeu = lambda: pg.evaluate("window.__etabli.state.project.jeu")
        ok={}; R={}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.click('#new-btn'); await wait(); ok['defaut_0_2']= await jeu()==0.2
        await pg.click('#back-btn'); await pg.wait_for_timeout(600)
        await pg.click('.settings summary'); i=pg.locator('#jeu-default'); await i.fill('0,35'); await i.press('Enter')
        await pg.click('#new-btn'); await wait(); ok['nouveau_projet_0_35']= await jeu()==0.35
        await pg.click(".tab[data-tab='tools']")
        await pg.locator('#jeu-presets button', has_text='Serré').click(); await wait(); ok['preset_serre']= await jeu()==0.1
        await pg.locator('#jeu-presets button', has_text='Très large').click(); await wait(); ok['preset_tres_large']= await jeu()==0.4
        await pg.locator('#jeu-presets button', has_text='Jeu par défaut').click(); await pg.wait_for_timeout(300)
        await pg.reload(); await pg.wait_for_timeout(1000)
        await pg.click('#new-btn'); await wait(); ok['defaut_enregistre_apres_rechargement']= await jeu()==0.4
        R['ok']=ok; R['tous_ok']=all(ok.values()); print(json.dumps(R, ensure_ascii=False, indent=1)); print("ERREURS:", errs)
        await b.close()
asyncio.run(main())
