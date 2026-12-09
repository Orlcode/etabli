# v0.9.1 : les exports (STL, 3MF) réparent l'étanchéité à l'export seulement, l'indicateur disparaît ensuite
import os, asyncio, json, struct
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width": 412, "height": 915}, accept_downloads=True)
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        ok = {}
        await pg.click("[data-template='charniere']"); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden"); await pg.wait_for_timeout(1500)
        # l'aperçu n'est pas réparé (rapide) : il a des arêtes ouvertes, l'export non
        for kind in ['stl', '3mf']:
            async with pg.expect_download(timeout=60000) as d:
                await pg.evaluate(f"window.__etabli.exportAs('{kind}')")
            dl = await d.value
            path = f"/tmp/etabli-export.{kind}"; await dl.save_as(path)
            ok[f'{kind}_telecharge'] = os.path.getsize(path) > 1000
            ok[f'{kind}_indicateur_ferme'] = not await pg.locator('#busy').is_visible()
            if kind == 'stl':
                data = open(path, 'rb').read(); n = struct.unpack('<I', data[80:84])[0]
                tris = [struct.unpack('<9f', data[84 + i * 50 + 12: 84 + i * 50 + 48]) for i in range(n)]
                from collections import Counter
                q = lambda x: round(x * 1e4)
                E = Counter()
                for t in tris:
                    v = [(q(t[0]), q(t[1]), q(t[2])), (q(t[3]), q(t[4]), q(t[5])), (q(t[6]), q(t[7]), q(t[8]))]
                    for k in range(3):
                        a, c = v[k], v[(k + 1) % 3]
                        E[(a, c) if a < c else (c, a)] += 1
                ok['stl_0_arete_ouverte'] = all(x == 2 for x in E.values())
        ok['pas_d_erreur'] = errs == []
        print(json.dumps({"ok": ok, "errs": errs, "tous_ok": all(ok.values())}, indent=1)); await b.close()
asyncio.run(main())
