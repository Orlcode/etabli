# Tests de la v0.7.2 : bouton « Fusionner » ; le mode « Commun » n'est plus proposé
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json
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
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden && document.querySelector('#busy').hidden", timeout=60000); await pg.wait_for_timeout(200)
        vol = lambda: pg.evaluate("(()=>{const t=window.__etabli.state.result;let v=0;for(let i=0;i<t.length;i+=9){v+=t[i]*(t[i+4]*t[i+8]-t[i+5]*t[i+7])-t[i+1]*(t[i+3]*t[i+8]-t[i+5]*t[i+6])+t[i+2]*(t[i+3]*t[i+7]-t[i+4]*t[i+6]);}return +(Math.abs(v)/6).toFixed(1)})()")
        objs = lambda: pg.evaluate("window.__etabli.state.project.objects.map(o=>({n:o.name,t:o.type,m:o.mode}))")
        box = lambda: pg.evaluate("window.__etabli.state.resultBox.size.map(v=>+v.toFixed(2))")
        ok={}; R={}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.click('#new-btn'); await wait()
        # 1) plus de bouton « Commun »
        txt=await pg.locator('.seg button').all_text_contents(); R['modes']=txt
        ok['pas_de_commun']= txt==['+ Ajouter','− Creuser']
        # A (pavé 40x20x10), B (cyl Ø10 h20 qui dépasse), C (creuse), D (sphère)
        await pg.evaluate("""window.__etabli.change(p=>{p.objects=[
          {id:'a',type:'box',name:'A',mode:'add',part:0,p:{L:40,l:20,H:10,r:0,c:0,cb:0},pos:[0,0,5],rot:[0,0,0],useJeu:true},
          {id:'b',type:'cyl',name:'B',mode:'add',part:0,p:{D:10,H:20,Di:0,c:0,cb:0},pos:[0,0,10],rot:[0,0,0],useJeu:true},
          {id:'c',type:'cyl',name:'Trou',mode:'sub',part:0,p:{D:4,H:40,Di:0,c:0,cb:0},pos:[15,0,10],rot:[0,0,0],useJeu:true},
          {id:'d',type:'sphere',name:'D',mode:'add',part:0,p:{D:12},pos:[-15,0,12],rot:[0,0,0],useJeu:true}]; window.__etabli.state.selected='a'})""")
        await wait(); await pg.click(".tab[data-tab='dims']"); await pg.wait_for_timeout(300)
        v0=await vol(); b0=await box(); R['avant']=[v0,b0]
        labels=await pg.locator('#dims-form .section', has_text='Fusionner avec').locator('label').all_text_contents(); R['cases']=labels
        ok['cases_add_seulement']= labels==['B','D']
        # 2) rien de coché → message
        await pg.locator('button', has_text='Fusionner les formes cochées').click(); await pg.wait_for_timeout(300)
        ok['rien_coche']= 'Coche au moins' in (await pg.text_content('#toast')) and len(await objs())==4
        # 3) fusionner A + D : le trou C est après D, donc entre A(0) et D(3) il y a C (creuse) → refusé
        await pg.locator('#dims-form .section', has_text='Fusionner avec').locator('label', has_text='D').locator('input').check()
        await pg.locator('button', has_text='Fusionner les formes cochées').click(); await pg.wait_for_timeout(400)
        ok['creuse_entre_refuse']= 'placée entre' in (await pg.text_content('#toast')) and len(await objs())==4
        # 4) fusionner A + B (consécutifs)
        await pg.locator('#dims-form .section', has_text='Fusionner avec').locator('label', has_text='D').locator('input').uncheck()
        await pg.locator('#dims-form .section', has_text='Fusionner avec').locator('label', has_text='B').locator('input').check()
        await pg.locator('button', has_text='Fusionner les formes cochées').click(); await wait()
        o=await objs(); R['apres']=o
        ok['un_bloc']= [x['n'] for x in o]==['Bloc 1','Trou','D'] and o[0]['t']=='mesh'
        v1=await vol(); b1=await box(); R['apres_vol']=[v1,b1]
        ok['volume_identique']= abs(v1-v0)/v0<0.002
        ok['taille_identique']= all(abs(x-y)<0.05 for x,y in zip(b0,b1))
        # 5) annuler → formes d'origine
        await pg.click('#undo-btn'); await wait(); o=await objs(); ok['annuler']= [x['n'] for x in o]==['A','B','Trou','D'] and abs(await vol()-v0)/v0<0.002
        # 6) refaire puis recharger : le bloc survit (enregistré dans le téléphone)
        await pg.click('#redo-btn'); await wait()
        await pg.wait_for_timeout(1500); await pg.reload(); await pg.wait_for_timeout(1200)
        await pg.locator('.project .meta').first.click(); await wait()
        o=await objs(); ok['reload_bloc']= [x['n'] for x in o]==['Bloc 1','Trou','D'] and abs(await vol()-v0)/v0<0.002
        # 7) ancien projet avec un mode « Commun » : s'ouvre toujours et se calcule
        await pg.evaluate("window.__etabli.change(p=>{p.objects[2].mode='int'; window.__etabli.state.selected=p.objects[2].id})"); await wait()
        await pg.click(".tab[data-tab='dims']")
        txt=await pg.locator('.seg button').all_text_contents(); R['modes_ancien']=txt
        ok['ancien_commun_visible']= txt==['+ Ajouter','− Creuser','∩ Commun']
        await pg.screenshot(path=f"{O}/v72_fusion.png")
        R['ok']=ok; R['tous_ok']=all(ok.values())
        print(json.dumps(R, ensure_ascii=False, indent=1)); print("ERREURS:", errs)
        await b.close()
asyncio.run(main())
