# v0.8 point 5 : bibliothèque de pièces (charnière, clip, boîtier, support) dans l'appli
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json
from playwright.async_api import async_playwright
O=os.environ.get("ETABLI_OUT", "/tmp/etabli-tests")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width":412,"height":915}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
        async def wait():
            await pg.wait_for_timeout(400); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden && document.querySelector('#busy').hidden", timeout=120000); await pg.wait_for_timeout(300)
        ok={}; R={}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        sizes={}
        for kind in ['charniere','clip','boitier','supporttel']:
            await pg.click(f"[data-template='{kind}']"); await wait()
            sz=await pg.evaluate("window.__etabli.state.resultBox && window.__etabli.state.resultBox.size.map(v=>+v.toFixed(1))")
            nparts=await pg.evaluate("window.__etabli.state.parts.length")
            sizes[kind]=[sz,nparts]
            ok[f'{kind}_affiche']= bool(sz) and not await pg.locator('#overlay-warn').is_visible()
            await pg.screenshot(path=f"{O}/v8_modele_{kind}.png")
            if kind=='charniere':
                # changer le nombre d'anneaux (onglet Modèle)
                inp=pg.locator('#model-form .row-line', has_text="Nombre d'anneaux").locator('input'); await inp.fill('7'); await inp.press('Enter'); await wait()
                n=await pg.evaluate("window.__etabli.state.project.objects.filter(o=>o.name.startsWith('Anneau')).length"); ok['charniere_7_anneaux']= n==7
            await pg.click('#back-btn'); await pg.wait_for_timeout(600)
        R['tailles']=sizes
        ok['deux_couleurs_charniere']= sizes['charniere'][1]==2
        R['ok']=ok; R['tous_ok']=all(ok.values()); print(json.dumps(R, ensure_ascii=False, indent=1)); print("ERREURS:", errs)
        await b.close()
asyncio.run(main())
