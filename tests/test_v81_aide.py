# v0.8.1 : petit « ? » d'aide à côté de chaque réglage ; v0.16 : appui long sur les boutons de la mallette
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json
from playwright.async_api import async_playwright
O = os.environ.get("ETABLI_OUT", "/tmp/etabli-tests")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width": 412, "height": 915}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=60000); await pg.wait_for_timeout(250)
        ok = {}; R = {}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.click('#new-btn'); await wait()
        await pg.click(".tab[data-tab='tools']")
        # v0.16 : plus de pastille « ? » sur les boutons de la mallette : l'aide vient par un APPUI LONG
        async def longpress(sel):
            loc = pg.locator(sel)
            await loc.dispatch_event('pointerdown', {"clientX": 10, "clientY": 10, "pointerId": 1, "isPrimary": True})
            await pg.wait_for_timeout(650)
            await loc.dispatch_event('pointerup', {"clientX": 10, "clientY": 10, "pointerId": 1, "isPrimary": True})
            await loc.dispatch_event('click')
        # 1) aucune pastille « ? » dans la mallette
        n_add = await pg.locator(".toolbox [data-add]").count()
        n_help = await pg.locator(".toolbox .help-btn").count()
        R['mallette'] = [n_add, n_help]
        ok['pas_de_pastille'] = n_add >= 12 and n_help == 0
        # 2) appui long : l'aide s'affiche et la forme n'est PAS ajoutée
        before = await pg.evaluate("window.__etabli.state.project.objects.length")
        await longpress(".toolbox [data-add='revolve']")
        txt = await pg.locator("#help-pop").inner_text()
        R['revolution'] = txt
        after = await pg.evaluate("window.__etabli.state.project.objects.length")
        ok['aide_n_ajoute_pas'] = before == after
        ok['revolution_expliquee'] = await pg.locator("#help-pop").is_visible() and "vase" in txt and "Révolution" in txt
        # 3) toucher ailleurs ferme
        await pg.locator("#panel-tools h3:visible").first.click()
        ok['toucher_ailleurs_ferme'] = not await pg.locator("#help-pop").is_visible()
        # 4) un appui court ajoute toujours la forme
        await pg.click("[data-add='cyl']"); await wait()
        ok['ajout_forme_ok'] = await pg.evaluate("window.__etabli.state.project.objects.length") == before + 1
        # 5) chaque aide de la mallette a un texte non vide (titre, explication, exemple)
        await pg.click(".tab[data-tab='tools']")
        for t in ['box', 'cyl', 'hole', 'cone', 'sphere', 'text', 'prism', 'screw', 'thread', 'sketch', 'revolve', 'tap']:
            await longpress(f".toolbox [data-add='{t}']")
            n = await pg.locator("#help-pop p").count()
            tt = await pg.locator("#help-pop").inner_text()
            ok[f'aide_{t}'] = n == 2 and len(tt) > 60
        ok['pas_d_ajout_par_appui_long'] = await pg.evaluate("window.__etabli.state.project.objects.length") == before + 1
        await pg.locator("#help-pop .help-close").click()
        # 6) onglet Cotes : un « ? » sur chaque cote et chaque réglage
        await pg.click(".tab[data-tab='dims']"); await pg.wait_for_timeout(300)
        rows = await pg.locator("#dims-form [data-hk]").count()
        helps = await pg.locator("#dims-form [data-hk] .help-btn").count()
        R['cotes'] = [rows, helps]
        ok['cotes_toutes_aidees'] = rows > 0 and rows == helps
        await pg.locator("#dims-form [data-hk] .help-btn").first.click()
        ok['aide_cote_visible'] = await pg.locator("#help-pop").is_visible()
        # taper dans une case marche encore, et modifier une cote ferme l'aide (re-rendu)
        inp = pg.locator("#dims-form [data-hk] .num input").first; await inp.fill("33"); await inp.press("Enter"); await wait()
        ok['cote_modifiable'] = await pg.evaluate("window.__etabli.state.project.objects.at(-1).p.D") == 33
        ok['aide_fermee_apres_rerendu'] = not await pg.locator("#help-pop").is_visible()
        # titres de blocs
        for t in ['Dimensions', 'Position', 'Rotation', 'Répétition', 'Symétrie (miroir)']:
            ok[f'bloc_{t}'] = await pg.locator("#dims-form h4", has_text=t).locator(".help-btn").count() == 1
        # 7) réglages (champs) de formes à champs : prisme, filetage, esquisse (révolution)
        for typ in ['prism', 'thread', 'sketch', 'text', 'screw']:
            await pg.evaluate("window.__etabli.change(p=>{p.objects=[]})"); await wait()
            await pg.click(".tab[data-tab='tools']"); await pg.click(f"[data-add='{typ}']"); await wait()
            await pg.click(".tab[data-tab='dims']"); await pg.wait_for_timeout(300)
            rows = await pg.locator("#dims-form [data-hk]").count()
            helps = await pg.locator("#dims-form [data-hk] .help-btn").count()
            R[f'cotes_{typ}'] = [rows, helps]
            ok[f'reglages_{typ}'] = rows > 0 and rows == helps
        # 8) capture de la mallette
        await pg.click(".tab[data-tab='tools']")
        await pg.screenshot(path=f"{O}/aide_mallette.png")
        ok['pas_d_erreur'] = errs == []
        R['errs'] = errs
        print(json.dumps({"ok": ok, "R": R, "tous_ok": all(ok.values())}, ensure_ascii=False, indent=1))
        await b.close()
asyncio.run(main())
