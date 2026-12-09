import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json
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
        vol = lambda: pg.evaluate("(()=>{const t=window.__etabli.state.result;let v=0;for(let i=0;i<t.length;i+=9){v+=t[i]*(t[i+4]*t[i+8]-t[i+5]*t[i+7])-t[i+1]*(t[i+3]*t[i+8]-t[i+5]*t[i+6])+t[i+2]*(t[i+3]*t[i+7]-t[i+4]*t[i+6]);}return +(Math.abs(v)/6).toFixed(1)})()")
        sel = lambda: pg.evaluate("(()=>{const s=window.__etabli.state;const o=s.project.objects.find(o=>o.id===s.selected);return o&&{name:o.name,p:o.p,pos:o.pos,rot:o.rot,ex:o.ex,rep:o.rep}})()")
        async def setrow(label, val):
            inp = pg.locator('#dims-form .row-line', has_text=label).first.locator('input'); await inp.fill(str(val)); await inp.press('Enter'); await wait()
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        R={}
        await pg.click('#new-btn'); await wait()
        # 1) bords : chanfrein haut 2
        await setrow('Bord du dessus', 2); R['chanfrein_vol']=await vol()
        await pg.locator('#dims-form select').first.select_option('fillet'); await wait(); R['arrondi_vol']=await vol()
        await pg.screenshot(path=f"{O}/1_arrondi.png")
        # 2) cotes nommées + formule
        await pg.click(".tab[data-tab='tools']"); await pg.locator('#vars-box button', has_text='Ajouter').click(); await wait()
        nm=pg.locator('#vars-box .var-name').first; await nm.fill('ep'); await nm.press('Enter'); await wait()
        vv=pg.locator('#vars-box .row-line input').nth(1); await vv.fill('15'); await vv.press('Enter'); await wait()
        await pg.locator('#obj-list .obj').first.click(); await pg.click(".tab[data-tab='dims']")
        await setrow('Hauteur (Z)', '=ep*2'); R['formule']=await sel()
        await pg.click(".tab[data-tab='tools']"); vv=pg.locator('#vars-box .row-line input').nth(1); await vv.fill('5'); await vv.press('Enter'); await wait()
        R['formule_apres_ep5']=(await sel())['p']['H']
        await pg.locator('#obj-list .obj').first.click(); await pg.click(".tab[data-tab='dims']")
        await setrow('Hauteur (Z)', '=ep+'); R['formule_fausse_toast']=await pg.text_content('#toast')
        # 3) trou en grille 3x2
        await pg.click(".tab[data-tab='tools']"); await pg.click("[data-add='hole']"); await wait()
        await setrow('Diamètre', 3); await setrow('X (centre)', -12); await setrow('Y (centre)', -5)
        await pg.locator('#dims-form select').last.select_option('grid'); await wait()
        await setrow('Écart en X', 12); await setrow('Nombre en Y', 2); await setrow('Écart en Y', 10)
        R['grille_vol']=await vol(); R['grille']=(await sel())['rep']
        await pg.evaluate("window.__etabli.select(null)"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=f"{O}/2_grille.png")
        # 4) déplacement au doigt du pavé : on simule le glisser via les fonctions du viewer
        await pg.click(".tab[data-tab='tools']"); await pg.locator('#obj-list .obj').first.click()
        R['avant_drag']=(await sel())['pos']
        bx=await pg.locator('#view').bounding_box(); cx,cy=bx['x']+bx['width']/2, bx['y']+bx['height']/2
        await pg.evaluate("(()=>{const v=window.__etabli.viewer; v.target=[0,0,5]; v.theta=-Math.PI/2; v.phi=1.2; v.dist=150; v.requestRender();})()"); await pg.wait_for_timeout(200)
        started=await pg.evaluate(f"window.__etabli.dragStart({cx},{cy})")
        for k in range(1,11): await pg.evaluate(f"window.__etabli.dragMove({cx+k*8},{cy})")
        await pg.evaluate("window.__etabli.dragEnd()"); await wait()
        R['drag_started']=started; R['apres_drag']=(await sel())['pos']
        await pg.click('#undo-btn'); await wait(); R['undo_drag']=(await sel() or {}).get('pos')
        # 5) placer ici : cylindre ajouté, posé sur le dessus en touchant le centre
        await pg.click(".tab[data-tab='tools']"); await pg.click("[data-add='cyl']"); await wait()
        await setrow('Diamètre', 6); await setrow('Hauteur', 4)
        oid=await pg.evaluate("window.__etabli.state.selected")
        await pg.evaluate(f"window.__etabli.startPlacing('{oid}')")
        await pg.evaluate(f"window.__etabli.placeAt({cx+30},{cy-10})"); await wait()
        R['place']=await sel()
        await pg.evaluate("window.__etabli.select(null)"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=f"{O}/3_place.png")
        # 6) modèle boîte
        await pg.click('#back-btn'); await pg.wait_for_timeout(700)
        await pg.click("[data-template='boite']"); await wait()
        R['boite']=await pg.evaluate("(()=>{const s=window.__etabli.state;return {size:s.resultBox.size.map(v=>+v.toFixed(2)), parts:s.parts.map(p=>p.part)}})()")
        R['boite_vol']=await vol()
        await pg.evaluate("window.__etabli.viewer.frame()"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=f"{O}/4_boite.png")
        print(json.dumps(R, ensure_ascii=False, indent=1)); print('ERR', errs)
        await b.close()
asyncio.run(main())
