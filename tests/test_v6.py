# Tests de la v0.6 : filetage et taraudage dans l'appli (Chrome, taille téléphone)
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json, struct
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
        sel = lambda: pg.evaluate("(()=>{const s=window.__etabli.state;const o=s.project.objects.find(o=>o.id===s.selected);return o&&{name:o.name,type:o.type,mode:o.mode,p:o.p,f:o.f,pos:o.pos,rot:o.rot}})()")
        async def setrow(label, val):
            inp = pg.locator('#dims-form .row-line', has_text=label).first.locator('input'); await inp.fill(str(val)); await inp.press('Enter'); await wait()
        R={}; ok={}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        R['version']=await pg.text_content('#version')
        await pg.click('#new-btn'); await wait()
        v_box=await vol(); R['pave_seul']=v_box
        # 1) Filetage ajouté depuis la mallette, posé sur le plateau, à côté du pavé
        await pg.click(".tab[data-tab='tools']"); await pg.click("[data-add='thread']"); await wait()
        s=await sel(); R['filetage']=s
        ok['filetage_cree']= s['type']=='thread' and s['mode']=='add' and abs(s['pos'][2]-7.5)<0.01
        await setrow('X (centre)', 40); v1=await vol(); R['vol_avec_M10']=v1
        ok['volume_M10']= 900 < v1-v_box < 1000
        R['liste']=await pg.locator('#obj-list .obj').last.text_content()
        ok['liste_nom_M10']='M10 × 1,5' in R['liste']
        await pg.screenshot(path=f"{O}/v6_1_filetage.png")
        # 2) Taille courante en un toucher : M8
        await pg.locator('.thread-sizes button', has_text='M8').click(); await wait()
        s=await sel(); ok['bouton_M8']= s['p']['D']==8 and s['p']['P']==1.25
        R['aide']=await pg.locator('#dims-form .section', has_text='Tailles courantes').locator('p').text_content()
        # 3) Tours limités : 3 tours en haut → moins de matière, le dessous reste au plateau
        v2=await vol(); await setrow('Tours de filet', 3); v3=await vol(); s=await sel()
        ok['tours_moins_de_matiere']= v3 < v2; ok['dessous_fixe']= abs(s['pos'][2]-7.5)<0.01
        # 4) Profil trapèze, 2 filets, à gauche
        sels=pg.locator('#dims-form select')
        await sels.nth(0).select_option('trap'); await wait()
        await sels.nth(1).select_option('2'); await wait()
        await sels.nth(2).select_option('left'); await wait()
        s=await sel(); R['reglages']=s['f']; ok['reglages']= s['f']=={'prof':'trap','starts':'2','hand':'left','cham':True}
        R['vol_trap']=await vol(); ok['trap_calcule']=R['vol_trap']>v_box
        await pg.screenshot(path=f"{O}/v6_2_trapeze.png")
        # 5) Pas impossible : refusé avec un message, la forme ne change pas
        await setrow('Pas (distance', 15); R['toast_pas']=await pg.text_content('#toast'); s=await sel()
        ok['pas_refuse']= s['p']['P']==1.25 and 'Pas trop grand' in (R['toast_pas'] or '')
        # 6) Annuler
        await pg.click('#undo-btn'); await wait(); s=await sel(); ok['annuler']= s['f']['hand']=='right'
        # 7) Taraudage : traverse le pavé, pas de case « Ø intérieur »
        await pg.evaluate("window.__etabli.select(window.__etabli.state.project.objects[0].id)")
        await pg.click(".tab[data-tab='tools']"); await pg.click("[data-add='tap']"); await wait()
        s=await sel(); R['taraudage']=s
        ok['taraudage_cree']= s['type']=='thread' and s['mode']=='sub' and s['p']['H']==15 and s['name'].startswith('Taraudage')
        ok['pas_de_Di']= await pg.locator('#dims-form .row-line', has_text='Ø intérieur').count()==0
        v4=await vol(); R['vol_avec_taraudage']=v4
        # trou M10 au centre du pavé 40×20×10 : retire entre Ø fond (8,6) et Ø ext + jeu (10,2) sur 10 mm
        import math
        removed=R['vol_trap']-v4; R['matiere_retiree']=round(removed,1)
        ok['taraudage_volume']= math.pi*4.3**2*10 < removed < math.pi*5.1**2*10
        R['unite_tours']=await pg.locator('#dims-form .row-line', has_text='Tours de filet').locator('.unit').text_content()
        ok['unite_tours']= R['unite_tours']=='tours'
        await pg.screenshot(path=f"{O}/v6_3_taraudage.png")
        # 8) Export STL
        await pg.click(".tab[data-tab='export']")
        async with pg.expect_download() as d: await pg.click('#export-stl')
        dl=await d.value; path=f"{O}/v6.stl"; await dl.save_as(path)
        data=open(path,'rb').read(); ntri=struct.unpack('<I', data[80:84])[0]
        R['stl_triangles']=ntri; ok['stl']= ntri>5000 and len(data)==84+50*ntri
        # 9) Rechargement : le projet revient avec ses filetages
        await pg.wait_for_timeout(1500)
        await pg.reload(); await pg.wait_for_timeout(1200)
        await pg.locator('.project .meta').first.click(); await wait()
        types=await pg.evaluate("window.__etabli.state.project.objects.map(o=>o.type+':'+o.mode)")
        R['apres_reload']=types; ok['reload']= types.count('thread:add')==1 and types.count('thread:sub')==1
        ok['reload_volume']= abs(await vol()-v4)<0.5
        R['ok']=ok; R['tous_ok']=all(ok.values())
        print(json.dumps(R, ensure_ascii=False, indent=1))
        print("ERREURS:", errs)
        await b.close()
asyncio.run(main())
