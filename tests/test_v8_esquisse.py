# v0.8 point 3 : esquisse 2D (extrusion / révolution) dans l'appli
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json, math
from playwright.async_api import async_playwright
O=os.environ.get("ETABLI_OUT", "/tmp/etabli-tests")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width":412,"height":915}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=60000); await pg.wait_for_timeout(250)
        vol = lambda: pg.evaluate("(()=>{const t=window.__etabli.state.result;let v=0;for(let i=0;i<t.length;i+=9){v+=t[i]*(t[i+4]*t[i+8]-t[i+5]*t[i+7])-t[i+1]*(t[i+3]*t[i+8]-t[i+5]*t[i+6])+t[i+2]*(t[i+3]*t[i+7]-t[i+4]*t[i+6]);}return +(Math.abs(v)/6).toFixed(1)})()")
        pts = lambda: pg.evaluate("window.__etabli.state.project.objects[0].f.pts")
        ok={}; R={}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.click('#new-btn'); await wait()
        await pg.evaluate("window.__etabli.change(p=>{p.objects=[]})"); await wait()
        await pg.click(".tab[data-tab='tools']"); await pg.click("[data-add='sketch']"); await wait()
        ok['rectangle_par_defaut']= await vol()==8000 and len(await pts())==4     # 40 × 20 × 10
        cv=pg.locator('.sketch-canvas'); await cv.scroll_into_view_if_needed()
        box=await cv.bounding_box(); R['canvas']=box
        # position écran d'un point : on lit la vue via un clic précis sur le point 3 (20,10) → on le déplace
        async def screen_of(i):
            return await pg.evaluate("""(i)=>{const c=document.querySelector('.sketch-canvas');const r=c.getBoundingClientRect();return null}""", i)
        # on trouve les points en balayant : le point 3 est en haut à droite du rectangle ; le rectangle est centré sur le canvas
        # vue : x∈[-20,20] y∈[-10,10] + marge 18 % de max(40,20) → échelle commune ; on la recalcule ici
        W,H=340,260; m=max(40,20,10)*0.18; x0,x1,y0,y1=-20-m,20+m,-10-m,10+m; sc=min(W/(x1-x0),H/(y1-y0)); ox=(W-(x1-x0)*sc)/2-x0*sc; oy=(H+(y1-y0)*sc)/2+y0*sc
        S=lambda x,y:(box['x']+(ox+x*sc)/W*box['width'], box['y']+(oy-y*sc)/H*box['height'])
        # 1) glisser le coin (20,10) vers (30,10) → rectangle 50 × 20
        sx,sy=S(20,10); ex,ey=S(30,10)
        await pg.mouse.move(sx,sy); await pg.mouse.down(); await pg.mouse.move((sx+ex)/2,sy); await pg.mouse.move(ex,ey); await pg.mouse.up(); await wait()
        P=await pts(); R['apres_glisser']=P
        ok['glisser_point']= abs(P[1][0]-20)<0.01 and abs(P[2][0]-30)<1.01      # (20,-10) inchangé, (20,10) → proche de 30
        v1=await vol(); R['vol_trapeze']=v1
        # 2) valeurs précises avec les champs X / Y du point choisi
        sec=pg.locator('#dims-form .section', has_text='Dessin du contour')
        i=sec.locator('.row-line', has_text='X').first.locator('input'); await i.fill('20'); await i.press('Enter'); await wait()
        i=sec.locator('.row-line', has_text='Y').first.locator('input'); await i.fill('10'); await i.press('Enter'); await wait()
        P=await pts(); ok['champs_xy']= P[2]==[20,10] and await vol()==8000
        # 3) toucher une zone vide = ajouter un point à la fin ; sur un trait = insérer
        await cv.scroll_into_view_if_needed(); box=await cv.bounding_box()
        S=lambda x,y:(box['x']+(ox+x*sc)/W*box['width'], box['y']+(oy-y*sc)/H*box['height'])
        sx,sy=S(0,-10)      # milieu du bord bas → insertion entre point 1 et 2 (index 1)
        await pg.mouse.click(sx,sy+0); await wait()
        P=await pts(); R['apres_insertion']=P
        ok['insertion_sur_trait']= len(P)==5 and abs(P[1][1]+10)<0.01 and abs(P[1][0])<1.01
        # 4) supprimer le point choisi
        await pg.locator('button', has_text='Supprimer ce point').click(); await wait()
        ok['suppression']= len(await pts())==4 and await vol()==8000
        # 5) suppression refusée à 3 points
        await pg.locator('button', has_text='Supprimer ce point').click(); await wait()
        await pg.locator('button', has_text='Supprimer ce point').click(); await pg.wait_for_timeout(300)
        ok['minimum_3_points']= len(await pts())==3 and 'au moins 3' in (await pg.text_content('#toast'))
        # 6) forme prête : Cercle, puis volume ≈ π r² h
        await pg.locator('#dims-form .thread-sizes button', has_text='Cercle').click(); await wait()
        vc=await vol(); R['cercle']=vc; ok['preset_cercle']= abs(vc-math.pi*15*15*10)/(math.pi*225*10)<0.01
        # 7) épaisseur
        i=pg.locator('#dims-form .row-line', has_text='Épaisseur').locator('input'); await i.fill('4'); await i.press('Enter'); await wait()
        ok['epaisseur_4']= abs(await vol()-math.pi*225*4)/(math.pi*225*4)<0.01
        # 8) contour qui se croise : refusé avec message, dessin inchangé
        n0=await pts()
        await pg.locator('#dims-form .thread-sizes button', has_text='Rectangle').click(); await wait()
        sec=pg.locator('#dims-form .section', has_text='Dessin du contour')
        i=sec.locator('.row-line', has_text='X').first.locator('input'); await i.fill('0'); await i.press('Enter'); await wait()   # point 1 (-20,-10) → (0,-10)
        P=await pts(); 
        await pg.locator('button', has_text='Point suivant').click(); await pg.wait_for_timeout(200)   # point 2 (20,-10)
        sec=pg.locator('#dims-form .section', has_text='Dessin du contour')
        i=sec.locator('.row-line', has_text='Y').first.locator('input'); await i.fill('20'); await i.press('Enter'); await pg.wait_for_timeout(400)
        # point 2 → (20,20) : (0,-10)-(20,20) croise (20,10)-(-20,10)
        ok['croisement_refuse']= 'croise' in (await pg.text_content('#toast')) and (await pts())[1][1]==-10
        await pg.screenshot(path=f"{O}/v8_esquisse.png")
        # 9) révolution : un vase
        await pg.click('#undo-btn') if False else None
        await pg.click(".tab[data-tab='tools']"); await pg.click("[data-add='revolve']"); await wait()
        P=await pg.evaluate("window.__etabli.state.project.objects[1].f"); ok['revolution_creee']= P['op']=='revolve'
        vv=await vol(); R['vol_vase']=vv
        sz=await pg.evaluate("window.__etabli.state.resultBox.size.map(v=>+v.toFixed(1))"); R['taille_totale']=sz
        # angle 180° : le vase réduit de moitié
        v_before=await vol()
        ang=pg.locator('#dims-form .row-line', has_text='Angle').locator('input'); await ang.fill('180'); await ang.press('Enter'); await wait()
        v_half=await vol(); R['vol_180']=v_half; ok['angle_180']= v_half < v_before - 1000
        await ang.fill('400'); await ang.press('Enter'); await pg.wait_for_timeout(300); ok['angle_max_360']= 'entre 1 et 360' in (await pg.text_content('#toast'))
        await pg.screenshot(path=f"{O}/v8_revolution.png")
        # 10) enregistrement : l'esquisse survit au rechargement
        await pg.wait_for_timeout(1500); n=await pg.evaluate("window.__etabli.state.project.objects.map(o=>o.f&&o.f.pts?o.f.pts.length:0)")
        await pg.reload(); await pg.wait_for_timeout(1200)
        await pg.locator('.project .meta').first.click(); await wait()
        n2=await pg.evaluate("window.__etabli.state.project.objects.map(o=>o.f&&o.f.pts?o.f.pts.length:0)"); ok['reload']= n==n2 and abs(await vol()-v_half)<1
        R['ok']=ok; R['tous_ok']=all(ok.values()); print(json.dumps(R, ensure_ascii=False, indent=1)); print("ERREURS:", errs)
        await b.close()
asyncio.run(main())
