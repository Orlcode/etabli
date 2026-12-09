# v0.16.3 : une esquisse (ou une révolution) ajoutée à une nouvelle pièce remplace le pavé
# de départ s'il n'a pas été modifié ; le dessin est en haut de Cotes, visible sans défiler.
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json
from playwright.async_api import async_playwright
O = os.environ.get("ETABLI_OUT", "/tmp/etabli-tests")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        # sans « etabli-folds-all » : comme sur le téléphone
        ctx = await b.new_context(viewport={"width": 412, "height": 915}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR")
        pg = await ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=60000); await pg.wait_for_timeout(250)
        types = lambda: pg.evaluate("window.__etabli.state.project.objects.map(o=>o.type)")
        async def fresh():
            if await pg.locator('#back-btn').is_visible(): await pg.click('#back-btn'); await pg.wait_for_timeout(600)
            await pg.click('#new-btn'); await wait(); await pg.click(".tab[data-tab='tools']")
        ok = {}; R = {}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        # 1) nouvelle pièce + esquisse : le pavé de départ disparaît
        await fresh(); await pg.click("[data-add='sketch']"); await wait()
        R['esquisse'] = await types()
        ok['pave_remplace'] = R['esquisse'] == ['sketch']
        top = await pg.evaluate("document.querySelector('#dims-form .sketch-canvas').getBoundingClientRect().top")
        R['dessin_top'] = top
        ok['dessin_visible'] = await pg.locator('#dims-form .sketch-canvas').is_visible() and top < 915 - 150
        ok['dessin_en_premier'] = await pg.evaluate("[...document.querySelectorAll('#dims-form > .section')][0].querySelector('h4').firstChild.textContent") == 'Dessin du contour'
        await pg.screenshot(path=f"{O}/v163_esquisse.png")
        # ↶ remet le pavé
        await pg.click('#undo-btn'); await wait()
        ok['annuler_remet_pave'] = await types() == ['box']
        # 2) révolution : pareil
        await fresh(); await pg.click("[data-add='revolve']"); await wait()
        ok['revolution_remplace'] = await types() == ['sketch']
        # 3) pavé modifié : il reste
        await fresh()
        await pg.evaluate("window.__etabli.change(p=>{p.objects[0].p.L=55})"); await wait()
        await pg.click(".tab[data-tab='tools']"); await pg.click("[data-add='sketch']"); await wait()
        ok['pave_modifie_garde'] = await types() == ['box', 'sketch']
        # 4) un trou ou un cylindre ne remplace pas le pavé
        await fresh(); await pg.click("[data-add='hole']"); await wait()
        ok['trou_garde_pave'] = await types() == ['box', 'cyl']
        await fresh(); await pg.click("[data-add='cyl']"); await wait()
        ok['cylindre_garde_pave'] = await types() == ['box', 'cyl']
        ok['pas_d_erreur'] = errs == []
        R['errs'] = errs
        print(json.dumps({"ok": ok, "R": R, "tous_ok": all(ok.values())}, ensure_ascii=False, indent=1))
        print("ERR", [k for k, v in ok.items() if not v])
        await b.close()
asyncio.run(main())
