# v0.9.1 : ouvrir un 3MF en ZIP64 (comme ceux de MakerWorld / Bambu Studio) depuis l'accueil
import os, subprocess, asyncio, json
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
async def main():
    f = "/tmp/etabli-cube64.3mf"
    subprocess.run(["node", os.path.join(HERE, "zip64.mjs"), f], check=True, capture_output=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        ok = {}
        for label, path in [("zip64", f), ("normal", f + ".normal")]:
            await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
            await pg.set_input_files("#file-input", path)
            await pg.wait_for_function("window.__etabli.state.project && window.__etabli.state.project.objects.length>0", timeout=30000)
            await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=60000); await pg.wait_for_timeout(500)
            n = await pg.evaluate("window.__etabli.state.result.length/9")
            toast = await pg.evaluate("document.querySelector('#toast')?.textContent||''")
            ok[f"{label}_ouvert"] = n > 0 and "ZIP64" not in toast
            ok[f"{label}_triangles"] = n == 12
        ok["pas_d_erreur"] = errs == []
        print(json.dumps({"ok": ok, "errs": errs, "tous_ok": all(ok.values())}, indent=1)); await b.close()
asyncio.run(main())
