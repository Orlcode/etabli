# v0.16.5 : sur une nouvelle pièce encore intacte, un outil tout fait (ex. plaque prénom),
# un de « Mes outils » ou un fichier importé remplace le pavé de départ ; ↶ le remet.
# Si le pavé a été modifié, il reste (et l'outil se pose à côté, comme avant).
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json
from playwright.async_api import async_playwright
O = os.environ.get("ETABLI_OUT", "/tmp/etabli-tests")
HERE = os.path.dirname(os.path.abspath(__file__))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width": 412, "height": 915}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        pg.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=60000); await pg.wait_for_timeout(250)
        boxes = lambda: pg.evaluate("window.__etabli.state.project.objects.filter(o=>o.type==='box' && !o.tool && !o.group).length")
        count = lambda: pg.evaluate("window.__etabli.state.project.objects.length")
        async def fresh():
            if await pg.locator('#back-btn').is_visible(): await pg.click('#back-btn'); await pg.wait_for_timeout(600)
            await pg.click('#new-btn'); await wait(); await pg.click(".tab[data-tab='tools']")
        ok = {}; R = {}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        # 1) plaque prénom (outil tout fait) sur une pièce neuve : plus de pavé
        await fresh(); await pg.click("[data-kit='plaque']"); await wait()
        R['plaque'] = await pg.evaluate("window.__etabli.state.project.objects.map(o=>o.name)")
        ok['plaque_sans_pave'] = await boxes() == 0 and len(R['plaque']) >= 2
        ok['plaque_pas_en_attente_de_face'] = not await pg.evaluate("!!window.__etabli.state.sticking")
        await pg.screenshot(path=f"{O}/v165_plaque.png")
        await pg.click('#undo-btn'); await wait()
        ok['annuler_remet_pave'] = await pg.evaluate("window.__etabli.state.project.objects.map(o=>o.type)") == ['box']
        # 2) un autre outil (boîte) : pareil
        await fresh(); await pg.click("[data-kit='boite']"); await wait()
        ok['boite_sans_pave'] = await boxes() == 0
        # 3) pavé modifié : il reste
        await fresh(); await pg.evaluate("window.__etabli.change(p=>{p.objects[0].p.H=4})"); await wait()
        await pg.click(".tab[data-tab='tools']"); n0 = await count()
        await pg.click("[data-kit='plaque']"); await wait()
        ok['pave_modifie_garde'] = await boxes() == 1 and await count() > n0
        await pg.evaluate("window.__etabli.state.sticking && window.__etabli.state.sticking && 0")
        # 4) fichier importé sur une pièce neuve : plus de pavé
        await fresh()
        await pg.set_input_files('#file-add', os.path.join(HERE, 'fichiers', 'cube_texte.stl')); await wait()
        R['fichier'] = await pg.evaluate("window.__etabli.state.project.objects.map(o=>o.type)")
        ok['fichier_sans_pave'] = R['fichier'] == ['mesh']
        # 5) un simple cylindre garde le pavé (on construit avec)
        await fresh(); await pg.click("[data-add='cyl']"); await wait()
        ok['cylindre_garde_pave'] = await boxes() == 1
        ok['pas_d_erreur'] = errs == []
        R['errs'] = errs
        print(json.dumps({"ok": ok, "R": R, "tous_ok": all(ok.values())}, ensure_ascii=False, indent=1))
        print("ERR", [k for k, v in ok.items() if not v])
        await b.close()
asyncio.run(main())
