import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json
from playwright.async_api import async_playwright
T=os.path.join(os.path.dirname(os.path.abspath(__file__)), "fichiers"); O=os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"); URL=os.environ.get("ETABLI_URL", "http://localhost:8767/")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width":412,"height":915}, device_scale_factor=2.6, is_mobile=True, has_touch=True, accept_downloads=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page()
        errs=[]; pg.on("console", lambda m: errs.append(f"{m.type}: {m.text}") if m.type=="error" else None)
        pg.on("pageerror", lambda e: errs.append(f"PAGEERROR {e}"))
        pg.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
        R={}
        st = lambda: pg.evaluate("(() => { const s = window.__etabli.state; const b = s.resultBox; return { size: b ? b.size.map(v=>+v.toFixed(2)) : null, min: b ? b.min.map(v=>+v.toFixed(2)) : null, n: s.project.objects.length, sel: s.project.objects.findIndex(o=>o.id===s.selected), tris: s.result.length/9 }; })()")
        async def wait(): 
            await pg.wait_for_timeout(250); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden"); await pg.wait_for_timeout(150)
        async def setrow(label, val):
            inp = pg.locator('#dims-form .row-line', has_text=label).first.locator('input')
            await inp.fill(str(val)); await inp.press('Enter'); await wait()
        await pg.goto(URL); await pg.wait_for_timeout(800)
        await pg.screenshot(path=f"{O}/1_accueil.png")
        await pg.click('#new-btn'); await wait()
        R['1_pave']=await st()
        await pg.screenshot(path=f"{O}/2_pave_cotes.png")
        await pg.click(".tab[data-tab='tools']"); await pg.click("[data-add='hole']"); await wait()
        R['2_trou']=await st()
        R['2_vol']=await pg.text_content('#infos')
        await setrow('X (centre)', 10); await setrow('Diamètre', 8)
        R['3_trou_x10_d8']=await pg.evaluate("window.__etabli.state.project.objects[1]")
        await pg.screenshot(path=f"{O}/3_trou.png")
        await pg.click(".tab[data-tab='tools']"); await pg.click("[data-add='cyl']"); await wait()
        await setrow('Diamètre', 12); await setrow('Hauteur', 8); await setrow('X (centre)', -10); await setrow('Z (centre)', 10)
        R['4_avec_bossage']=await st()
        await pg.click('#undo-btn'); await wait(); R['5_undo']=await st()
        await pg.click('#redo-btn'); await wait(); R['6_redo']=await st()
        # tube creusé dans le bossage + cône
        await pg.click(".tab[data-tab='tools']"); await pg.click("[data-add='cone']"); await wait()
        await setrow('Ø du bas', 10); await setrow('Hauteur', 6); await setrow('X (centre)', 10); await setrow('Z (centre)', 10)
        await pg.click(".tab[data-tab='tools']"); await pg.click("[data-add='sphere']"); await wait()
        await setrow('Diamètre', 6); await setrow('Y (centre)', -10); await setrow('Z (centre)', 7)
        await pg.click("#dims-form .seg .sub"); await wait()
        await pg.click(".tab[data-tab='tools']"); await pg.click("[data-add='box']"); await wait()
        await setrow('Longueur', 30); await setrow('Largeur', 6); await setrow('Hauteur', 3); await setrow('Arrondi', 2); await setrow('Autour de Z', 90); await setrow('Z (centre)', 10)
        R['7_complet']=await st()
        await pg.click('#frame-btn'); await pg.wait_for_timeout(300)
        await pg.screenshot(path=f"{O}/4_complet.png")
        await pg.click(".tab[data-tab='tools']"); await pg.wait_for_timeout(200)
        await pg.screenshot(path=f"{O}/5_mallette.png", full_page=True)
        # sélection par appui dans la vue
        box = await pg.locator('#view').bounding_box()
        await pg.evaluate("window.__etabli.select(null)")
        await pg.mouse.click(box['x']+box['width']/2, box['y']+box['height']/2); await pg.wait_for_timeout(300)
        R['8_pick']=await pg.evaluate("(() => { const s=window.__etabli.state; const o=s.project.objects.find(o=>o.id===s.selected); return o ? o.name : null })()")
        await pg.mouse.click(box['x']+10, box['y']+box['height']-10); await pg.wait_for_timeout(300)
        R['8_pick_vide']=await pg.evaluate("window.__etabli.state.selected")
        # export
        await pg.click(".tab[data-tab='export']"); await pg.fill('#export-name','Test V2')
        for kind in ['stl','3mf']:
            async with pg.expect_download() as d: await pg.click(f'#export-{kind}')
            dl=await d.value; await dl.save_as(f"{O}/{dl.suggested_filename}")
        # import dans le projet (Fichier) puis redimension avec cadenas
        await pg.click(".tab[data-tab='tools']")
        await pg.set_input_files('#file-add', f"{T}/cube_binaire.stl"); await wait()
        await setrow('Longueur (X)', 40); R['9_fichier_lock']=await pg.evaluate("window.__etabli.state.project.objects.at(-1).p")
        await setrow('X (centre)', 60)
        R['9_total']=await st()
        # retour liste, réouverture
        await pg.click('#back-btn'); await pg.wait_for_timeout(1200)
        await pg.screenshot(path=f"{O}/6_liste.png")
        # migration v0.1 : on fabrique un ancien projet à la main
        await pg.evaluate("""new Promise((res)=>{ const r=indexedDB.open('etabli',1); r.onsuccess=()=>{ const db=r.result; const tx=db.transaction(['projects','meshes'],'readwrite');
          const tris=new Float32Array([0,0,0, 10,0,0, 0,20,0,  0,0,0, 0,20,0, 0,0,5,  0,0,0, 0,0,5, 10,0,0,  10,0,0, 0,0,5, 0,20,0]);
          tx.objectStore('projects').put({id:'ancien', name:'Ancien v01', created:1, updated:Date.now()+999999, rot:[1,0,0,0,0,-1,0,1,0], scale:[2,1,1], triangles:4});
          tx.objectStore('meshes').put({id:'ancien', positions: tris.buffer}); tx.oncomplete=()=>res(); }; })""")
        await pg.reload(); await pg.wait_for_timeout(1000)
        await pg.locator('.project .meta', has_text='Ancien v01').click(); await wait()
        R['10_migration']=await st()
        R['10_obj']=await pg.evaluate("window.__etabli.state.project.objects[0].p")
        await pg.click('#back-btn'); await pg.wait_for_timeout(800)
        # réimport des exports comme nouveaux projets
        for kind in ['stl','3mf']:
            await pg.set_input_files('#file-input', f"{O}/Test V2.{kind}"); await wait()
            R['11_reimport_'+kind]=(await st())['size']
            await pg.click('#back-btn'); await pg.wait_for_timeout(500)
        await pg.reload(); await pg.wait_for_timeout(1500)
        R['12_sw']=await pg.evaluate("navigator.serviceWorker.controller ? 'actif':'non'")
        await ctx.set_offline(True); await pg.reload(); await pg.wait_for_timeout(1000)
        await pg.locator('.project .meta').first.click(); await wait()
        R['12_horsligne_calcul']=(await st())['size']
        print(json.dumps(R, ensure_ascii=False)); print("ERREURS:", errs)
        await b.close()
asyncio.run(main())
