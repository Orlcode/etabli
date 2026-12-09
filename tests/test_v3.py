import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json, zipfile
from playwright.async_api import async_playwright
O=os.environ.get("ETABLI_OUT", "/tmp/etabli-tests")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width":412,"height":915}, device_scale_factor=2.6, is_mobile=True, has_touch=True, accept_downloads=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
        pg.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=60000); await pg.wait_for_timeout(200)
        st = lambda: pg.evaluate("(()=>{const s=window.__etabli.state;const b=s.resultBox;return {size:b?b.size.map(v=>+v.toFixed(2)):null, parts:s.parts.map(p=>p.part), objs:s.project.objects.map(o=>o.name)}})()")
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.screenshot(path=f"{O}/1_accueil.png")
        R={}
        await pg.click("[data-template='plaque']"); await wait()
        R['plaque']=await st()
        await pg.screenshot(path=f"{O}/2_plaque.png")
        # changer le texte et la forme
        ta=pg.locator('#model-form textarea'); await ta.fill('Papy Jean'); await ta.evaluate("e=>e.blur()"); await wait()
        await pg.locator('#model-form select:has(option[value="rect"])').first.select_option('rect'); await wait()
        R['plaque_modif']=await st()
        inp=pg.locator('#model-form .row-line', has_text='Trous de fixation').locator('input'); await inp.fill('4'); await inp.press('Enter'); await wait()
        R['plaque_trous']=await st()
        await pg.screenshot(path=f"{O}/3_plaque_rect_trous.png")
        await pg.click('#undo-btn'); await wait(); await pg.click('#undo-btn'); await wait()
        R['undo2']=await st()
        await pg.click(".tab[data-tab='export']"); await pg.fill('#export-name','Plaque test')
        for kind in ['stl','3mf']:
            async with pg.expect_download() as d: await pg.click(f'#export-{kind}')
            dl=await d.value; await dl.save_as(f"{O}/{dl.suggested_filename}")
        await pg.click('#back-btn'); await pg.wait_for_timeout(700)
        await pg.click("[data-template='support']"); await wait()
        R['support']=await st()
        await pg.evaluate("window.__etabli.viewer.frame()"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=f"{O}/4_support.png")
        # texte libre dans une nouvelle pièce : gravure
        await pg.click('#back-btn'); await pg.wait_for_timeout(600)
        await pg.click('#new-btn'); await wait()
        await pg.click(".tab[data-tab='tools']"); await pg.click("[data-add='text']"); await wait()
        R['texte']=await st()
        await pg.click("#dims-form .seg .sub"); await wait()
        R['texte_creuse']=await st()
        await pg.screenshot(path=f"{O}/5_texte_cotes.png")
        # réimport du 3MF multicolore
        await pg.click('#back-btn'); await pg.wait_for_timeout(600)
        await pg.set_input_files('#file-input', f"{O}/Plaque test.3mf"); await wait()
        R['reimport_3mf']=await st()
        await pg.set_input_files('#file-input', f"{O}/Plaque test.stl") if False else None
        print(json.dumps(R, ensure_ascii=False, indent=1)); print('ERR', errs)
        await b.close()
    z=zipfile.ZipFile(f"{O}/Plaque test.3mf"); m=z.read('3D/3dmodel.model').decode()
    import re; print('3MF objets:', re.findall(r'<object id="(\d+)" type="model" name="([^"]+)"', m), 'composants:', m.count('<component '), 'couleurs:', re.findall(r'displaycolor="([^"]+)"', m))
asyncio.run(main())
