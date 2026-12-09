# Tests de la v0.7.1 : groupes (nom, déplacer, tourner, dupliquer, supprimer)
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
        pg.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=60000); await pg.wait_for_timeout(200)
        size = lambda: pg.evaluate("window.__etabli.state.resultBox.size.map(v=>+v.toFixed(2))")
        objs = lambda: pg.evaluate("window.__etabli.state.project.objects.map(o=>({n:o.name,g:o.group,pos:o.pos,rz:o.rot[2]}))")
        ok={}; R={}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.click('#new-btn'); await wait()
        await pg.evaluate("""window.__etabli.change(p=>{p.objects=[
          {id:'a',type:'box',name:'A',mode:'add',part:0,p:{L:40,l:20,H:10,r:0,c:0,cb:0},pos:[0,0,5],rot:[0,0,0],useJeu:true},
          {id:'b',type:'box',name:'B',mode:'add',part:0,p:{L:10,l:10,H:10,r:0,c:0,cb:0},pos:[30,0,5],rot:[0,0,0],useJeu:true},
          {id:'c',type:'cyl',name:'C',mode:'add',part:0,p:{D:6,H:4,Di:0,c:0,cb:0},pos:[0,40,2],rot:[0,0,0],useJeu:true}]; window.__etabli.state.selected='a'})""")
        await wait(); await pg.click(".tab[data-tab='dims']"); await pg.wait_for_timeout(300)
        async def setgroup(sel_id, name):
            await pg.evaluate(f"window.__etabli.select('{sel_id}')"); await pg.wait_for_timeout(200)
            inp=pg.locator('#dims-form input[aria-label="Nom du groupe"]'); await inp.fill(name); await inp.press('Enter'); await wait()
        await setgroup('a','Pied'); await setgroup('b','Pied')
        o=await objs(); ok['groupe_nomme']= o[0]['g']=='Pied' and o[1]['g']=='Pied' and o[2]['g'] is None
        s0=await size(); R['taille_avant']=s0
        # déplacer le groupe de +10 en X et +5 en Y
        async def move(dx,dy,dz):
            for lab,v in (('X',dx),('Y',dy),('Z',dz)):
                i=pg.locator(f'#dims-form input[aria-label="Décalage {lab}"]'); await i.fill(str(v)); await i.press('Enter')
            await pg.locator('#dims-form button', has_text='Déplacer le groupe').click(); await wait()
        await move(10,5,0); o=await objs()
        ok['deplacer']= o[0]['pos'][:2]==[10,5] and o[1]['pos'][:2]==[40,5] and o[2]['pos'][:2]==[0,40]
        await pg.click('#undo-btn'); await wait(); o=await objs(); ok['annuler_deplacement']= o[0]['pos'][:2]==[0,0] and o[1]['pos'][:2]==[30,0]
        # tourner de 90° : boîte 55×20 → 20×55 ; centre du groupe (7,5 ; 0) conservé
        await pg.locator('#dims-form button', has_text='Tourner de 90°').click(); await wait()
        o=await objs(); R['apres_rotation']=o
        ok['rot_membres']= o[0]['rz']==90 and o[1]['rz']==90 and o[2]['rz']==0
        ok['rot_positions']= abs(o[0]['pos'][0]-7.5)<0.01 and abs(o[0]['pos'][1]-(-7.5))<0.01 and abs(o[1]['pos'][0]-7.5)<0.01 and abs(o[1]['pos'][1]-22.5)<0.01
        # taille globale : le groupe 55×20 est devenu 20×55 (C reste en 0,40 Ø6)
        # volume conservé
        vol = lambda: pg.evaluate("(()=>{const t=window.__etabli.state.result;let v=0;for(let i=0;i<t.length;i+=9){v+=t[i]*(t[i+4]*t[i+8]-t[i+5]*t[i+7])-t[i+1]*(t[i+3]*t[i+8]-t[i+5]*t[i+6])+t[i+2]*(t[i+3]*t[i+7]-t[i+4]*t[i+6]);}return +(Math.abs(v)/6).toFixed(1)})()")
        v1=await vol(); await pg.locator('#dims-form button', has_text='Tourner de −90°').click(); await wait(); v2=await vol()
        o=await objs(); ok['aller_retour']= o[0]['pos'][:2]==[0,0] and o[1]['pos'][:2]==[30,0] and o[0]['rz']==0 and abs(v1-v2)<0.5
        R['volumes']=[v1,v2]
        # dupliquer
        await pg.locator('#dims-form button', has_text='Dupliquer le groupe').click(); await wait()
        o=await objs(); R['apres_dupl']=o
        ok['dupliquer']= len(o)==5 and [x['g'] for x in o[3:]]==['Pied (copie)']*2 and o[3]['pos'][0]==60   # largeur 55 + 5
        ids=await pg.evaluate("window.__etabli.state.project.objects.map(o=>o.id)"); ok['ids_uniques']= len(set(ids))==5
        await pg.screenshot(path=f"{O}/v71_groupe.png")
        # supprimer le groupe copie (confirmation acceptée)
        await pg.locator('#dims-form button', has_text='Supprimer le groupe').click(); await wait()
        o=await objs(); ok['supprimer']= len(o)==3 and all(x['g']!='Pied (copie)' for x in o)
        # groupe avec répétition : rotation refusée
        await pg.evaluate("window.__etabli.select('a', true)"); await pg.wait_for_timeout(300)
        await pg.evaluate("window.__etabli.change(p=>{p.objects[1].rep={type:'grid',nx:2,ny:1,nz:1,dx:20,dy:0,dz:0}})"); await wait()
        await pg.locator('#dims-form button', has_text='Tourner de 90°').click(); await pg.wait_for_timeout(300)
        o=await objs(); ok['rotation_refusee_avec_repetition']= o[0]['rz']==0 and 'répétition' in (await pg.text_content('#toast'))
        # enregistrement : le groupe survit au rechargement
        await pg.wait_for_timeout(1500); await pg.reload(); await pg.wait_for_timeout(1200)
        await pg.locator('.project .meta').first.click(); await wait()
        o=await objs(); ok['reload']= [x['g'] for x in o]==['Pied','Pied',None]
        R['ok']=ok; R['tous_ok']=all(ok.values())
        print(json.dumps(R, ensure_ascii=False, indent=1)); print("ERREURS:", errs)
        await b.close()
asyncio.run(main())
