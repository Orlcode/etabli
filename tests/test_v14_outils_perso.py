# Tests de la v0.14 : « Mes outils » (groupe enregistré) et aimantation au glisser (Chrome, taille téléphone)
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json
from playwright.async_api import async_playwright
O=os.environ.get("ETABLI_OUT", "/tmp/etabli-tests")
T=os.path.join(os.path.dirname(os.path.abspath(__file__)), "fichiers")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width":412,"height":915}, device_scale_factor=2, is_mobile=True, has_touch=True, accept_downloads=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
        pg.on("dialog", lambda d: asyncio.ensure_future(d.accept("Mon support") if d.type=="prompt" else d.accept()))
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden && document.querySelector('#busy').hidden", timeout=60000); await pg.wait_for_timeout(200)
        async def scr(pt):
            return await pg.evaluate(f"(()=>{{const v=window.__etabli.viewer; v.render(); const s=v.toScreen({pt}); const r=document.querySelector('#view').getBoundingClientRect(); return [r.left+s.x, r.top+s.y]}})()")
        ok={}; R={}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.evaluate("localStorage.removeItem('etabli-settings')"); await pg.reload(); await pg.wait_for_timeout(800)
        await pg.click('#new-btn'); await wait()
        await pg.click(".tab[data-tab='tools']"); ok['vide_au_depart']= await pg.locator('#my-tools-empty').is_visible()
        # 1) Un groupe (pavé + cylindre + fichier STL), collé de biais sur une face
        await pg.set_input_files('#file-add', f"{T}/cube_binaire.stl"); await wait()
        await pg.evaluate("""window.__etabli.change(p=>{const m=p.objects.find(o=>o.type==='mesh'); m.group='G'; m.pos=[0,0,40]; p.objects=[
          {id:'a',type:'box',name:'Socle',mode:'add',part:0,group:'G',p:{L:30,l:20,H:4,r:0,c:0,cb:0},pos:[0,0,2],rot:[0,0,0],useJeu:true},
          {id:'b',type:'cyl',name:'Tige',mode:'add',part:0,group:'G',p:{D:6,H:20,Di:0,c:0,cb:0},pos:[0,0,14],rot:[0,0,0],useJeu:true},
          {id:'h',type:'cyl',name:'Trou',mode:'sub',part:0,group:'G',p:{D:3,H:6,Di:0,c:0,cb:0},pos:[10,0,2],rot:[0,0,0],useJeu:true}, m,
          {id:'z',type:'box',name:'Mur',mode:'add',part:0,p:{L:20,l:80,H:60,r:0,c:0,cb:0},pos:[0,-120,30],rot:[0,0,0],useJeu:true}]})""")
        await wait(); await pg.evaluate("window.__etabli.viewer.frame(); window.__etabli.startSticking('a')")
        x,y=await scr([10,-120,30]); await pg.mouse.click(x,y); await wait()
        R['tourne']=await pg.evaluate("window.__etabli.state.project.objects.map(o=>o.rot)")
        await pg.evaluate("window.__etabli.select('a')"); await pg.click(".tab[data-tab='dims']"); await pg.wait_for_timeout(300)
        await pg.locator("#dims-form button", has_text="Enregistrer ce groupe").click(); await wait()
        tools=await pg.evaluate("window.__etabli.state.settings.myTools"); R['outil']=tools
        t=tools[0] if tools else {'objects':[]}
        ok['enregistre']= len(tools)==1 and t['name']=='Mon support' and len(t['objects'])==4
        ok['sans_groupe_ni_id']= all('group' not in o and 'id' not in o and 'up' not in o for o in t['objects'])
        ok['fichier_copie']= any(o['type']=='mesh' and o['meshId'].startswith('tool-') for o in t['objects'])
        # 2) Il apparaît dans la mallette, même après avoir rechargé l'appli
        await pg.reload(); await pg.wait_for_timeout(900)
        await pg.click('#new-btn'); await wait()
        # v0.16.5 : le pavé de départ intact serait remplacé ; on le modifie pour garder une pièce où coller l'outil
        await pg.evaluate("window.__etabli.change(p=>{p.objects[0].p.L=42})"); await wait()
        await pg.click(".tab[data-tab='tools']")
        ok['bouton_mallette']= await pg.locator("#my-tools [data-mytool]", has_text="Mon support").count()==1
        await pg.locator("#my-tools [data-mytool]").first.click(); await wait()
        ok['mode_coller']= await pg.evaluate("!!window.__etabli.state.sticking")
        await pg.evaluate("window.__etabli.stickAt(5,5)"); await wait()
        o=await pg.evaluate("window.__etabli.state.project.objects")
        ins=[x for x in o if x.get('group')=='Mon support 1']; R['insere']=[(x['name'],x['pos'],x['rot']) for x in ins]
        ok['insere']= len(ins)==4
        bb=await pg.evaluate("window.__etabli.state.resultBox"); ok['pose_plateau']= abs(bb['min'][2])<0.02
        # Le même que l'original, remis droit : le socle (le plus grand) est en bas
        sz=await pg.evaluate("(()=>{const e=window.__etabli; const ms=e.state.project.objects.filter(o=>o.group==='Mon support 1'); const r=e.turnObjects(ms,[1,0,0,0,1,0,0,0,1]); return r.map(x=>[x.min,x.max])})()")
        R['boites']=sz
        ok['colle_avant']= all(r!=[0,0,0] for r in R['tourne'][:4])
        ok['remis_droit']= abs(sz[0][0][2])<0.02 and abs(sz[0][1][2]-4)<0.05 and abs(sz[1][1][2]-24)<0.05
        # 3) Supprimer l'outil
        await pg.evaluate(f"window.__etabli.deleteMyTool('{t.get('id','')}')"); await pg.wait_for_timeout(300)
        await pg.click(".tab[data-tab='tools']")
        ok['supprime']= await pg.evaluate("(window.__etabli.state.settings.myTools||[]).length")==0 and await pg.locator('#my-tools-empty').is_visible()
        # 4) Aimantation : on glisse un petit pavé près du bord droit d'un grand pavé
        await pg.evaluate("""window.__etabli.change(p=>{p.objects=[
          {id:'A',type:'box',name:'Grand',mode:'add',part:0,p:{L:40,l:20,H:10,r:0,c:0,cb:0},pos:[0,0,5],rot:[0,0,0],useJeu:true},
          {id:'B',type:'box',name:'Petit',mode:'add',part:0,p:{L:10,l:10,H:10,r:0,c:0,cb:0},pos:[40,0,5],rot:[0,0,0],useJeu:true}]})""")
        await wait(); await pg.evaluate("window.__etabli.viewer.setView('dessus'); window.__etabli.select('B')")
        x0,y0=await scr([40,0,10]); x1,y1=await scr([25.6,3.1,10])
        await pg.evaluate(f"(()=>{{const e=window.__etabli; if(!e.dragStart({x0},{y0})) throw new Error('pas attrapé'); e.dragMove({x1},{y1});}})()")
        R['pendant']=await pg.evaluate("[window.__etabli.state.project.objects[1].pos, window.__etabli.viewer.guideCount, document.querySelector('#overlay-dims').textContent]")
        ok['accroche_bord']= abs(R['pendant'][0][0]-25)<0.01 and R['pendant'][1]>=2 and 'touche' in R['pendant'][2]
        await pg.screenshot(path=f"{O}/v14_aimant.png")
        await pg.evaluate("window.__etabli.dragEnd()"); await wait()
        ok['guides_effaces']= await pg.evaluate("window.__etabli.viewer.guideCount")==0
        # Écart affiché quand elle est loin
        x1,y1=await scr([45,3,10])
        await pg.evaluate(f"(()=>{{const e=window.__etabli; const s=e.viewer.toScreen([25,3,10]); const r=document.querySelector('#view').getBoundingClientRect(); e.dragStart(r.left+s.x,r.top+s.y); e.dragMove({x1},{y1});}})()")
        txt=await pg.evaluate("document.querySelector('#overlay-dims').textContent"); R['ecart']=txt
        ok['ecart_affiche']= 'écart avec « Grand »' in txt and '↔ 20' in txt
        await pg.evaluate("window.__etabli.dragEnd()"); await wait()
        # Aimantation coupée dans les réglages : pas d'accroche
        await pg.evaluate("window.__etabli.state.settings.snap=false")
        x0,y0=await scr([45,3,10]); x1,y1=await scr([25.6,3.1,10])
        await pg.evaluate(f"(()=>{{const e=window.__etabli; e.dragStart({x0},{y0}); e.dragMove({x1},{y1}); e.dragEnd();}})()"); await wait()
        px=await pg.evaluate("window.__etabli.state.project.objects[1].pos[0]"); R['sans_aimant']=px
        ok['sans_aimant']= abs(px-25.5)<0.01
        R['ok']=ok; R['tous_ok']=all(ok.values())
        print(json.dumps(R, ensure_ascii=False, indent=1)); print("ERREURS:", errs)
        await b.close()
asyncio.run(main())
