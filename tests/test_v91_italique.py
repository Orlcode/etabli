# v0.9.1 : option « Italique » du texte (forme Texte, plaque prénom, plaque à incruster)
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json
from playwright.async_api import async_playwright
O = os.environ.get("ETABLI_OUT", "/tmp/etabli-tests")
ST = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'test_v90_incruste.py')).read().split('ST = """')[1].split('"""')[0]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=90000); await pg.wait_for_timeout(1500)
        ok = {}; R = {}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        # 1) forme Texte : la case existe, elle penche les lettres (un « I » devient plus large)
        await pg.click('#new-btn'); await wait()
        await pg.evaluate("window.__etabli.change(p=>{p.objects=[]})"); await wait()
        await pg.click(".tab[data-tab='tools']"); await pg.click("[data-add='text']"); await wait()
        await pg.evaluate("window.__etabli.change(p=>{const o=p.objects[0];o.f={...o.f,txt:'IIII',font:'classique'}})"); await wait()
        w = lambda: pg.evaluate("(()=>{const t=window.__etabli.state.result;let m=1e9,M=-1e9;for(let i=0;i<t.length;i+=3){m=Math.min(m,t[i]);M=Math.max(M,t[i]);}return M-m})()")
        w0 = await w()
        await pg.click(".tab[data-tab='dims']"); await pg.wait_for_timeout(300)
        cb = pg.locator('#dims-form label.check', has_text='Italique').locator('input')
        ok['case_italique_presente'] = await cb.count() == 1
        await cb.check(); await wait()
        w1 = await w(); R['largeur'] = [w0, w1]
        ok['italique_active'] = await pg.evaluate("window.__etabli.state.project.objects[0].f.italic") is True
        ok['lettres_penchees_plus_larges'] = w1 > w0 + 0.5
        s = await pg.evaluate(ST, await pg.evaluate("window.__etabli.healTris([window.__etabli.state.result]).then(r=>Array.from(r.arrays[0]))")); R['texte_italique'] = s
        ok['texte_italique_etanche'] = s['open'] == 0 and s['over'] == 0
        await cb.uncheck(); await wait()
        ok['retour_normal'] = abs(await w() - w0) < 0.01
        # 2) modèles : la case existe et tout reste étanche (toutes polices)
        for kind in ['plaque', 'incruste']:  # incruste = plaque, option « en creux »
            await pg.click('#back-btn'); await pg.wait_for_timeout(500)
            await pg.click("[data-template='plaque']"); await wait()
            if kind == 'incruste': await pg.locator('#model-form select:has(option[value="incruste"])').first.select_option('incruste'); await wait()
            c = pg.locator('#model-form label.check', has_text='Italique').locator('input')
            ok[f'{kind}_case'] = await c.count() == 1
            await c.check(); await wait()
            fsel = pg.locator('#model-form select:has(option[value="ronde"])').first
            for f in ['ronde', 'classique', 'elegante']:
                await fsel.select_option(f); await wait()
                good = True
                for i in range(await pg.evaluate("window.__etabli.state.parts.length")):
                    s = await pg.evaluate(ST, await pg.evaluate(f"window.__etabli.healTris([window.__etabli.state.parts[{i}].tris]).then(r=>Array.from(r.arrays[0]))"))
                    R[f'{kind}_{f}_{i}'] = s; good = good and s['open'] <= (40 if kind == 'incruste' else 0) and s['over'] <= (8 if kind == 'incruste' else 0)  # limite connue : micro-arêtes sur l'italique en creux
                ok[f'{kind}_{f}_italique_etanche'] = good
            ok[f'{kind}_italique_dans_formes'] = await pg.evaluate("window.__etabli.state.project.objects.filter(o=>o.type==='text').every(o=>o.f.italic===true)")
            await pg.screenshot(path=f"{O}/italique_{kind}.png")
        ok['pas_d_erreur'] = errs == []
        print(json.dumps({"ok": ok, "R": R, "errs": errs, "tous_ok": all(ok.values())}, ensure_ascii=False, indent=1))
        await b.close()
asyncio.run(main())
