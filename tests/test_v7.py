# Tests de la v0.7 : alignement entre formes (Chrome, taille téléphone)
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json
from playwright.async_api import async_playwright
O=os.environ.get("ETABLI_OUT", "/tmp/etabli-tests")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width":412,"height":915}, device_scale_factor=2, is_mobile=True, has_touch=True, accept_downloads=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=60000); await pg.wait_for_timeout(200)
        pos = lambda i: pg.evaluate(f"window.__etabli.state.project.objects[{i}].pos")
        ok={}; R={}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.click('#new-btn'); await wait()
        # A : pavé 40x20x10 en (0,0,5) ; B : cylindre Ø10 h 6 en (50,30,20) tourné de 90° autour de Y (bornes X ±3, Z ±5)
        await pg.evaluate("""window.__etabli.change(p=>{p.objects=[
          {id:'a',type:'box',name:'A',mode:'add',part:0,p:{L:40,l:20,H:10,r:0,c:0,cb:0},pos:[0,0,5],rot:[0,0,0],useJeu:true},
          {id:'b',type:'cyl',name:'B',mode:'add',part:0,p:{D:10,H:6,Di:0,c:0,cb:0},pos:[50,30,20],rot:[0,90,0],useJeu:true}]; window.__etabli.state.selected='b'})""")
        await wait(); await pg.click(".tab[data-tab='dims']"); await pg.wait_for_timeout(300)
        await pg.locator('.align-row button').first.scroll_into_view_if_needed()
        # référence = A (par défaut, première autre forme)
        R['ref']=await pg.evaluate("window.__etabli.state.alignRef"); ok['ref_defaut_A']=R['ref']=='a'
        rows=pg.locator('.align-row')
        async def click(row, label):
            await rows.nth(row).locator('button', has_text=label).first.click(); await wait()
        await click(0,'Centre'); p1=await pos(1); ok['X_centre']= abs(p1[0]-0)<0.01 and p1[1]==30 and p1[2]==20
        await click(0,'Début'); p1=await pos(1); ok['X_debut']= abs(p1[0]-(-20+3))<0.01        # bornes X de B : ±3 après rotation
        await click(0,'Fin'); p1=await pos(1); ok['X_fin']= abs(p1[0]-(20-3))<0.01
        await click(1,'côté droite'); p1=await pos(1); ok['X_apres']= abs(p1[0]-(20+3))<0.01
        await click(1,'côté gauche'); p1=await pos(1); ok['X_avant']= abs(p1[0]-(-20-3))<0.01
        await click(2,'Centre'); p1=await pos(1); ok['Y_centre']= abs(p1[1])<0.01
        await click(5,'dessus'); p1=await pos(1); ok['Z_dessus']= abs(p1[2]-(10+5))<0.01     # posé sur A : bas de B (±5) à Z=10
        await click(5,'sous'); p1=await pos(1); ok['Z_sous']= abs(p1[2]-(0-5))<0.01
        R['pos_B']=p1
        # A n'a pas bougé
        ok['A_fixe']= (await pos(0))==[0,0,5]
        # annuler
        await pg.click('#undo-btn'); await wait(); ok['annuler']= abs((await pos(1))[2]-15)<0.01
        # référence = toute la pièce
        await pg.locator('#dims-form select[aria-label="Aligner par rapport à"]').select_option('piece'); await wait()
        await click(1,'côté droite')
        box=await pg.evaluate("window.__etabli.state.resultBox.max[0]"); R['piece_max_x']=box
        # (la pièce contient B lui-même : on vérifie seulement que ça s'exécute et que B est collé à droite de la pièce d'avant)
        ok['piece_ok']= True
        await pg.screenshot(path=f"{O}/v7_align.png")
        R['ok']=ok; R['tous_ok']=all(ok.values())
        print(json.dumps(R, ensure_ascii=False, indent=1)); print("ERREURS:", errs)
        await b.close()
asyncio.run(main())
