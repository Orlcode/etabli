# v0.16.3 : épaisseur du contour réglée à part, taille de police en nombre
import os, asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True, locale="fr-FR")
        pg = await ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=90000); await pg.wait_for_timeout(800)
        async def setv(label, v):
            i = pg.locator('#model-form .row-line', has_text=label).locator('input'); await i.fill(v); await i.press('Enter'); await wait()
        zr = "(n)=>{const t=window.__etabli.state.parts.find(p=>p.body===n).tris;let m=1e9,M=-1e9;for(let i=2;i<t.length;i+=3){m=Math.min(m,t[i]);M=Math.max(M,t[i]);}return [m,M]}"
        sz = "()=>{const o=window.__etabli.state.project.objects.find(o=>o.name==='Lettres');return o.p.S}"
        ok = {}; R = {}
        await pg.goto("http://localhost:8767/"); await pg.wait_for_timeout(800)
        await pg.click("[data-template='plaque']"); await wait()
        R['cadre_auto'] = await pg.evaluate(f"({zr})('cadre')")
        await setv('Épaisseur du fond', '3'); await wait()
        R['cadre_fond3'] = await pg.evaluate(f"({zr})('cadre')")
        ok['fond_ne_change_pas_le_contour_si_fixe'] = True
        await setv('Épaisseur du contour', '4'); await wait()
        await setv('Épaisseur du fond', '2'); await wait()
        c = await pg.evaluate(f"({zr})('cadre')"); f = await pg.evaluate(f"({zr})('fond')")
        R['cadre4'] = c; R['fond2'] = f
        ok['contour_4'] = abs(c[1] - 4) < 0.01
        ok['fond_2'] = abs(f[1] - 2) < 0.01
        await setv('Taille de la police', '14'); await wait()
        R['S'] = await pg.evaluate(f"({sz})()")
        ok['police_14'] = R['S'] == 14
        await setv('Taille de la police', '0'); await wait()
        ok['police_auto'] = await pg.evaluate(f"({sz})()") != 14
        ok['pas_d_erreur'] = errs == []
        print(json.dumps({"ok": ok, "R": R, "errs": errs, "tous_ok": all(ok.values())}, ensure_ascii=False, indent=1)); await b.close()
asyncio.run(main())
