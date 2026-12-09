import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
# Agent : répétition (grille / cercle) + Placer ici + dupliquer + annuler/rétablir + formules : rien ne plante
import asyncio, json, sys
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width":412,"height":915}, device_scale_factor=2.6, is_mobile=True, has_touch=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
        pg.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
        async def wait():
            await pg.wait_for_timeout(250); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=60000); await pg.wait_for_timeout(150)
        E="window.__etabli"; R={}; ok={}
        vol = lambda: pg.evaluate(f"(()=>{{const t={E}.state.result;let v=0;for(let i=0;i<t.length;i+=9)v+=t[i]*(t[i+4]*t[i+8]-t[i+5]*t[i+7])-t[i+1]*(t[i+3]*t[i+8]-t[i+5]*t[i+6])+t[i+2]*(t[i+3]*t[i+7]-t[i+4]*t[i+6]);return +(Math.abs(v)/6).toFixed(1)}})()")
        sel = lambda: pg.evaluate(f"(()=>{{const s={E}.state;const o=s.project.objects.find(o=>o.id===s.selected);return o&&JSON.parse(JSON.stringify(o))}})()")
        async def setrow(label, val):
            inp = pg.locator('#dims-form .row-line', has_text=label).first.locator('input'); await inp.fill(str(val)); await inp.press('Enter'); await wait()
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.click('#new-btn'); await wait()
        await setrow('Longueur (X)', 60); await setrow('Largeur (Y)', 60)
        v_plein = await vol()
        await pg.click(".tab[data-tab='tools']"); await pg.click("[data-add='hole']"); await wait()
        await pg.locator('#dims-form select').last.select_option('circle'); await wait()
        await setrow('Nombre de copies', 6); await setrow('Rayon du cercle', 20); await setrow('X (centre)', 20)
        v6 = await vol(); R['v'] = [v_plein, v6]; ok['cercle_6_trous'] = v6 < v_plein - 5*3.14*2.5**2*10
        # cote nommée qui pilote le diamètre des trous répétés
        await pg.click(".tab[data-tab='tools']"); await pg.locator('#vars-box button', has_text='Ajouter').click(); await wait()
        await pg.evaluate(f"{E}.select({E}.state.project.objects[1].id, true)"); await pg.wait_for_timeout(200)
        await setrow('Diamètre', '=cote1/2'); ok['formule_rep'] = (await sel())['p']['D'] == 5
        # placer ici (la forme d'origine va au point touché, les copies suivent)
        await pg.evaluate(f"{E}.viewer.frame()"); await pg.wait_for_timeout(200)
        bx = await pg.locator('#view').bounding_box(); cx, cy = bx['x']+bx['width']/2, bx['y']+bx['height']/2
        oid = await pg.evaluate(f"{E}.state.selected")
        await pg.evaluate(f"{E}.startPlacing('{oid}')"); await pg.evaluate(f"{E}.placeAt({cx},{cy})"); await wait()
        R['place'] = (await sel())['pos']
        # dupliquer, annuler, rétablir
        await pg.locator('#dims-form button', has_text='Dupliquer').click(); await wait()
        n1 = await pg.evaluate(f"{E}.state.project.objects.length")
        await pg.click('#undo-btn'); await wait(); n2 = await pg.evaluate(f"{E}.state.project.objects.length")
        await pg.click('#redo-btn'); await wait(); n3 = await pg.evaluate(f"{E}.state.project.objects.length")
        ok['dupliquer_annuler_retablir'] = [n1, n2, n3] == [3, 2, 3]
        # grille 200 copies maxi
        await pg.evaluate(f"{E}.select({E}.state.project.objects[1].id, true)"); await pg.wait_for_timeout(200)
        await setrow('Nombre de copies', 500); R['n500'] = (await sel())['rep']
        ok['max_copies'] = await pg.evaluate(f"{E}.state.result.length > 0")
        # tout annuler jusqu'au début : l'appli ne plante pas
        while await pg.evaluate("!document.querySelector('#undo-btn').disabled"):
            await pg.click('#undo-btn'); await pg.wait_for_timeout(60)
        await wait(); ok['tout_annuler'] = await pg.evaluate(f"{E}.state.project.objects.length") == 1
        print(json.dumps(R, ensure_ascii=False)); print(json.dumps(ok, ensure_ascii=False, indent=0)); print("ERR", errs)
        await b.close(); sys.exit(0 if all(ok.values()) and not errs else 1)
asyncio.run(main())
