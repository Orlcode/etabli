# Tests de la v0.12 : texte qui épouse la surface (Chrome, taille téléphone)
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json, time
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
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=120000); await pg.wait_for_timeout(200)
        async def scr(pt):
            return await pg.evaluate(f"(()=>{{const v=window.__etabli.viewer; v.render(); const s=v.toScreen({pt}); const r=document.querySelector('#view').getBoundingClientRect(); return [r.left+s.x, r.top+s.y]}})()")
        shape=lambda i: pg.evaluate(f"(()=>{{const e=window.__etabli; const o=e.state.project.objects[{i}]; const p=e.shapeOf(o).poly; return {{min:p.min,max:p.max,n:p.sizes.length}}}})()")
        vol=lambda: pg.evaluate("(()=>{const t=window.__etabli.state.result; let v=0; for(let i=0;i<t.length;i+=9){v+=t[i]*(t[i+4]*t[i+8]-t[i+5]*t[i+7])-t[i+1]*(t[i+3]*t[i+8]-t[i+5]*t[i+6])+t[i+2]*(t[i+3]*t[i+7]-t[i+4]*t[i+6]);} return Math.abs(v/6)})()")
        ok={}; R={}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.click('#new-btn'); await wait()
        # 1) Cylindre couché (axe X, Ø 40, dessus à Z = 40) + texte posé dessus, en relief de 1 mm
        await pg.evaluate("""window.__etabli.change(p=>{p.objects=[
          {id:'c',type:'cyl',name:'Tube',mode:'add',part:0,p:{D:40,H:80,Di:0,c:0,cb:0},pos:[0,0,20],rot:[0,90,0],useJeu:true},
          {id:'t',type:'text',name:'Texte',mode:'add',part:2,p:{S:12,H:1},f:{txt:'ABC',font:'classique',bold:true},pos:[0,0,40.5],rot:[0,0,0],useJeu:true}]})""")
        await wait()
        flat=await shape(1); R['plat']=flat
        t0=time.time()
        await pg.evaluate("window.__etabli.change(p=>{p.objects[1].wrap=true})"); await wait()
        R['duree_s']=round(time.time()-t0,2)
        w=await shape(1); R['epouse']=w
        hy=(flat['max'][1]-flat['min'][1])/2
        import math
        zedge=20+math.sqrt(400-hy*hy)
        ok['dessus_au_sommet']= abs(w['max'][2]-41)<0.05
        ok['bords_descendent']= abs(w['min'][2]-(zedge-0.05))<0.15
        ok['meme_largeur']= abs((w['max'][0]-w['min'][0])-(flat['max'][0]-flat['min'][0]))<0.05
        ok['pos_inchangee']= await pg.evaluate("JSON.stringify(window.__etabli.state.project.objects[1].pos)")=="[0,0,40.5]"
        bb=await pg.evaluate("window.__etabli.state.resultBox"); ok['piece_41']= abs(bb['max'][2]-41)<0.05
        await pg.evaluate("window.__etabli.select('t')"); await pg.click(".tab[data-tab='dims']"); await pg.wait_for_timeout(300)
        ok['case_cochee']= await pg.locator("#dims-form label.field", has_text="Suivre la surface").locator("select").input_value()=='wrap'
        await pg.screenshot(path=f"{O}/v12_relief.png")
        # Export : la pièce d'un bloc reste étanche (arêtes ouvertes après réparation)
        await pg.evaluate("window.__etabli.change(p=>{p.objects[1].part=0})"); await wait()
        R['ouvertes']=await pg.evaluate("window.__etabli.computeUnion().then(()=>window.__etabli.state.lastOpen)")
        ok['etanche']= R['ouvertes']==0
        # 2) Relief plus haut : 2 mm partout
        await pg.evaluate("window.__etabli.setParam('t','H',2)"); await wait()
        w2=await shape(1); ok['relief_2']= abs(w2['max'][2]-42)<0.05 and abs(w2['min'][2]-w['min'][2])<0.15
        # 3) Gravé (creuse) de 0,8 mm : le volume baisse, la pièce garde sa taille
        v0=await vol()
        await pg.evaluate("window.__etabli.change(p=>{const t=p.objects[1]; t.mode='sub'; t.p.H=0.8; t.pos=[0,0,39.6]})"); await wait()
        v1=await vol(); bb=await pg.evaluate("window.__etabli.state.resultBox"); R['vol']=[v0,v1]
        ok['grave']= v1 < math.pi*400*80 - 5 and abs(bb['max'][2]-40)<0.05
        g=await shape(1); R['g']=g; ok['grave_profondeur']= g['min'][2] > zedge-0.8-0.2 and g['min'][2] < zedge-0.6
        # 4) Collé sur le côté d'un cylindre debout (face courbe), par le bouton 🧲 puis la case
        await pg.evaluate("""window.__etabli.change(p=>{p.objects=[
          {id:'c',type:'cyl',name:'Tasse',mode:'add',part:0,p:{D:60,H:50,Di:0,c:0,cb:0},pos:[0,0,25],rot:[0,0,0],useJeu:true},
          {id:'t',type:'text',name:'Texte',mode:'add',part:2,p:{S:10,H:1},f:{txt:'TASSE',font:'classique',bold:true},pos:[0,-80,0.5],rot:[0,0,0],useJeu:true}]})""")
        await wait(); await pg.evaluate("window.__etabli.viewer.frame(); window.__etabli.startSticking('t')")
        x,y=await scr([0,-30,25]); await pg.mouse.click(x,y); await wait()
        T=await pg.evaluate("window.__etabli.state.project.objects[1]"); R['T']=T
        ok['colle_cote']= 'up' in T and T['up'][1]<-0.99
        await pg.evaluate("window.__etabli.change(p=>{p.objects[1].wrap=true})"); await wait()
        w=await shape(1); R['tasse']=w
        # Les lettres suivent le cylindre : au milieu à 30 + 1, aux bords plus près de l'axe
        ok['tasse_relief']= abs(w['min'][1]-(-31))<0.08
        ok['tasse_courbe']= w['max'][1] > -30+0.5
        await pg.screenshot(path=f"{O}/v12_tasse.png")
        # 5) Rien en dessous : la forme reste plate (pas d'erreur)
        await pg.evaluate("window.__etabli.change(p=>{p.objects[1].pos=[200,200,0.5]; delete p.objects[1].up; p.objects[1].rot=[0,0,0]})"); await wait()
        w=await shape(1); ok['rien_dessous_plat']= abs((w['max'][2]-w['min'][2])-1)<0.01
        R['ok']=ok; R['tous_ok']=all(ok.values())
        print(json.dumps(R, ensure_ascii=False, indent=1)); print("ERREURS:", errs)
        await b.close()
asyncio.run(main())
