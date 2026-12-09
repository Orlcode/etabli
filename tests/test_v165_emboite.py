import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        pg = await (await b.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True, locale="fr-FR")).new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=90000); await pg.wait_for_timeout(800)
        async def setv(label, v):
            i = pg.locator('#model-form .row-line', has_text=label).locator('input'); await i.fill(v); await i.press('Enter'); await wait()
        bb = "(n)=>{const t=window.__etabli.state.parts.find(p=>p.body===n).tris;const r=[1e9,-1e9,1e9,-1e9,1e9,-1e9];for(let i=0;i<t.length;i+=3){for(let k=0;k<3;k++){r[2*k]=Math.min(r[2*k],t[i+k]);r[2*k+1]=Math.max(r[2*k+1],t[i+k]);}}return r}"
        ok = {}; R = {}
        await pg.goto("http://localhost:8767/"); await pg.wait_for_timeout(800)
        await pg.click("[data-template='plaque']"); await wait()
        await pg.locator('#model-form select:has(option[value="incruste"])').first.select_option('incruste'); await wait()
        await setv('Épaisseur du contour', '4'); await setv('Épaisseur du fond', '1.5'); await setv('Profondeur du creux', '1')
        await pg.locator('#model-form label', has_text='emboîtées').locator('input').check(); await wait()
        L = await pg.evaluate(f"({bb})('lettres')"); F = await pg.evaluate(f"({bb})('fond')"); C = await pg.evaluate(f"({bb})('cadre')")
        R = {'lettres': L, 'fond': F, 'cadre': C}
        ok['contour_4'] = abs(C[5] - 4) < .01
        ok['lettres_dans_le_creux'] = abs(L[4] - 0.5) < .01 and L[5] < 1.5 and L[0] > F[0] + 2 and L[1] < F[1] - 2 and L[2] > F[2] and L[3] < F[3]
        n = await pg.evaluate("window.__etabli.state.parts.length"); ok['3_pieces'] = n == 3
        ok['pas_d_erreur'] = errs == []
        print(json.dumps({"ok": ok, "R": R, "errs": errs, "tous_ok": all(ok.values())}, indent=1)); await b.close()
asyncio.run(main())
