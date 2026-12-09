# Tests de la v0.11 : les modèles deviennent des outils à ajouter à n'importe quelle pièce (Chrome, taille téléphone)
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
        async def scr(pt):
            return await pg.evaluate(f"(()=>{{const v=window.__etabli.viewer; v.render(); const s=v.toScreen({pt}); const r=document.querySelector('#view').getBoundingClientRect(); return [r.left+s.x, r.top+s.y]}})()")
        objs=lambda: pg.evaluate("window.__etabli.state.project.objects")
        ok={}; R={}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.click('#new-btn'); await wait()
        await pg.evaluate("""window.__etabli.change(p=>{p.objects=[
          {id:'a',type:'box',name:'Boîte',mode:'add',part:0,p:{L:60,l:60,H:40,r:0,c:0,cb:0},pos:[0,0,20],rot:[0,0,0],useJeu:true}]})""")
        await wait()
        # La mallette montre un bouton par modèle
        kits=await pg.evaluate("[...document.querySelectorAll('#tool-kits [data-kit]')].map(b=>b.dataset.kit)")
        R['kits']=kits; ok['boutons_outils']= {'charniere','clip','plaque','incruste','boitier'} <= set(kits)
        # 1) Charnière : ajoutée, puis collée d'un toucher sur la face droite (+X) de la boîte
        await pg.click(".tab[data-tab='tools']"); await pg.click("#tool-kits [data-kit='charniere']"); await wait()
        ok['mode_coller']= await pg.evaluate("!!window.__etabli.state.sticking")
        await pg.evaluate("window.__etabli.viewer.frame()")
        x,y=await scr([30,0,20]); await pg.mouse.click(x,y); await wait()
        o=await objs(); ch=[m for m in o if m.get('tool',{}).get('kind')=='charniere']
        R['n_charniere']=len(ch)
        ok['groupe_outil']= len(ch)>5 and all(m.get('group')=='Charnière 1' for m in ch)
        ok['colle_face']= all(m.get('up')==[1,0,0] for m in ch)
        bb=await pg.evaluate("window.__etabli.state.resultBox"); R['box1']=bb
        ok['depasse_a_droite']= bb['max'][0]>32 and bb['min'][0]>-30.1
        await pg.screenshot(path=f"{O}/v11_charniere.png")
        # 2) Réglage de l'outil (longueur 40 → 50) : formes refaites, toujours collées au même endroit
        tid=ch[0]['tool']['id']
        size=lambda: pg.evaluate(f"(()=>{{const e=window.__etabli; const ms=e.state.project.objects.filter(o=>o.tool&&o.tool.id==='{tid}'); const r=e.turnObjects(ms,[1,0,0,0,1,0,0,0,1]); const mn=[0,1,2].map(k=>Math.min(...r.map(x=>x.min[k]))), mx=[0,1,2].map(k=>Math.max(...r.map(x=>x.max[k]))); return [mn,mx]}})()")
        s1=await size()
        await pg.evaluate(f"window.__etabli.rebuildTool('{tid}', {{...window.__etabli.state.project.objects.find(o=>o.tool&&o.tool.id==='{tid}').tool.v, Wy:50}})"); await wait()
        s2=await size(); R['s1']=s1; R['s2']=s2
        d1=[s1[1][k]-s1[0][k] for k in range(3)]; d2=[s2[1][k]-s2[0][k] for k in range(3)]
        ok['regle_longueur']= sum(1 for k in range(3) if abs(d2[k]-d1[k]-10)<0.05)==1
        ok['reste_collee']= abs(s2[0][0]-s1[0][0])<0.03
        o=await objs(); ch2=[m for m in o if m.get('tool',{}).get('id')==tid]
        ok['memes_formes']= len(ch2)==len(ch) and all(m.get('up')==[1,0,0] and m['tool']['v']['Wy']==50 for m in ch2)
        # Le réglage depuis l'onglet Cotes (vraie case)
        await pg.evaluate(f"window.__etabli.select('{ch2[0]['id']}')"); await pg.click(".tab[data-tab='dims']"); await pg.wait_for_timeout(300)
        ok['section_outil']= await pg.locator("#dims-form h4", has_text="Outil : Charnière").count()==1
        await pg.click('#undo-btn'); await wait()
        o=await objs(); ok['annuler_reglage']= all(m['tool']['v']['Wy']==40 for m in o if m.get('tool',{}).get('id')==tid)
        # 3) Clip : toucher à côté de la pièce → il reste sur le plateau
        await pg.click(".tab[data-tab='tools']"); await pg.click("#tool-kits [data-kit='clip']"); await wait()
        await pg.evaluate("window.__etabli.stickAt(5,5)"); await wait()
        o=await objs(); cl=[m for m in o if m.get('tool',{}).get('kind')=='clip']
        ok['clip_plateau']= len(cl)>=3 and all('up' not in m for m in cl) and not await pg.evaluate("!!window.__etabli.state.sticking")
        bb=await pg.evaluate("window.__etabli.state.resultBox"); ok['clip_pose']= abs(bb['min'][2])<0.02
        # 4) Plaque à incruster : les lettres à coller restent à part (pas dans le groupe)
        await pg.click(".tab[data-tab='tools']"); await pg.click("#tool-kits [data-kit='incruste']"); await wait()
        await pg.evaluate("window.__etabli.stickAt(5,5)"); await wait()
        o=await objs(); inc=[m for m in o if m.get('tool',{}).get('kind')=='incruste']
        let=[m for m in inc if m['tool']['key']=='lettres']
        ok['lettres_a_part']= len(let)==1 and 'group' not in let[0] and all('group' in m for m in inc if m['tool']['key']!='lettres')
        # 5) « Garder telles quelles » : ce ne sont plus des outils
        await pg.evaluate(f"window.__etabli.select('{inc[0]['id']}')"); await pg.click(".tab[data-tab='dims']"); await pg.wait_for_timeout(300)
        await pg.locator("#dims-form button", has_text="Garder ces formes").click(); await wait()
        o=await objs(); ok['detacher_outil']= not any(m.get('tool',{}).get('kind')=='incruste' for m in o)
        # 6) Sur un projet vide : pas de mode « coller », l'outil est centré
        await pg.click('#back-btn'); await pg.wait_for_timeout(500); await pg.click('#new-btn'); await wait()
        await pg.evaluate("window.__etabli.change(p=>{p.objects=[]})"); await wait()
        await pg.click(".tab[data-tab='tools']"); await pg.click("#tool-kits [data-kit='plaque']"); await wait()
        ok['vide_pas_coller']= not await pg.evaluate("!!window.__etabli.state.sticking")
        bb=await pg.evaluate("window.__etabli.state.resultBox"); ok['vide_centre']= abs(bb['min'][0]+bb['max'][0])<1
        R['ok']=ok; R['tous_ok']=all(ok.values())
        print(json.dumps(R, ensure_ascii=False, indent=1)); print("ERREURS:", errs)
        await b.close()
asyncio.run(main())
